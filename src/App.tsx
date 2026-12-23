import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import { AdvancedSettingsDrawer } from './components/AdvancedSettingsDrawer'
import { LiftSelector } from './components/LiftSelector'
import { RpeResultPanel } from './components/RpeResultPanel'
import { SetHistoryPanel } from './components/SetHistoryPanel'
import { VideoStage, type ScanProgressState } from './components/VideoStage'
import { buildBarPath } from './lib/barPath'
import { computeCalibration } from './lib/calibration'
import { analyzeReps } from './lib/repDetector'
import { estimateRpeFromVelocity } from './lib/rpeEstimator'
import {
  EMPTY_SPEED_PROFILE,
  loadSavedSets,
  loadSavedTheme,
  loadSpeedProfile,
  saveSavedSets,
  saveSpeedProfile,
  saveTheme,
} from './lib/storage'
import { loadYoloModel, resetYoloModelCache } from './lib/yoloDetector'
import {
  YOLO_CLASSES,
  type CalibrationMode,
  type CalibrationPoint,
  type FrameDetectionRecord,
  type LiftType,
  type ModelLoadState,
  type PersonalSpeedProfile,
  type SavedSetRecord,
  type VideoMetadata,
} from './types'

const ALL_CLASS_IDS = YOLO_CLASSES.map((cls) => cls.id)

