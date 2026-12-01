import { Route, MapPinned, Map as MapIcon, Columns2 } from 'lucide-react'
import ComparisonPanel from './ComparisonPanel.jsx'
import StopsComparison from './StopsComparison.jsx'

function StatCard({ icon, label, value, accent = false }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface p-4 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-border">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          accent ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted'
        }`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
        <p className="truncate text-lg font-semibold text-ink">{value}</p>
      </div>
    </div>
  )
}

function MapModeControl({ splitView, onToggleSplitView }) {
  return (
    <div className="rounded-xl bg-surface p-3 ring-1 ring-border">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => splitView && onToggleSplitView()}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
            !splitView ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink'
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" />
          Single map
        </button>
        <button
          type="button"
          onClick={() => !splitView && onToggleSplitView()}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
            splitView ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink'
          }`}
        >
          <Columns2 className="h-3.5 w-3.5" />
          Split view
        </button>
      </div>
      <p className="mt-2 px-0.5 text-[11px] leading-snug text-muted">
        Single map overlays both routes together; split view gives the optimal and baseline routes their own side-by-side map.
      </p>
    </div>
  )
}

export default function SummaryPanel({
  result,
  children,
  baselineResult,
  baselineLoading,
  baselineError,
  splitView,
  onToggleSplitView,
  style,
}) {
  if (!result) {
    return (
      <aside style={style} className="flex shrink-0 flex-col gap-4 overflow-y-auto border-l border-border bg-canvas p-4">
        {children}
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted">
          <MapPinned className="h-7 w-7 text-muted/60" />
          Plan a trip to see the route summary and fuel stops here.
        </div>
      </aside>
    )
  }

  return (
    <aside style={style} className="flex shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-canvas p-4">
      {children}

      <StatCard
        icon={<Route className="h-5 w-5" />}
        label="Total distance (actual route)"
        value={`${result.distance_miles.toLocaleString()} mi`}
      />

      <ComparisonPanel
        optimal={result}
        baseline={baselineResult}
        baselineLoading={baselineLoading}
        baselineError={baselineError}
      />

      {(result.fuel_warning || baselineResult?.fuel_warning) && (
        <div className="space-y-1">
          {result.fuel_warning && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-500">Optimal: {result.fuel_warning}</p>}
          {baselineResult?.fuel_warning && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-500">Baseline: {baselineResult.fuel_warning}</p>}
        </div>
      )}

      <MapModeControl splitView={splitView} onToggleSplitView={onToggleSplitView} />

      <div className="mt-1 flex items-center justify-between px-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Stops in order</p>
      </div>

      <StopsComparison
        optimal={result}
        baseline={baselineResult}
        baselineLoading={baselineLoading}
        baselineError={baselineError}
      />
    </aside>
  )
}
