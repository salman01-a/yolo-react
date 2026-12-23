import { useState, type FormEvent } from 'react'
import {
  estimateRpeFromVelocity,
  getLiftRpeTable,
  getRepPaceWord,
} from '../lib/rpeEstimator'
import {
  LIFT_OPTIONS,
  type DetectedRep,
  type LiftType,
  type RpeEstimate,
} from '../types'
import type { ScanProgressState } from './VideoStage'

interface RpeResultPanelProps {
  selectedLift: LiftType
  customOneRmMs: number | null
  hasVideo: boolean
  hasScan: boolean
  isCalibrated: boolean
  calibrationWarning: string | null
  scanProgress: ScanProgressState | null
  reps: DetectedRep[]
  rpeEstimate: RpeEstimate | null
  currentTime: number
  onJumpToRep: (time: number) => void
  onStartManualCalibration: () => void
  onReanalyze: () => void
  onSaveSet: (params: { weightKg: number | null; feltRpe: number | null }) => void
}

const CHART_WIDTH = 520
const CHART_HEIGHT = 185
const PAD_TOP = 26
const PAD_RIGHT = 82
const PAD_BOTTOM = 34
const PAD_LEFT = 16

export function RpeResultPanel({
  selectedLift,
  customOneRmMs,
  hasVideo,
  hasScan,
  isCalibrated,
  calibrationWarning,
  scanProgress,
  reps,
  rpeEstimate,
  currentTime,
  onJumpToRep,
  onStartManualCalibration,
  onReanalyze,
  onSaveSet,
}: RpeResultPanelProps) {
  const [weightInput, setWeightInput] = useState('')
  const [feltRpeInput, setFeltRpeInput] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveConfirm, setSaveConfirm] = useState<string | null>(null)

  const liftLabel =
    LIFT_OPTIONS.find((item) => item.id === selectedLift)?.label ?? 'Squat'
  const table = getLiftRpeTable(selectedLift, customOneRmMs)
  const maxRefRow = table[0]
  const lastRep = reps.length > 0 ? reps[reps.length - 1] : null
  const isScanning = scanProgress !== null
  const scanPct = scanProgress
    ? Math.round((scanProgress.current / Math.max(1, scanProgress.total)) * 100)
    : 0

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM

  const maxSpeedInReps =
    reps.length > 0 ? Math.max(...reps.map((r) => r.meanVelocityMs)) : 0
  const yMax = Math.max(
    0.75,
    Math.ceil(
      (Math.max(maxSpeedInReps, table[table.length - 1].velocityMs) + 0.12) *
        10,
    ) / 10,
  )

  const yForVelocity = (v: number) => {
    const clamped = Math.max(0, Math.min(yMax, v))
    return PAD_TOP + plotHeight - (clamped / yMax) * plotHeight
  }

  const chartSummary =
    reps.length > 0
      ? `Grafik kecepatan repetisi ${liftLabel}: ${reps
          .map((r) => {
            const est = estimateRpeFromVelocity(
              selectedLift,
              r.meanVelocityMs,
              customOneRmMs,
            )
            return `Repetisi ${r.repNumber} ${getRepPaceWord(est.estimatedRpe, est.isBelowTable)} (${est.displayRpe})`
          })
          .join(', ')}.`
      : ''

  const handleSaveSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!rpeEstimate || !lastRep) return

    let weightKg: number | null = null
    if (weightInput.trim() !== '') {
      const parsedWeight = Number(weightInput.trim())
      if (
        !Number.isFinite(parsedWeight) ||
        parsedWeight <= 0 ||
        parsedWeight > 600
      ) {
        setSaveConfirm(null)
        setSaveError('Isi beban antara 1 sampai 600 kg, atau kosongkan saja.')
        return
      }
      weightKg = Number(parsedWeight.toFixed(1))
    }

    let feltRpe: number | null = null
    if (feltRpeInput.trim() !== '') {
      const parsedRpe = Number(feltRpeInput.trim())
      if (!Number.isFinite(parsedRpe) || parsedRpe < 5 || parsedRpe > 10) {
        setSaveConfirm(null)
        setSaveError('Isi RPE antara 5 sampai 10, atau kosongkan saja.')
        return
      }
      feltRpe = Number(parsedRpe.toFixed(1))
    }

    setSaveError(null)
    onSaveSet({ weightKg, feltRpe })
    setSaveConfirm(`Tersimpan ke catatan latihan (${rpeEstimate.displayRpe}).`)
  }

  return (
    <section className="result-card" aria-labelledby="rpe-heading">
      <h2 id="rpe-heading" className="panel-heading">
        3. Hasil RPE kamu
      </h2>

      {!hasVideo ? (
        <div className="empty-result-box">
          <p className="empty-result-title">Menunggu video angkatan</p>
          <p className="panel-note">
            Pilih jenis angkatan di atas lalu masukkan videomu. Hasil RPE dan
            sisa tenaga akan langsung muncul di sini secara otomatis.
          </p>
        </div>
      ) : isScanning ? (
        <div className="empty-result-box" role="status" aria-live="polite">
          <p className="empty-result-title">
            Menghitung RPE {liftLabel}... {scanPct}%
          </p>
          <p className="panel-note">
            Sedang melacak kecepatan dorongan barbelmu dari awal sampai akhir
            set.
          </p>
        </div>
      ) : !hasScan ? (
        <div className="empty-result-box">
          <p className="empty-result-title">Analisis belum selesai</p>
          <p className="panel-note">
            Klik tombol di bawah untuk mulai menghitung RPE dari video ini.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={onReanalyze}
          >
            Hitung RPE sekarang
          </button>
        </div>
      ) : !isCalibrated ? (
        <div className="empty-result-box">
          <p className="empty-result-title">Perlu klik ukuran plate</p>
          <p className="panel-note">
            Klik ujung atas dan bawah lingkaran plate di video supaya aplikasi
            tahu skala jarak sebenarnya.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={onStartManualCalibration}
          >
            Klik 2 ujung plate di video
          </button>
        </div>
      ) : !rpeEstimate || !lastRep ? (
        <div className="empty-result-box">
          <p className="empty-result-title">
            Gerakan repetisi belum terbaca penuh
          </p>
          <p className="panel-note">
            Pastikan video direkam dari samping dengan plate terlihat jelas.
            Jika barbel kurang terdeteksi, buka Pengaturan Akurasi di bawah
            untuk menurunkan batas sensitivitas atau ukur plate secara manual.
          </p>
          <div className="stage-header-actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onStartManualCalibration}
            >
              Ukur plate manual
            </button>
          </div>
        </div>
      ) : (
        <div className="rpe-content">
          <div className="rpe-spotlight">
            <span className="rpe-kicker">Estimasi {liftLabel}</span>
            <div className="rpe-main-number">{rpeEstimate.displayRpe}</div>
            <p className="rpe-plain-rir">{rpeEstimate.rirText}</p>
            <p className="rpe-plain-summary">{rpeEstimate.effortLabel}</p>
            {rpeEstimate.usingCustomProfile ? (
              <p className="rpe-profile-badge">
                Menggunakan profil kecepatan maksimal pribadimu
              </p>
            ) : null}
          </div>

          {calibrationWarning ? (
            <div className="calibration-warning" role="status">
              <p className="calibration-warning-body">{calibrationWarning}</p>
              <button
                type="button"
                className="btn btn--secondary btn--compact"
                onClick={onStartManualCalibration}
              >
                Ukur plate manual
              </button>
            </div>
          ) : null}

          {reps.length >= 2 ? (
            <div className="chart-block">
              <div className="chart-header">
                <h3 className="chart-title">
                  Kecepatan dorongan tiap repetisi
                </h3>
                <span className="chart-caption">
                  Batang lebih pendek berarti dorongan makin berat
                </span>
              </div>

              <div className="chart-svg-wrap">
                <svg
                  viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                  width={CHART_WIDTH}
                  height={CHART_HEIGHT}
                  className="speed-chart-svg"
                  role="img"
                  aria-label={chartSummary}
                >
                  <line
                    x1={PAD_LEFT}
                    x2={PAD_LEFT + plotWidth}
                    y1={PAD_TOP + plotHeight}
                    y2={PAD_TOP + plotHeight}
                    className="chart-grid-line"
                  />

                  {/* Single simple reference line: Batas Mentok (RPE 10) */}
                  <g>
                    <line
                      x1={PAD_LEFT}
                      x2={PAD_LEFT + plotWidth}
                      y1={yForVelocity(maxRefRow.velocityMs)}
                      y2={yForVelocity(maxRefRow.velocityMs)}
                      className="chart-ref-line chart-ref-line--max"
                    />
                    <text
                      x={PAD_LEFT + plotWidth + 8}
                      y={yForVelocity(maxRefRow.velocityMs) + 4}
                      textAnchor="start"
                      className="chart-ref-text chart-ref-text--max"
                    >
                      Batas RPE 10
                    </text>
                  </g>

                  {reps.map((rep, index) => {
                    const slotWidth = plotWidth / reps.length
                    const barWidth = Math.min(60, Math.max(22, slotWidth * 0.54))
                    const barX =
                      PAD_LEFT + index * slotWidth + (slotWidth - barWidth) / 2
                    const barY = yForVelocity(rep.meanVelocityMs)
                    const barHeight = Math.max(4, PAD_TOP + plotHeight - barY)
                    const isLast = index === reps.length - 1
                    const repEst = estimateRpeFromVelocity(
                      selectedLift,
                      rep.meanVelocityMs,
                      customOneRmMs,
                    )

                    return (
                      <g key={rep.repNumber}>
                        <rect
                          x={barX}
                          y={barY}
                          width={barWidth}
                          height={barHeight}
                          rx={4}
                          className={
                            isLast ? 'chart-bar chart-bar--last' : 'chart-bar'
                          }
                        />
                        <text
                          x={barX + barWidth / 2}
                          y={Math.max(15, barY - 7)}
                          textAnchor="middle"
                          className="chart-value-text"
                        >
                          {getRepPaceWord(
                            repEst.estimatedRpe,
                            repEst.isBelowTable,
                          )}
                        </text>
                        <text
                          x={barX + barWidth / 2}
                          y={CHART_HEIGHT - 10}
                          textAnchor="middle"
                          className="chart-axis-text"
                        >
                          Rep {rep.repNumber}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </div>
            </div>
          ) : null}

          <div className="simple-reps-block">
            <h3 className="chart-title">
              Ringkasan {reps.length} repetisi yang terbaca
            </h3>
            <ul className="simple-rep-list">
              {reps.map((rep, idx) => {
                const isLast = idx === reps.length - 1
                const isAtPlayhead =
                  currentTime >= rep.startTime - 0.08 &&
                  currentTime <= rep.endTime + 0.08
                const repEst = estimateRpeFromVelocity(
                  selectedLift,
                  rep.meanVelocityMs,
                  customOneRmMs,
                )
                const paceWord = getRepPaceWord(
                  repEst.estimatedRpe,
                  repEst.isBelowTable,
                )

                return (
                  <li
                    key={rep.repNumber}
                    className={`simple-rep-item ${isAtPlayhead ? 'simple-rep-item--active' : ''}`}
                  >
                    <div className="simple-rep-info">
                      <span className="simple-rep-title">
                        Repetisi {rep.repNumber}
                        {isLast && reps.length > 1 ? ' (Penentu RPE)' : ''}
                      </span>
                      <span className="simple-rep-desc">
                        {paceWord} · {repEst.displayRpe}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="btn btn--secondary btn--compact"
                      onClick={() => onJumpToRep(rep.startTime)}
                    >
                      Lihat
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <form className="save-set-form" onSubmit={handleSaveSubmit} noValidate>
            <h3 className="chart-title">Simpan ke catatan latihan</h3>
            <div className="save-set-fields">
              <div className="number-field">
                <label htmlFor="log-weight-input" className="field-label">
                  Beban (kg, opsional)
                </label>
                <input
                  id="log-weight-input"
                  type="number"
                  inputMode="decimal"
                  className="text-input"
                  min={0.5}
                  max={600}
                  step={0.5}
                  placeholder="Contoh: 120"
                  value={weightInput}
                  onChange={(event) => setWeightInput(event.target.value)}
                />
              </div>

              <div className="number-field">
                <label htmlFor="log-felt-rpe-input" className="field-label">
                  RPE yang dirasakan (opsional)
                </label>
                <input
                  id="log-felt-rpe-input"
                  type="number"
                  inputMode="decimal"
                  className="text-input"
                  min={5}
                  max={10}
                  step={0.5}
                  placeholder="Contoh: 8.5"
                  value={feltRpeInput}
                  onChange={(event) => setFeltRpeInput(event.target.value)}
                />
              </div>

              <div className="save-set-submit">
                <button type="submit" className="btn btn--primary">
                  Simpan set
                </button>
              </div>
            </div>

            {saveError ? (
              <p className="field-error" role="alert">
                {saveError}
              </p>
            ) : null}

            {saveConfirm ? (
              <p className="field-status" role="status" aria-live="polite">
                {saveConfirm}
              </p>
            ) : null}
          </form>
        </div>
      )}
    </section>
  )
}
