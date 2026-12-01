import { ArrowLeft, Play } from 'lucide-react'

export default function TestCaseActionBar({ route, onBack, onRunLive, tripControls }) {
  return (
    <div className="w-full shrink-0 rounded-2xl bg-surface p-3.5 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-border">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-muted transition hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Tests
      </button>

      <p className="truncate text-sm font-semibold text-ink">
        {route.start} → {route.finish}
      </p>
      <p className="mt-0.5 text-xs text-muted">Stored benchmark result — not a live run.</p>

      {tripControls && <div className="mt-3">{tripControls}</div>}

      <button
        type="button"
        onClick={() => onRunLive(route)}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition active:scale-[0.98]"
      >
        <Play className="h-4 w-4" />
        Run live
      </button>
    </div>
  )
}
