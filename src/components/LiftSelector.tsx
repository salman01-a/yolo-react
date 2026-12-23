import { LIFT_OPTIONS, type LiftType } from '../types'

interface LiftSelectorProps {
  selectedLift: LiftType
  onChange: (lift: LiftType) => void
}

export function LiftSelector({ selectedLift, onChange }: LiftSelectorProps) {
  const activeOption =
    LIFT_OPTIONS.find((option) => option.id === selectedLift) ?? LIFT_OPTIONS[0]

  return (
    <section className="lift-bar-card" aria-labelledby="lift-bar-heading">
      <div className="lift-bar-top">
        <h2 id="lift-bar-heading" className="panel-heading">
          1. Pilih jenis angkatan
        </h2>
        <p className="lift-bar-hint">{activeOption.concentricNote}</p>
      </div>

      <div className="lift-pill-row" role="group" aria-label="Pilih angkatan SBD">
        {LIFT_OPTIONS.map((option) => {
          const isSelected = option.id === selectedLift
          return (
            <button
              key={option.id}
              type="button"
              className={`lift-choice-btn ${isSelected ? 'lift-choice-btn--active' : ''}`}
              aria-pressed={isSelected}
              onClick={() => onChange(option.id)}
            >
              <span>{option.label}</span>
              {isSelected ? (
                <span className="lift-choice-check" aria-hidden="true">
                  Aktif
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}
