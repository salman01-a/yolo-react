import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent,
} from 'react'
import { detectVideoFrame } from '../lib/yoloDetector'
import {
  type CalibrationMode,
  type CalibrationPoint,
  type DetectedRep,
  type Detection,
  type FrameDetectionRecord,
  type ModelLoadState,
  type TrackPoint,
  type VideoMetadata,
} from '../types'

export interface ScanProgressState {
  current: number
  total: number
}

interface VideoStageProps {
  modelState: ModelLoadState
  confidenceThreshold: number
  enabledClasses: number[]
  scannedFrames: FrameDetectionRecord[]
  barPath: TrackPoint[]
  detectedReps: DetectedRep[]
  seekRequest: { time: number; id: number } | null
  reanalyzeToken: number
  showBarPath: boolean
  onToggleBarPath: () => void
  showBoxes: boolean
  calibrationMode: CalibrationMode
  manualPoints: CalibrationPoint[]
  isPickingCalibration: boolean
  onAddCalibrationPoint: (point: CalibrationPoint) => void
  onCancelCalibrationPicking: () => void
  videoUrl: string | null
  videoMeta: VideoMetadata | null
  videoError: string | null
  isLoadingVideo: boolean
  currentTime: number
  onSelectFile: (file: File) => void
  onVideoLoaded: (width: number, height: number, duration: number) => void
  onVideoError: (message: string) => void
  onTimeUpdate: (time: number) => void
  onClearVideo: () => void
  onScanProgressChange: (progress: ScanProgressState | null) => void
  onScannedFramesChange: (frames: FrameDetectionRecord[]) => void
}

const SCAN_FPS = 15
const MAX_SCAN_FRAMES = 300
const MAX_GAP_SECONDS = 0.5

function formatSimpleTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function findNearestRecord(
  records: FrameDetectionRecord[],
  time: number,
): FrameDetectionRecord | null {
  if (records.length === 0) return null
  let best = records[0]
  let bestDiff = Math.abs(records[0].time - time)
  for (let i = 1; i < records.length; i += 1) {
    const diff = Math.abs(records[i].time - time)
    if (diff < bestDiff) {
      bestDiff = diff
      best = records[i]
    }
  }
  return best
}

function findNearestTrackIndex(points: TrackPoint[], time: number): number {
  if (points.length === 0) return -1
  let bestIndex = 0
  let bestDiff = Math.abs(points[0].time - time)
  for (let i = 1; i < points.length; i += 1) {
    const diff = Math.abs(points[i].time - time)
    if (diff < bestDiff) {
      bestDiff = diff
      bestIndex = i
    }
  }
  return bestIndex
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  points: TrackPoint[],
  endIndex: number,
) {
  if (points.length < 2 || endIndex < 1) return

  ctx.beginPath()
  let prevTime = -Infinity
  let hasStarted = false

  for (let i = 0; i <= endIndex && i < points.length; i += 1) {
    const p = points[i]
    if (!hasStarted || p.time - prevTime > MAX_GAP_SECONDS) {
      ctx.moveTo(p.x, p.y)
      hasStarted = true
    } else {
      ctx.lineTo(p.x, p.y)
    }
    prevTime = p.time
  }

  ctx.stroke()
}

function seekVideoTo(
  video: HTMLVideoElement,
  targetTime: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (
      Math.abs(video.currentTime - targetTime) < 0.001 &&
      video.readyState >= 2
    ) {
      resolve()
      return
    }
    const handleSeeked = () => {
      cleanup()
      resolve()
    }
    const handleError = () => {
      cleanup()
      reject(new Error('Gagal membaca frame video saat analisis.'))
    }
    const cleanup = () => {
      video.removeEventListener('seeked', handleSeeked)
      video.removeEventListener('error', handleError)
    }
    video.addEventListener('seeked', handleSeeked, { once: true })
    video.addEventListener('error', handleError, { once: true })
    video.currentTime = targetTime
  })
}

