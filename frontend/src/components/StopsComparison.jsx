import { motion, AnimatePresence } from 'framer-motion'
import { AlertTriangle, Loader2 } from 'lucide-react'

function StopCard({ stop, index, variant = 'optimal' }) {
  const p = stop.properties
  const badgeClass =
    variant === 'baseline'
      ? 'bg-baseline-light text-baseline ring-1 ring-baseline/20'
      : 'bg-accent-light text-accent ring-1 ring-accent/20'

  return (
    <motion.div
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.04, duration: 0.25 }}
      className="flex items-start gap-2.5 rounded-xl bg-surface p-2.5 shadow-sm ring-1 ring-border"
    >
      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${badgeClass}`}>
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-ink">{p.name}</p>
        <p className="truncate text-[11px] text-muted">{p.city}, {p.state}</p>
        <p className="mt-0.5 text-[11px] text-muted">
          mile {Number(p.distance_into_trip_miles ?? 0).toFixed(0)} · {Number(p.gallons_purchased ?? 0).toFixed(1)} gal
        </p>
        <div className="mt-1 flex items-center justify-between text-[11px]">
          <span className="text-muted">${p.price_per_gallon.toFixed(2)}/gal</span>
          <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-500">
            ${p.cost.toFixed(2)}
          </span>
        </div>
      </div>
    </motion.div>
  )
}

function StopsColumn({ title, variant, result, loading, error }) {
  const dotClass = variant === 'baseline' ? 'bg-baseline' : 'bg-accent'
  const stops = result?.fuel_stops?.features ?? []

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1.5 px-0.5">
        <span className={`h-2 w-2 rounded-full ${dotClass}`} />
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 rounded-xl bg-surface p-3 text-[11px] text-muted ring-1 ring-border">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Computing…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-[11px] text-red-500">{error}</div>
      ) : !result ? (
        <div className="rounded-xl bg-surface p-3 text-center text-[11px] text-muted ring-1 ring-border">—</div>
      ) : result.feasible === false ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <p className="text-[11px] leading-relaxed text-amber-500">
            {result.infeasible_reason || 'Not feasible'}
          </p>
        </div>
      ) : stops.length === 0 ? (
        <div className="rounded-xl bg-surface p-3 text-center text-[11px] text-muted ring-1 ring-border">
          No stops needed
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div key="stops" className="flex flex-col gap-2">
            {stops.map((stop, i) => (
              <StopCard key={i} stop={stop} index={i} variant={variant} />
            ))}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  )
}

export default function StopsComparison({ optimal, baseline, baselineLoading, baselineError }) {
  return (
    <div className="flex gap-3">
      <StopsColumn title="Optimal" variant="optimal" result={optimal} />
      <StopsColumn
        title="Baseline"
        variant="baseline"
        result={baseline}
        loading={baselineLoading}
        error={baselineError}
      />
    </div>
  )
}
