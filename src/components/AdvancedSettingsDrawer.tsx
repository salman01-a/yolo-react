import { useState, type FormEvent } from 'react'
import {
  DEFAULT_1RM_VELOCITY,
  MAX_CUSTOM_1RM_MS,
  MIN_CUSTOM_1RM_MS,
} from '../lib/rpeEstimator'
import {
  CALIBRATION_REFERENCE_OPTIONS,
  LIFT_OPTIONS,
  type CalibrationMode,
  type CalibrationPoint,
  type LiftType,
  type ModelLoadState,
  type PersonalSpeedProfile,
} from '../types'

interface AdvancedSettingsDrawerProps {
  isOpen: boolean
  onToggleOpen: (open: boolean) => void
  modelState: ModelLoadState
  onRetryModel: () => void
  hasVideo: boolean
  isScanning: boolean
  onReanalyze: () => void
  calibrationMode: CalibrationMode
  onCalibrationModeChange: (mode: CalibrationMode) => void
  referenceMeters: number
  onReferenceMetersChange: (meters: number) => void
  manualPoints: CalibrationPoint[]
  isPickingCalibration: boolean
  onStartPickingCalibration: () => void
  onCancelPickingCalibration: () => void
  onClearManualPoints: () => void
  confidenceThreshold: number
  onConfidenceChange: (value: number) => void
  showBoxes: boolean
  onToggleBoxes: () => void
  profile: PersonalSpeedProfile
  selectedLift: LiftType
  lastRepVelocityMs: number | null
  onUpdateLiftSpeed: (lift: LiftType, speedMs: number | null) => void
  onResetProfile: () => void
}

function getSensitivityWord(threshold: number): string {
  if (threshold <= 0.15) return 'Sangat peka (tangkap semua)'
  if (threshold <= 0.3) return 'Normal (disarankan)'
  return 'Ketat (hanya yang sangat jelas)'
}

