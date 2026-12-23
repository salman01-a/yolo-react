import { useState } from 'react'
import { LIFT_OPTIONS, type SavedSetRecord } from '../types'

interface SetHistoryPanelProps {
  sets: SavedSetRecord[]
  onDeleteSet: (id: string) => void
  onClearAll: () => void
}

function formatSavedDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function SetHistoryPanel({
  sets,
  onDeleteSet,
  onClearAll,
}: SetHistoryPanelProps) {
  const [confirmingClear, setConfirmingClear] = useState(false)

  const getLiftLabel = (liftId: SavedSetRecord['lift']) =>
    LIFT_OPTIONS.find((item) => item.id === liftId)?.label ?? liftId

  return (
    <section className="stage-section" aria-labelledby="history-heading">
      <div className="stage-header">
        <div className="history-title-group">
          <h2 id="history-heading" className="panel-heading">
            Catatan latihan tersimpan
          </h2>
          <span className="reps-count-label">
            {sets.length === 0 ? 'Belum ada catatan' : `${sets.length} set`}
          </span>
        </div>

        {sets.length > 0 ? (
          <div className="stage-header-actions">
            {confirmingClear ? (
              <>
                <button
                  type="button"
                  className="btn btn--primary btn--compact"
                  onClick={() => {
                    onClearAll()
                    setConfirmingClear(false)
                  }}
                >
                  Ya, hapus semua
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--compact"
                  onClick={() => setConfirmingClear(false)}
                >
                  Batal
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--secondary btn--compact"
                onClick={() => setConfirmingClear(true)}
              >
                Hapus semua
              </button>
            )}
          </div>
        ) : null}
      </div>

      {sets.length === 0 ? (
        <p className="panel-note">
          Catatan set yang kamu simpan akan muncul di sini dan tetap tersimpan
          di browser ini walaupun halaman ditutup.
        </p>
      ) : (
        <ul className="history-card-list">
          {sets.map((entry) => {
            const liftName = getLiftLabel(entry.lift)
            const displayRpeClean = entry.displayRpe.startsWith('@')
              ? `RPE ${entry.displayRpe.slice(1)}`
              : entry.displayRpe

            return (
              <li key={entry.id} className="history-card-item">
                <div className="history-card-main">
                  <div className="history-card-top">
                    <strong className="history-lift-title">
                      {liftName}
                      {entry.weightKg !== null ? ` · ${entry.weightKg} kg` : ''}
                    </strong>
                    <span className="history-rpe-pill">{displayRpeClean}</span>
                  </div>

                  <p className="history-card-meta">
                    {entry.repCount} repetisi
                    {entry.feltRpe !== null
                      ? ` · Rasa aslimu: RPE ${Number.isInteger(entry.feltRpe) ? entry.feltRpe : entry.feltRpe.toFixed(1)}`
                      : ''}
                    {` · ${formatSavedDate(entry.savedAtIso)}`}
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn--secondary btn--compact"
                  aria-label={`Hapus catatan ${liftName} tanggal ${formatSavedDate(entry.savedAtIso)}`}
                  onClick={() => onDeleteSet(entry.id)}
                >
                  Hapus
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
