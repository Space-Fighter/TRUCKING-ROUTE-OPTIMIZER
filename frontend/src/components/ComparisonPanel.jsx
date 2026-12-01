import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'

const METRICS = [
  { key: 'num_stops', label: 'Fuel stops', format: (v) => `${v}` },
  { key: 'avg_price_per_gallon', label: 'Avg $/gal', format: (v) => `$${v.toFixed(2)}` },
  { key: 'total_detour_miles', label: 'Detour miles', format: (v) => `${v.toFixed(1)} mi` },
  { key: 'elapsed_ms', label: 'Server time', format: (v) => `${v.toFixed(0)} ms` },
  { key: 'osrm_call_count', label: 'OSRM calls', format: (v) => `${v}` },
]

function Column({ title, swatchClass, result, loading, error }) {
  if (loading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-surface p-4 text-xs text-muted ring-1 ring-border">
        <Loader2 className="h-4 w-4 animate-spin" />
        Computing {title.toLowerCase()}…
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex-1 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
        {error}
      </div>
    )
  }

  if (!result) return <div className="flex-1" />

  if (result.feasible === false) {
    return (
      <div className="flex-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-500">
          <AlertTriangle className="h-3.5 w-3.5" />
          {title}: infeasible
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink/80">
          {result.infeasible_reason || 'No valid sequence of fuel stops covers this trip.'}
        </p>
      </div>
    )
  }

  return (
    <div className="flex-1 rounded-xl bg-surface p-3 ring-1 ring-border">
      <div className="mb-2 flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${swatchClass}`} />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</span>
      </div>
      <div className="space-y-1.5">
        {[
          { key: 'total_fuel_cost', label: 'Trip fuel', format: (v) => `$${v.toFixed(2)}` },
          { key: 'finish_top_up_cost', label: 'Top-up at destination', format: (v) => `$${v.toFixed(2)}` },
          { key: 'total_cost_with_top_up', label: 'Total incl. top-up', format: (v) => `$${v.toFixed(2)}` },
          ...(result.estimated_total_fuel_cost == null ? [] : [{ key: 'estimated_total_fuel_cost', label: 'Estimated cost', format: (v) => `$${v.toFixed(2)}` }]),
          ...METRICS,
        ].map(({ key, label, format }) => (
          <div key={key} className="flex items-center justify-between text-xs">
            <span className="text-muted">{label}</span>
            <span className="font-medium text-ink">
              {result[key] !== undefined && result[key] !== null ? format(result[key]) : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ComparisonPanel({ optimal, baseline, baselineLoading, baselineError }) {
  const haveBoth = Boolean(optimal) && Boolean(baseline) && !baselineLoading && !baselineError
  const optimalFeasible = optimal?.feasible !== false
  const baselineFeasible = baseline?.feasible !== false
  const bothFeasible = optimalFeasible && baselineFeasible

  const withoutTopUp = haveBoth && bothFeasible && baseline.total_fuel_cost > 0
    ? ((baseline.total_fuel_cost - optimal.total_fuel_cost) / baseline.total_fuel_cost) * 100 : null
  const withTopUp = haveBoth && bothFeasible && baseline.total_cost_with_top_up > 0
    ? ((baseline.total_cost_with_top_up - optimal.total_cost_with_top_up) / baseline.total_cost_with_top_up) * 100 : null
  const noFuelStop = haveBoth && bothFeasible && Number(optimal.total_fuel_cost) === 0 && Number(baseline.total_fuel_cost) === 0

  const onlyOptimalFeasible = haveBoth && optimalFeasible && !baselineFeasible
  const onlyBaselineFeasible = haveBoth && !optimalFeasible && baselineFeasible

  return (
    <div className="flex flex-col gap-2">
      {haveBoth && bothFeasible && (
        <div className="px-1">
          {noFuelStop ? <p className="text-xs font-medium text-ink">No fuel stop needed</p> : <>
            <p className="text-xs font-medium text-ink">Without top-up (unfair): optimal {withoutTopUp?.toFixed(1)}% cheaper</p>
            <p className="mt-1 text-xs font-medium text-ink">Incl. top-up at destination (fair): optimal {withTopUp?.toFixed(1)}% cheaper</p>
          </>}
        </div>
      )}

      {onlyOptimalFeasible && (
        <p className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2 py-1.5 text-xs font-medium text-emerald-500">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Optimal reached the destination; the baseline driver got stuck short of it.
        </p>
      )}

      {onlyBaselineFeasible && (
        <p className="flex items-center gap-1.5 rounded-lg bg-red-500/10 px-2 py-1.5 text-xs font-medium text-red-500">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Baseline reached the destination; the optimal solver didn't — worth investigating.
        </p>
      )}

      <div className="flex gap-2">
        <Column title="Optimal" swatchClass="bg-accent" result={optimal} />
        <Column title="Baseline" swatchClass="bg-baseline" result={baseline} loading={baselineLoading} error={baselineError} />
      </div>
    </div>
  )
}
