import { Loader2 } from 'lucide-react'

const REPEATS = [1, 2, 3, 4]

export default function RouteTripPills({ selected = null, onSelect, available = REPEATS, loadingRepeats = [], disabledNote, framed = true }) {
  const availableSet = new Set(available)
  const loadingSet = new Set(loadingRepeats)
  const noneAvailable = REPEATS.every((repeat) => !availableSet.has(repeat))

  return (
    <div className={framed ? 'rounded-xl bg-surface p-3 ring-1 ring-border' : ''}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Trip length">
        <Pill selected={selected === null} title="A → B, one way" onClick={() => onSelect(null)}>One-way</Pill>
        <span className="ml-1 mr-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Round trip</span>
        {REPEATS.map((repeat) => {
          const loading = loadingSet.has(repeat)
          const disabled = !availableSet.has(repeat) && !loading
          return (
            <Pill
              key={repeat}
              selected={selected === repeat}
              disabled={disabled}
              title={disabled ? (disabledNote ?? 'Not available for this route') : `A → B → A, ${repeat} ${repeat === 1 ? 'time' : 'times'}`}
              onClick={() => onSelect(repeat)}
            >
              {loading && <Loader2 className="h-3 w-3 animate-spin" />}
              ×{repeat}
            </Pill>
          )
        })}
      </div>
      <p className="mt-2 text-[10.5px] leading-snug text-muted">
        {noneAvailable && disabledNote
          ? disabledNote
          : 'One-way without a top-up at the destination is unfair: fuel left in the tank counts as free. With the top-up, both trucks end full and the comparison is fair. Round trips carry leftover fuel into the next leg and top up at the end.'}
      </p>
    </div>
  )
}

function Pill({ selected, disabled = false, title, onClick, children }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${selected ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted hover:text-ink'}`}
    >
      {children}
    </button>
  )
}
