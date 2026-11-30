import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, ChevronRight } from 'lucide-react'
import { useBenchmarkRoutes } from '../lib/useBenchmarkRoutes.js'

const BANDS = [
  { id: 'short', label: 'Short (<300 mi)', min: 0, max: 300 },
  { id: 'medium', label: 'Medium (300-700 mi)', min: 300, max: 700 },
  { id: 'long', label: 'Long (700-1200 mi)', min: 700, max: 1200 },
  { id: 'very-long', label: 'Very long (1200 mi+)', min: 1200, max: Infinity },
]

function bandFor(distance) {
  return BANDS.find((b) => distance >= b.min && distance < b.max) ?? BANDS[BANDS.length - 1]
}

function distanceOf(route) {
  return route.distance_miles ?? route.distance ?? 0
}

function costOf(side) {
  return side?.total_fuel_cost ?? null
}

function pctSaved(route) {
  const o = costOf(route.optimal)
  const b = costOf(route.baseline)
  if (o == null || b == null || b <= 0) return null
  return ((b - o) / b) * 100
}

// Both sides infeasible isn't the same story as only one side failing: an
// infeasible baseline next to a feasible optimal is the result proving its
// point, not a problem, while the reverse (baseline reached it, optimal
// didn't) would mean the solver has a bug. Each gets its own distinct tag.
function feasibilityTag(route) {
  const optimalFeasible = route.optimal?.feasible !== false
  const baselineFeasible = route.baseline?.feasible !== false
  if (optimalFeasible && baselineFeasible) return null
  if (optimalFeasible && !baselineFeasible) {
    return { tone: 'good', label: 'optimal reached, baseline stuck' }
  }
  if (!optimalFeasible && baselineFeasible) {
    return { tone: 'bad', label: 'optimal failed, baseline reached' }
  }
  return { tone: 'neutral', label: 'both infeasible' }
}

export default function TestsPanel({ onView }) {
  const { routes, error } = useBenchmarkRoutes()

  const grouped = useMemo(() => {
    if (!routes) return []
    return BANDS.map((band) => ({
      band,
      routes: routes.filter((r) => bandFor(distanceOf(r)).id === band.id),
    })).filter((g) => g.routes.length > 0)
  }, [routes])

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-center gap-2">
        <FlaskConical className="h-5 w-5 text-accent" />
        <h1 className="text-lg font-semibold text-ink">Benchmark test routes</h1>
      </div>
      <p className="mb-6 text-sm text-muted">
        Precomputed optimal-vs-baseline comparisons across a sample of US routes. Click a route to see its stored
        result, then rerun it live from there if you want.
      </p>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          {error}
        </div>
      )}

      {!error && !routes && (
        <div className="flex items-center gap-2 rounded-xl bg-surface p-4 text-sm text-muted ring-1 ring-border">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading benchmark routes…
        </div>
      )}

      {routes && routes.length === 0 && !error && (
        <div className="rounded-xl bg-surface p-4 text-sm text-muted ring-1 ring-border">
          No benchmark routes available yet.
        </div>
      )}

      <div className="flex flex-col gap-6">
        {grouped.map(({ band, routes: bandRoutes }) => (
          <div key={band.id}>
            <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted">{band.label}</p>
            <div className="flex flex-col gap-2">
              {bandRoutes.map((route, i) => {
                const tag = feasibilityTag(route)
                const saved = pctSaved(route)
                return (
                  <motion.button
                    key={`${route.start}-${route.finish}-${i}`}
                    type="button"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.02, duration: 0.2 }}
                    onClick={() => onView(route)}
                    className="flex items-center gap-3 rounded-xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {route.start} → {route.finish}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {distanceOf(route).toLocaleString()} mi
                        {' · '}
                        optimal ${costOf(route.optimal)?.toFixed(2) ?? '—'}
                        {' · '}
                        baseline ${costOf(route.baseline)?.toFixed(2) ?? '—'}
                      </p>
                    </div>

                    {tag ? (
                      <span
                        className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${
                          tag.tone === 'good'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : tag.tone === 'bad'
                              ? 'bg-red-500/10 text-red-500'
                              : 'bg-amber-500/10 text-amber-500'
                        }`}
                      >
                        {tag.tone === 'good' ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {tag.label}
                      </span>
                    ) : saved !== null ? (
                      <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-500">
                        {saved.toFixed(1)}% saved
                      </span>
                    ) : null}

                    <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                  </motion.button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