function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadSavedTheme())
  const [selectedLift, setSelectedLift] = useState<LiftType>('squat')
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [videoMeta, setVideoMeta] = useState<VideoMetadata | null>(null)
  const [videoError, setVideoError] = useState<string | null>(null)
  const [isLoadingVideo, setIsLoadingVideo] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [scanProgress, setScanProgress] = useState<ScanProgressState | null>(
    null,
  )
  const [reanalyzeToken, setReanalyzeToken] = useState(0)
  const [seekRequest, setSeekRequest] = useState<{
    time: number
    id: number
  } | null>(null)

  const [modelState, setModelState] = useState<ModelLoadState>({
    status: 'loading',
  })
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.15)
  const [scannedFrames, setScannedFrames] = useState<FrameDetectionRecord[]>([])

  const [showBarPath, setShowBarPath] = useState(true)
  const [showBoxes, setShowBoxes] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [calibrationMode, setCalibrationMode] =
    useState<CalibrationMode>('auto')
  const [referenceMeters, setReferenceMeters] = useState(0.45)
  const [manualPoints, setManualPoints] = useState<CalibrationPoint[]>([])
  const [isPickingCalibration, setIsPickingCalibration] = useState(false)

  const [speedProfile, setSpeedProfile] = useState<PersonalSpeedProfile>(() =>
    loadSpeedProfile(),
  )
  const [savedSets, setSavedSets] = useState<SavedSetRecord[]>(() =>
    loadSavedSets(),
  )

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    saveTheme(theme)
  }, [theme])

  const initModel = useCallback(async () => {
    setModelState({ status: 'loading' })
    try {
      const loaded = await loadYoloModel()
      setModelState({
        status: 'ready',
        inputName: loaded.inputName,
        outputName: loaded.outputName,
        loadMs: loaded.loadMs,
        runtime: loaded.runtime,
      })
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal memuat model pendeteksi barbel.'
      setModelState({ status: 'error', message })
    }
  }, [])

  useEffect(() => {
    let active = true
    loadYoloModel()
      .then((loaded) => {
        if (!active) return
        setModelState({
          status: 'ready',
          inputName: loaded.inputName,
          outputName: loaded.outputName,
          loadMs: loaded.loadMs,
          runtime: loaded.runtime,
        })
      })
      .catch((error: unknown) => {
        if (!active) return
        const message =
          error instanceof Error
            ? error.message
            : 'Gagal memuat model pendeteksi barbel.'
        setModelState({ status: 'error', message })
      })

    return () => {
      active = false
    }
  }, [])

  const handleRetryModel = useCallback(() => {
    resetYoloModelCache()
    void initModel()
  }, [initModel])

  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl)
      }
    }
  }, [videoUrl])

  const handleSelectFile = useCallback((file: File) => {
    if (!file.type.startsWith('video/')) {
      setVideoError(
        `File "${file.name}" bukan file video. Pilih video MP4, MOV, atau WebM.`,
      )
      return
    }

    setVideoError(null)
    setVideoMeta(null)
    setCurrentTime(0)
    setSeekRequest(null)
    setScannedFrames([])
    setManualPoints([])
    setIsPickingCalibration(false)
    setIsLoadingVideo(true)
    setPendingFile(file)
    setVideoUrl((previousUrl) => {
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      return URL.createObjectURL(file)
    })
  }, [])

  const handleVideoLoaded = useCallback(
    (width: number, height: number, duration: number) => {
      setIsLoadingVideo(false)
      setVideoError(null)
      setVideoMeta({
        fileName: pendingFile?.name ?? 'Video latihan',
        fileSizeBytes: pendingFile?.size ?? 0,
        width,
        height,
        duration,
      })
    },
    [pendingFile],
  )

  const handleVideoError = useCallback((message: string) => {
    setIsLoadingVideo(false)
    setVideoError(message)
  }, [])

  const handleClearVideo = useCallback(() => {
    setVideoUrl((previousUrl) => {
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      return null
    })
    setPendingFile(null)
    setVideoMeta(null)
    setVideoError(null)
    setIsLoadingVideo(false)
    setCurrentTime(0)
    setSeekRequest(null)
    setScannedFrames([])
    setManualPoints([])
    setIsPickingCalibration(false)
  }, [])

  const handleCalibrationModeChange = useCallback(
    (nextMode: CalibrationMode) => {
      setCalibrationMode(nextMode)
      if (nextMode === 'auto') {
        setIsPickingCalibration(false)
      }
    },
    [],
  )

  const handleStartPickingCalibration = useCallback(() => {
    setCalibrationMode('manual')
    setManualPoints([])
    setIsPickingCalibration(true)
  }, [])

  const handleAddCalibrationPoint = useCallback((point: CalibrationPoint) => {
    setManualPoints((current) => {
      if (current.length >= 2) {
        return [point]
      }
      const next = [...current, point]
      if (next.length === 2) {
        setIsPickingCalibration(false)
      }
      return next
    })
  }, [])

  const handleClearManualPoints = useCallback(() => {
    setManualPoints([])
    setIsPickingCalibration(false)
  }, [])

  const handleJumpToRep = useCallback((time: number) => {
    setSeekRequest((prev) => ({ time, id: (prev?.id ?? 0) + 1 }))
  }, [])

  const handleReanalyze = useCallback(() => {
    setReanalyzeToken((prev) => prev + 1)
  }, [])

  const handleUpdateLiftSpeed = useCallback(
    (lift: LiftType, speedMs: number | null) => {
      setSpeedProfile((current) => {
        const next: PersonalSpeedProfile = { ...current, [lift]: speedMs }
        saveSpeedProfile(next)
        return next
      })
    },
    [],
  )

  const handleResetSpeedProfile = useCallback(() => {
    const reset = { ...EMPTY_SPEED_PROFILE }
    setSpeedProfile(reset)
    saveSpeedProfile(reset)
  }, [])

  const barPath = useMemo(
    () =>
      buildBarPath(
        scannedFrames,
        confidenceThreshold,
        ALL_CLASS_IDS,
        5,
        videoMeta?.width ?? 640,
        videoMeta?.height ?? 360,
      ),
    [scannedFrames, confidenceThreshold, videoMeta?.width, videoMeta?.height],
  )

  const calibration = useMemo(
    () =>
      computeCalibration({
        mode: calibrationMode,
        referenceMeters,
        barPath,
        currentDetections: [],
        manualPoints,
        videoHeight: videoMeta?.height ?? 360,
      }),
    [
      calibrationMode,
      referenceMeters,
      barPath,
      manualPoints,
      videoMeta?.height,
    ],
  )

  const repAnalysis = useMemo(
    () => analyzeReps(barPath, calibration.metersPerPixel, selectedLift),
    [barPath, calibration.metersPerPixel, selectedLift],
  )

  const activeCustomOneRm = speedProfile[selectedLift]

  const rpeEstimate = useMemo(() => {
    if (repAnalysis.lastRepMeanVelocityMs === null) return null
    return estimateRpeFromVelocity(
      selectedLift,
      repAnalysis.lastRepMeanVelocityMs,
      activeCustomOneRm,
    )
  }, [activeCustomOneRm, repAnalysis.lastRepMeanVelocityMs, selectedLift])

  const handleSaveSet = useCallback(
    ({
      weightKg,
      feltRpe,
    }: {
      weightKg: number | null
      feltRpe: number | null
    }) => {
      if (
        !rpeEstimate ||
        repAnalysis.lastRepMeanVelocityMs === null ||
        repAnalysis.fastestMeanVelocityMs === null
      ) {
        return
      }

      const record: SavedSetRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        savedAtIso: new Date().toISOString(),
        lift: selectedLift,
        clipName: videoMeta?.fileName ?? 'Video latihan',
        weightKg,
        feltRpe,
        repCount: repAnalysis.reps.length,
        lastRepVelocityMs: repAnalysis.lastRepMeanVelocityMs,
        fastestVelocityMs: repAnalysis.fastestMeanVelocityMs,
        velocityDropPct: repAnalysis.velocityDropPct ?? 0,
        estimatedRpe: rpeEstimate.estimatedRpe,
        displayRpe: rpeEstimate.displayRpe,
        rirText: rpeEstimate.rirText,
        oneRmVelocityMs: rpeEstimate.oneRmVelocityMs,
        usingCustomProfile: rpeEstimate.usingCustomProfile,
      }

      setSavedSets((current) => {
        const next = [record, ...current]
        saveSavedSets(next)
        return next
      })
    },
    [repAnalysis, rpeEstimate, selectedLift, videoMeta?.fileName],
  )

  const handleDeleteSet = useCallback((id: string) => {
    setSavedSets((current) => {
      const next = current.filter((item) => item.id !== id)
      saveSavedSets(next)
      return next
    })
  }, [])

  const handleClearAllSets = useCallback(() => {
    setSavedSets([])
    saveSavedSets([])
  }, [])

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-block">
            <h1 className="app-title">Penghitung RPE Angkatan</h1>
            <p className="app-subtitle">
              Unggah video Squat, Bench Press, atau Deadlift untuk langsung tahu
              estimasi RPE-mu
            </p>
          </div>

          <button
            type="button"
            className="btn btn--secondary theme-toggle"
            aria-pressed={theme === 'dark'}
            onClick={() =>
              setTheme((current) => (current === 'light' ? 'dark' : 'light'))
            }
          >
            {theme === 'light' ? 'Tema gelap' : 'Tema terang'}
          </button>
        </div>
      </header>

      <main className="app-main">
        <div className="main-stack">
          <LiftSelector
            selectedLift={selectedLift}
            onChange={setSelectedLift}
          />

          <div className="simple-workbench">
            <VideoStage
              modelState={modelState}
              confidenceThreshold={confidenceThreshold}
              enabledClasses={ALL_CLASS_IDS}
              scannedFrames={scannedFrames}
              barPath={barPath}
              detectedReps={repAnalysis.reps}
              seekRequest={seekRequest}
              reanalyzeToken={reanalyzeToken}
              showBarPath={showBarPath}
              onToggleBarPath={() => setShowBarPath((prev) => !prev)}
              showBoxes={showBoxes}
              calibrationMode={calibrationMode}
              manualPoints={manualPoints}
              isPickingCalibration={isPickingCalibration}
              onAddCalibrationPoint={handleAddCalibrationPoint}
              onCancelCalibrationPicking={() => setIsPickingCalibration(false)}
              videoUrl={videoUrl}
              videoMeta={videoMeta}
              videoError={videoError}
              isLoadingVideo={isLoadingVideo}
              currentTime={currentTime}
              onSelectFile={handleSelectFile}
              onVideoLoaded={handleVideoLoaded}
              onVideoError={handleVideoError}
              onTimeUpdate={setCurrentTime}
              onClearVideo={handleClearVideo}
              onScanProgressChange={setScanProgress}
              onScannedFramesChange={setScannedFrames}
            />

            <RpeResultPanel
              selectedLift={selectedLift}
              customOneRmMs={activeCustomOneRm}
              hasVideo={Boolean(videoUrl)}
              hasScan={scannedFrames.length > 0}
              isCalibrated={calibration.metersPerPixel !== null}
              calibrationWarning={calibration.warning}
              scanProgress={scanProgress}
              reps={repAnalysis.reps}
              rpeEstimate={rpeEstimate}
              currentTime={currentTime}
              onJumpToRep={handleJumpToRep}
              onStartManualCalibration={handleStartPickingCalibration}
              onReanalyze={handleReanalyze}
              onSaveSet={handleSaveSet}
            />
          </div>

          <SetHistoryPanel
            sets={savedSets}
            onDeleteSet={handleDeleteSet}
            onClearAll={handleClearAllSets}
          />

          <AdvancedSettingsDrawer
            isOpen={settingsOpen}
            onToggleOpen={setSettingsOpen}
            modelState={modelState}
            onRetryModel={handleRetryModel}
            hasVideo={Boolean(videoMeta)}
            isScanning={scanProgress !== null}
            onReanalyze={handleReanalyze}
            calibrationMode={calibrationMode}
            onCalibrationModeChange={handleCalibrationModeChange}
            referenceMeters={referenceMeters}
            onReferenceMetersChange={setReferenceMeters}
            manualPoints={manualPoints}
            isPickingCalibration={isPickingCalibration}
            onStartPickingCalibration={handleStartPickingCalibration}
            onCancelPickingCalibration={() => setIsPickingCalibration(false)}
            onClearManualPoints={handleClearManualPoints}
            confidenceThreshold={confidenceThreshold}
            onConfidenceChange={setConfidenceThreshold}
            showBoxes={showBoxes}
            onToggleBoxes={() => setShowBoxes((prev) => !prev)}
            profile={speedProfile}
            selectedLift={selectedLift}
            lastRepVelocityMs={repAnalysis.lastRepMeanVelocityMs}
            onUpdateLiftSpeed={handleUpdateLiftSpeed}
            onResetProfile={handleResetSpeedProfile}
          />
        </div>
      </main>

      <footer className="app-footer">
        <div className="footer-inner">
          <p>
            Video dianalisis langsung di perangkatmu tanpa diunggah ke server.
            Draf antarmuka tanpa panduan brand.
          </p>
        </div>
      </footer>
    </div>
  )
}

export default App