export function VideoStage({
  modelState,
  confidenceThreshold,
  enabledClasses,
  scannedFrames,
  barPath,
  detectedReps,
  seekRequest,
  reanalyzeToken,
  showBarPath,
  onToggleBarPath,
  showBoxes,
  calibrationMode,
  manualPoints,
  isPickingCalibration,
  onAddCalibrationPoint,
  onCancelCalibrationPicking,
  videoUrl,
  videoMeta,
  videoError,
  isLoadingVideo,
  currentTime,
  onSelectFile,
  onVideoLoaded,
  onVideoError,
  onTimeUpdate,
  onClearVideo,
  onScanProgressChange,
  onScannedFramesChange,
}: VideoStageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const scanCancelRef = useRef(false)
  const scanRunningRef = useRef(false)
  const autoScannedUrlRef = useRef<string | null>(null)
  const handledReanalyzeRef = useRef(0)

  const [isPlaying, setIsPlaying] = useState(false)
  const [videoDataReady, setVideoDataReady] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [detectionError, setDetectionError] = useState<string | null>(null)
  const [activeRecord, setActiveRecord] = useState<FrameDetectionRecord | null>(
    null,
  )
  const [scanProgress, setScanProgress] = useState<ScanProgressState | null>(
    null,
  )

  const activeIsPlaying = Boolean(videoUrl) && isPlaying
  const isScanning = scanProgress !== null
  const modelReady = modelState.status === 'ready'

  const updateScanProgress = useCallback(
    (next: ScanProgressState | null) => {
      setScanProgress(next)
      onScanProgressChange(next)
    },
    [onScanProgressChange],
  )

  useEffect(() => {
    if (!isPickingCalibration) return
    const video = videoRef.current
    if (video && !video.paused) {
      video.pause()
    }
  }, [isPickingCalibration])

  useEffect(() => {
    if (!isPickingCalibration) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancelCalibrationPicking()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPickingCalibration, onCancelCalibrationPicking])

  useEffect(() => {
    if (!seekRequest) return
    const video = videoRef.current
    if (!video || !videoMeta || isScanning) return

    video.pause()
    const target = Math.max(0, Math.min(videoMeta.duration, seekRequest.time))
    video.currentTime = target
    onTimeUpdate(target)
  }, [isScanning, onTimeUpdate, seekRequest, videoMeta])

  const visibleDetections = useMemo<Detection[]>(() => {
    if (!activeRecord) return []
    return activeRecord.detections.filter(
      (det) =>
        det.confidence >= confidenceThreshold &&
        enabledClasses.includes(det.classId),
    )
  }, [activeRecord, confidenceThreshold, enabledClasses])

  const drawOverlay = useCallback(
    (detectionsToDraw: Detection[]) => {
      const canvas = canvasRef.current
      const video = videoRef.current
      if (!canvas || !video || !videoMeta) return

      if (
        canvas.width !== videoMeta.width ||
        canvas.height !== videoMeta.height
      ) {
        canvas.width = videoMeta.width
        canvas.height = videoMeta.height
      }

      const ctx = canvas.getContext('2d')
      if (!ctx) return

      ctx.clearRect(0, 0, canvas.width, canvas.height)

      const w = canvas.width
      const h = canvas.height
      const strokeUnit = Math.max(2, Math.round(Math.min(w, h) / 280))
      const fontSize = Math.max(13, Math.round(Math.min(w, h) * 0.032))

      if (showBarPath && barPath.length > 0) {
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        if (barPath.length >= 2) {
          ctx.strokeStyle = 'rgba(20, 20, 19, 0.55)'
          ctx.lineWidth = strokeUnit * 2 + 2
          strokePolyline(ctx, barPath, barPath.length - 1)

          ctx.strokeStyle = 'rgba(242, 241, 236, 0.55)'
          ctx.lineWidth = strokeUnit * 1.25
          strokePolyline(ctx, barPath, barPath.length - 1)

          const activeIndex = findNearestTrackIndex(barPath, video.currentTime)
          if (activeIndex >= 1) {
            ctx.strokeStyle = 'rgba(20, 20, 19, 0.8)'
            ctx.lineWidth = strokeUnit * 2.4 + 2
            strokePolyline(ctx, barPath, activeIndex)

            ctx.strokeStyle = '#ff4d43'
            ctx.lineWidth = strokeUnit * 1.8
            strokePolyline(ctx, barPath, activeIndex)
          }
        }

        const currentIndex = findNearestTrackIndex(barPath, video.currentTime)
        if (currentIndex >= 0) {
          const currentPoint = barPath[currentIndex]
          ctx.fillStyle = '#ff4d43'
          ctx.beginPath()
          ctx.arc(
            currentPoint.x,
            currentPoint.y,
            strokeUnit * 2.6,
            0,
            Math.PI * 2,
          )
          ctx.fill()
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = Math.max(2, strokeUnit * 0.9)
          ctx.stroke()
        }

        // Subtle bottom and top dots for the active rep without technical codes
        if (detectedReps.length > 0) {
          const activeRep =
            detectedReps.find(
              (rep) =>
                video.currentTime >= rep.startTime - 0.08 &&
                video.currentTime <= rep.endTime + 0.08,
            ) ?? detectedReps[detectedReps.length - 1]

          for (const pt of [
            { x: activeRep.bottomX, y: activeRep.bottomY },
            { x: activeRep.topX, y: activeRep.topY },
          ]) {
            ctx.fillStyle = '#141413'
            ctx.beginPath()
            ctx.arc(pt.x, pt.y, strokeUnit * 1.9, 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = '#fbbf24'
            ctx.lineWidth = Math.max(1.5, strokeUnit * 0.85)
            ctx.stroke()
          }
        }
      }

      if (showBoxes) {
        for (const det of detectionsToDraw) {
          ctx.strokeStyle = '#fbbf24'
          ctx.lineWidth = Math.max(2, strokeUnit)
          ctx.strokeRect(det.x1, det.y1, det.width, det.height)
        }
      }

      if (
        (calibrationMode === 'manual' || isPickingCalibration) &&
        manualPoints.length > 0
      ) {
        ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`
        ctx.textBaseline = 'top'

        if (manualPoints.length === 2) {
          const [p1, p2] = manualPoints
          ctx.strokeStyle = 'rgba(20, 20, 19, 0.85)'
          ctx.lineWidth = strokeUnit * 2.2 + 2
          ctx.beginPath()
          ctx.moveTo(p1.x, p1.y)
          ctx.lineTo(p2.x, p2.y)
          ctx.stroke()

          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = strokeUnit * 1.4
          ctx.beginPath()
          ctx.moveTo(p1.x, p1.y)
          ctx.lineTo(p2.x, p2.y)
          ctx.stroke()
        }

        manualPoints.forEach((pt, idx) => {
          const arm = strokeUnit * 4.5
          ctx.strokeStyle = 'rgba(20, 20, 19, 0.88)'
          ctx.lineWidth = strokeUnit * 2
          ctx.beginPath()
          ctx.moveTo(pt.x - arm, pt.y)
          ctx.lineTo(pt.x + arm, pt.y)
          ctx.moveTo(pt.x, pt.y - arm)
          ctx.lineTo(pt.x, pt.y + arm)
          ctx.stroke()

          ctx.strokeStyle = '#ff4d43'
          ctx.lineWidth = strokeUnit
          ctx.beginPath()
          ctx.moveTo(pt.x - arm, pt.y)
          ctx.lineTo(pt.x + arm, pt.y)
          ctx.moveTo(pt.x, pt.y - arm)
          ctx.lineTo(pt.x, pt.y + arm)
          ctx.stroke()

          const tag = idx === 0 ? 'Atas' : 'Bawah'
          const padX = Math.round(fontSize * 0.4)
          const padY = Math.round(fontSize * 0.22)
          const tagW = ctx.measureText(tag).width + padX * 2
          const tagH = fontSize + padY * 2
          const tagX = Math.max(4, Math.min(w - tagW - 4, pt.x + arm + 4))
          const tagY = Math.max(4, Math.min(h - tagH - 4, pt.y - tagH / 2))
          ctx.fillStyle = 'rgba(20, 20, 19, 0.88)'
          ctx.fillRect(tagX, tagY, tagW, tagH)
          ctx.fillStyle = '#ffffff'
          ctx.fillText(tag, tagX + padX, tagY + padY)
        })
      }
    },
    [
      barPath,
      calibrationMode,
      detectedReps,
      isPickingCalibration,
      manualPoints,
      showBarPath,
      showBoxes,
      videoMeta,
    ],
  )

  useEffect(() => {
    drawOverlay(visibleDetections)
  }, [drawOverlay, visibleDetections, currentTime])

  const handleScanClip = useCallback(async () => {
    const video = videoRef.current
    if (!video || !videoMeta || !modelReady || scanRunningRef.current) return

    if (isPickingCalibration) {
      onCancelCalibrationPicking()
    }

    scanRunningRef.current = true
    scanCancelRef.current = false
    video.pause()
    setIsPlaying(false)
    setDetectionError(null)

    const duration = videoMeta.duration
    const rawCount = Math.max(1, Math.floor(duration * SCAN_FPS) + 1)
    const totalFrames = Math.min(MAX_SCAN_FRAMES, rawCount)
    const step = totalFrames > 1 ? duration / (totalFrames - 1) : 0

    const collected: FrameDetectionRecord[] = []
    onScannedFramesChange([])
    updateScanProgress({ current: 0, total: totalFrames })

    try {
      for (let i = 0; i < totalFrames; i += 1) {
        if (scanCancelRef.current) break

        const targetTime = Math.min(duration, i * step)
        await seekVideoTo(video, targetTime)
        if (scanCancelRef.current) break

        const { detections, inferenceMs } = await detectVideoFrame(video)
        const record: FrameDetectionRecord = {
          time: targetTime,
          detections,
          inferenceMs,
        }
        collected.push(record)
        onTimeUpdate(targetTime)
        setActiveRecord(record)
        onScannedFramesChange([...collected])
        updateScanProgress({ current: i + 1, total: totalFrames })

        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }

      if (collected.length > 0) {
        onScannedFramesChange(collected)
        await seekVideoTo(video, collected[0].time)
        onTimeUpdate(collected[0].time)
        setActiveRecord(collected[0])
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal menganalisis video. Coba unggah ulang klipnya.'
      setDetectionError(message)
    } finally {
      scanRunningRef.current = false
      updateScanProgress(null)
    }
  }, [
    isPickingCalibration,
    modelReady,
    onCancelCalibrationPicking,
    onScannedFramesChange,
    onTimeUpdate,
    updateScanProgress,
    videoMeta,
  ])

  // Automatically analyze the video right after upload once both video and model are ready
  useEffect(() => {
    if (!videoUrl || !videoMeta || !videoDataReady || !modelReady) return
    if (autoScannedUrlRef.current === videoUrl || scanRunningRef.current) return

    autoScannedUrlRef.current = videoUrl
    const timer = window.setTimeout(() => {
      void handleScanClip()
    }, 40)
    return () => window.clearTimeout(timer)
  }, [handleScanClip, modelReady, videoDataReady, videoMeta, videoUrl])

  // Allow optional manual re-analysis trigger from the advanced settings drawer
  useEffect(() => {
    if (reanalyzeToken === 0 || reanalyzeToken === handledReanalyzeRef.current) {
      return
    }
    handledReanalyzeRef.current = reanalyzeToken
    if (videoMeta && modelReady && !scanRunningRef.current) {
      void handleScanClip()
    }
  }, [handleScanClip, modelReady, reanalyzeToken, videoMeta])

  useEffect(() => {
    if (!activeIsPlaying || isScanning) return
    let rafId = 0

    const syncFrame = () => {
      const video = videoRef.current
      if (video) {
        onTimeUpdate(video.currentTime)
        if (scannedFrames.length > 0) {
          const nearest = findNearestRecord(scannedFrames, video.currentTime)
          if (nearest) {
            setActiveRecord(nearest)
          }
        }
      }
      rafId = requestAnimationFrame(syncFrame)
    }

    rafId = requestAnimationFrame(syncFrame)
    return () => cancelAnimationFrame(rafId)
  }, [activeIsPlaying, isScanning, onTimeUpdate, scannedFrames])

  const resetScanState = useCallback(() => {
    scanCancelRef.current = true
    autoScannedUrlRef.current = null
    setVideoDataReady(false)
    updateScanProgress(null)
    setActiveRecord(null)
    setDetectionError(null)
    onScannedFramesChange([])
  }, [onScannedFramesChange, updateScanProgress])

  const handleCanvasClick = (event: MouseEvent<HTMLCanvasElement>) => {
    if (!isPickingCalibration || !videoMeta) return
    const canvas = canvasRef.current
    if (!canvas) return

    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const x = ((event.clientX - rect.left) / rect.width) * videoMeta.width
    const y = ((event.clientY - rect.top) / rect.height) * videoMeta.height

    onAddCalibrationPoint({
      x: Math.max(0, Math.min(videoMeta.width, x)),
      y: Math.max(0, Math.min(videoMeta.height, y)),
    })
  }

  const openFilePicker = () => {
    fileInputRef.current?.click()
  }

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      setIsPlaying(false)
      resetScanState()
      onSelectFile(file)
    }
    event.target.value = ''
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      setIsPlaying(false)
      resetScanState()
      onSelectFile(file)
    }
  }

  const togglePlayback = async () => {
    const video = videoRef.current
    if (!video || isScanning || isPickingCalibration) return
    if (video.paused || video.ended) {
      try {
        await video.play()
        setIsPlaying(true)
      } catch {
        onVideoError(
          'Pemutaran video tertahan oleh browser. Klik tombol Putar sekali lagi.',
        )
      }
    } else {
      video.pause()
      setIsPlaying(false)
    }
  }

  const handleScrub = (event: ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current
    if (!video || isScanning) return
    const nextTime = Number(event.target.value)
    video.currentTime = nextTime
    onTimeUpdate(nextTime)
  }

  const aspectRatioStyle = videoMeta
    ? { aspectRatio: `${videoMeta.width} / ${videoMeta.height}` }
    : undefined

  const scanPct = scanProgress
    ? Math.round((scanProgress.current / Math.max(1, scanProgress.total)) * 100)
    : 0

  return (
    <section className="stage-section" aria-labelledby="stage-heading">
      <div className="stage-header">
        <h2 id="stage-heading" className="panel-heading">
          2. Video angkatan
        </h2>
        {videoMeta ? (
          <div className="stage-header-actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={openFilePicker}
              disabled={isScanning}
            >
              Ganti video
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setIsPlaying(false)
                resetScanState()
                onClearVideo()
              }}
              disabled={isScanning}
            >
              Hapus
            </button>
          </div>
        ) : null}
      </div>

      <input
        ref={fileInputRef}
        id="lift-video-upload"
        type="file"
        accept="video/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileInputChange}
      />

      {videoError ? (
        <div className="error-banner" role="alert">
          <p className="error-banner-title">Video belum bisa dibuka</p>
          <p className="error-banner-body">{videoError}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={openFilePicker}
          >
            Pilih video lain
          </button>
        </div>
      ) : null}

      {detectionError ? (
        <div className="error-banner" role="alert">
          <p className="error-banner-title">Analisis terhenti</p>
          <p className="error-banner-body">{detectionError}</p>
        </div>
      ) : null}

      {!videoUrl ? (
        <div
          className={`dropzone ${isDragOver ? 'dropzone--active' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <p className="dropzone-title">Masukkan video angkatanmu</p>
          <p className="dropzone-body">
            Rekam dari samping dengan kamera diam dan lingkaran plate terlihat
            utuh. Begitu video dipilih, RPE akan langsung dihitung otomatis.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={openFilePicker}
          >
            Pilih video angkatan
          </button>
          <p className="dropzone-hint">
            Bisa juga tarik file video (MP4, MOV, WebM) ke kotak ini. Video
            tidak dikirim ke server mana pun.
          </p>
        </div>
      ) : (
        <div className="player-shell">
          {isLoadingVideo ? (
            <div className="loading-strip" role="status" aria-live="polite">
              Menyiapkan video...
            </div>
          ) : null}

          {!modelReady && modelState.status === 'loading' ? (
            <div className="loading-strip" role="status" aria-live="polite">
              Menyiapkan pendeteksi barbel...
            </div>
          ) : null}

          {scanProgress ? (
            <div className="scan-progress-box" role="status" aria-live="polite">
              <div className="scan-progress-top">
                <span>Membaca gerakan barbel... {scanPct}%</span>
                <button
                  type="button"
                  className="btn btn--secondary btn--compact"
                  onClick={() => {
                    scanCancelRef.current = true
                  }}
                >
                  Batalkan
                </button>
              </div>
              <div className="progress-track" aria-hidden="true">
                <div
                  className="progress-fill"
                  style={{ width: `${scanPct}%` }}
                />
              </div>
            </div>
          ) : null}

          {isPickingCalibration ? (
            <div className="picking-strip" role="status" aria-live="polite">
              <span>
                {manualPoints.length === 0
                  ? 'Langkah 1 dari 2: Klik tepi paling ATAS lingkaran plate di video.'
                  : 'Langkah 2 dari 2: Klik tepi paling BAWAH lingkaran plate yang sama.'}
              </span>
              <button
                type="button"
                className="btn btn--secondary btn--compact"
                onClick={onCancelCalibrationPicking}
              >
                Batal (Esc)
              </button>
            </div>
          ) : null}

          <div className="video-canvas-backdrop">
            <div className="video-canvas-frame" style={aspectRatioStyle}>
              <video
                ref={videoRef}
                src={videoUrl}
                width={videoMeta?.width ?? 1280}
                height={videoMeta?.height ?? 720}
                playsInline
                preload="auto"
                className="stage-video"
                onLoadedMetadata={(event) => {
                  const vid = event.currentTarget
                  onVideoLoaded(vid.videoWidth, vid.videoHeight, vid.duration)
                }}
                onLoadedData={() => {
                  setVideoDataReady(true)
                }}
                onSeeked={(event) => {
                  const vid = event.currentTarget
                  if (isScanning) return
                  if (scannedFrames.length > 0) {
                    const nearest = findNearestRecord(
                      scannedFrames,
                      vid.currentTime,
                    )
                    if (nearest) {
                      setActiveRecord(nearest)
                    }
                  }
                }}
                onError={() => {
                  onVideoError(
                    'Format video ini belum didukung browser. Coba gunakan file video MP4 standar.',
                  )
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onTimeUpdate={(event) => {
                  onTimeUpdate(event.currentTarget.currentTime)
                }}
              />
              <canvas
                ref={canvasRef}
                width={videoMeta?.width ?? 1280}
                height={videoMeta?.height ?? 720}
                className={`stage-canvas ${isPickingCalibration ? 'stage-canvas--picking' : ''}`}
                aria-hidden={!isPickingCalibration}
                aria-label={
                  isPickingCalibration
                    ? 'Klik tepi atas dan bawah plate di video'
                    : undefined
                }
                onClick={handleCanvasClick}
              />
            </div>
          </div>

          <div className="playback-bar">
            <div className="playback-buttons">
              <button
                type="button"
                className="btn btn--primary"
                onClick={togglePlayback}
                disabled={isLoadingVideo || isScanning || isPickingCalibration}
              >
                {activeIsPlaying ? 'Jeda' : 'Putar video'}
              </button>

              <button
                type="button"
                className="btn btn--secondary"
                aria-pressed={showBarPath}
                onClick={onToggleBarPath}
                disabled={isLoadingVideo}
              >
                {showBarPath
                  ? 'Sembunyikan jalur bar'
                  : 'Tampilkan jalur bar'}
              </button>
            </div>

            <div className="scrubber-row">
              <label htmlFor="video-timeline" className="scrubber-label">
                Posisi
              </label>
              <input
                id="video-timeline"
                type="range"
                className="scrubber-input"
                min={0}
                max={videoMeta?.duration || 0}
                step={0.01}
                value={currentTime}
                disabled={isLoadingVideo || !videoMeta || isScanning}
                onChange={handleScrub}
              />
              <span className="time-readout">
                {formatSimpleTime(currentTime)} /{' '}
                {formatSimpleTime(videoMeta?.duration ?? 0)}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