export function AdvancedSettingsDrawer({
  isOpen,
  onToggleOpen,
  modelState,
  onRetryModel,
  hasVideo,
  isScanning,
  onReanalyze,
  calibrationMode,
  onCalibrationModeChange,
  referenceMeters,
  onReferenceMetersChange,
  manualPoints,
  isPickingCalibration,
  onStartPickingCalibration,
  onCancelPickingCalibration,
  onClearManualPoints,
  confidenceThreshold,
  onConfidenceChange,
  showBoxes,
  onToggleBoxes,
  profile,
  selectedLift,
  lastRepVelocityMs,
  onUpdateLiftSpeed,
  onResetProfile,
}: AdvancedSettingsDrawerProps) {
  const [drafts, setDrafts] = useState<Record<LiftType, string>>(() => ({
    squat: profile.squat !== null ? profile.squat.toFixed(2) : '',
    bench: profile.bench !== null ? profile.bench.toFixed(2) : '',
    deadlift: profile.deadlift !== null ? profile.deadlift.toFixed(2) : '',
  }))
  const [profileError, setProfileError] = useState<string | null>(null)
  const [profileStatus, setProfileStatus] = useState<string | null>(null)

  const activeLiftLabel =
    LIFT_OPTIONS.find((item) => item.id === selectedLift)?.label ?? 'Squat'

  const hasAnyCustom =
    profile.squat !== null ||
    profile.bench !== null ||
    profile.deadlift !== null

  const handleProfileSubmit = (event: FormEvent) => {
    event.preventDefault()
    for (const option of LIFT_OPTIONS) {
      const trimmed = drafts[option.id].trim()
      if (trimmed === '') continue
      const parsed = Number(trimmed)
      if (
        !Number.isFinite(parsed) ||
        parsed < MIN_CUSTOM_1RM_MS ||
        parsed > MAX_CUSTOM_1RM_MS
      ) {
        setProfileStatus(null)
        setProfileError(
          `Kecepatan maksimal ${option.label} harus di antara ${MIN_CUSTOM_1RM_MS.toFixed(2)} sampai ${MAX_CUSTOM_1RM_MS.toFixed(2)}, atau kosongkan untuk memakai standar.`,
        )
        return
      }
    }

    setProfileError(null)
    for (const option of LIFT_OPTIONS) {
      const trimmed = drafts[option.id].trim()
      onUpdateLiftSpeed(
        option.id,
        trimmed === '' ? null : Number(Number(trimmed).toFixed(2)),
      )
    }
    setProfileStatus('Penyesuaian kecepatan pribadi tersimpan.')
  }

  const handleUseCurrentAsMax = () => {
    if (lastRepVelocityMs === null) return
    const clamped = Math.min(
      MAX_CUSTOM_1RM_MS,
      Math.max(MIN_CUSTOM_1RM_MS, Number(lastRepVelocityMs.toFixed(2))),
    )
    setProfileError(null)
    setDrafts((prev) => ({ ...prev, [selectedLift]: clamped.toFixed(2) }))
    onUpdateLiftSpeed(selectedLift, clamped)
    setProfileStatus(
      `Set ini dijadikan patokan beban maksimal (RPE 10) untuk ${activeLiftLabel}.`,
    )
  }

  const handleResetProfile = () => {
    setProfileError(null)
    setDrafts({ squat: '', bench: '', deadlift: '' })
    onResetProfile()
    setProfileStatus('Dikembalikan ke patokan standar.')
  }

  return (
    <details
      className="settings-drawer"
      open={isOpen}
      onToggle={(event) => onToggleOpen(event.currentTarget.open)}
    >
      <summary className="settings-summary">
        <span>Pengaturan akurasi &amp; kalibrasi (opsional)</span>
        <span className="settings-summary-hint">
          {isOpen ? 'Tutup' : 'Buka jika hasil kurang pas'}
        </span>
      </summary>

      <div className="settings-grid">
        <div className="settings-card">
          <h3 className="chart-title">Ukuran plate &amp; kalibrasi jarak</h3>
          <p className="panel-note">
            Secara bawaan aplikasi mengukur otomatis dari plate standar 45 cm.
            Jika hasil RPE terasa kurang akurat, klik ujung atas dan bawah plate
            di video secara manual.
          </p>

          <div className="select-field">
            <label htmlFor="reference-size-select" className="field-label">
              Jenis plate di video
            </label>
            <select
              id="reference-size-select"
              className="select-input"
              value={String(referenceMeters)}
              onChange={(event) =>
                onReferenceMetersChange(Number(event.target.value))
              }
            >
              {CALIBRATION_REFERENCE_OPTIONS.map((option) => (
                <option key={option.meters} value={String(option.meters)}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div
            className="mode-toggle-row"
            role="group"
            aria-label="Cara ukur plate"
          >
            <button
              type="button"
              className={`mode-button ${calibrationMode === 'auto' ? 'mode-button--active' : ''}`}
              aria-pressed={calibrationMode === 'auto'}
              onClick={() => onCalibrationModeChange('auto')}
            >
              Otomatis
            </button>
            <button
              type="button"
              className={`mode-button ${calibrationMode === 'manual' ? 'mode-button--active' : ''}`}
              aria-pressed={calibrationMode === 'manual'}
              onClick={() => onCalibrationModeChange('manual')}
            >
              Klik manual di video
            </button>
          </div>

          {calibrationMode === 'manual' ? (
            <div className="manual-actions">
              {isPickingCalibration ? (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={onCancelPickingCalibration}
                >
                  Batal memilih titik (Esc)
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={onStartPickingCalibration}
                  disabled={!hasVideo}
                >
                  {manualPoints.length === 2
                    ? 'Ukur ulang plate di video'
                    : 'Klik 2 ujung plate di video'}
                </button>
              )}

              {manualPoints.length > 0 ? (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={onClearManualPoints}
                >
                  Reset titik
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="settings-card">
          <h3 className="chart-title">Kepekaan pendeteksi barbel</h3>
          <p className="panel-note">
            Jika gerakan barbel tidak terbaca, geser ke arah kiri (lebih peka)
            atau tampilkan kotak kuning untuk melihat apa yang dideteksi kamera.
          </p>

          {modelState.status === 'error' ? (
            <div className="error-banner" role="alert">
              <p className="error-banner-body">{modelState.message}</p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={onRetryModel}
              >
                Muat ulang model
              </button>
            </div>
          ) : null}

          <div className="slider-field">
            <div className="slider-header">
              <label htmlFor="confidence-slider" className="field-label">
                Batas deteksi
              </label>
              <span className="profile-tag">
                {getSensitivityWord(confidenceThreshold)}
              </span>
            </div>
            <input
              id="confidence-slider"
              type="range"
              className="range-input"
              min={0.05}
              max={0.6}
              step={0.05}
              value={confidenceThreshold}
              onChange={(event) =>
                onConfidenceChange(Number(event.target.value))
              }
            />
          </div>

          <label className="class-option">
            <input
              type="checkbox"
              className="class-checkbox"
              checked={showBoxes}
              onChange={onToggleBoxes}
            />
            <span className="class-name">
              Tampilkan kotak deteksi kuning di video
            </span>
          </label>

          {hasVideo ? (
            <div className="manual-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={onReanalyze}
                disabled={isScanning || modelState.status !== 'ready'}
              >
                Analisis ulang video
              </button>
            </div>
          ) : null}
        </div>

        <div className="settings-card settings-card--wide">
          <h3 className="chart-title">
            Sesuaikan patokan beban maksimalmu (opsional)
          </h3>
          <p className="panel-note">
            Setiap orang punya kecepatan berbeda saat angkatan mentok (RPE 10).
            Jika kamu merekam angkatan maksimal 1RM-mu, klik tombol Gunakan set
            ini sebagai patokan RPE 10, atau isi manual.
          </p>

          <form
            className="profile-form"
            onSubmit={handleProfileSubmit}
            noValidate
          >
            <div className="profile-inputs-grid">
              {LIFT_OPTIONS.map((option) => {
                const inputId = `one-rm-${option.id}`
                const defaultSpeed = DEFAULT_1RM_VELOCITY[option.id]
                return (
                  <div key={option.id} className="number-field">
                    <label htmlFor={inputId} className="field-label">
                      {option.label} (patokan RPE 10)
                    </label>
                    <input
                      id={inputId}
                      type="number"
                      inputMode="decimal"
                      className="text-input"
                      min={MIN_CUSTOM_1RM_MS}
                      max={MAX_CUSTOM_1RM_MS}
                      step={0.01}
                      placeholder={`Standar (${defaultSpeed.toFixed(2)})`}
                      value={drafts[option.id]}
                      onChange={(event) => {
                        const val = event.target.value
                        setDrafts((prev) => ({ ...prev, [option.id]: val }))
                      }}
                    />
                  </div>
                )
              })}
            </div>

            {profileError ? (
              <p className="field-error" role="alert">
                {profileError}
              </p>
            ) : null}

            {profileStatus ? (
              <p className="field-status" role="status" aria-live="polite">
                {profileStatus}
              </p>
            ) : null}

            <div className="profile-actions">
              <button type="submit" className="btn btn--primary">
                Simpan patokan pribadi
              </button>

              {lastRepVelocityMs !== null ? (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={handleUseCurrentAsMax}
                >
                  Jadikan video ini patokan RPE 10 {activeLiftLabel}
                </button>
              ) : null}

              <button
                type="button"
                className="btn btn--secondary"
                onClick={handleResetProfile}
                disabled={!hasAnyCustom}
              >
                Kembalikan ke standar
              </button>
            </div>
          </form>
        </div>
      </div>
    </details>
  )
}
