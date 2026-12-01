import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, ChevronRight, FlaskConical, Loader2 } from 'lucide-react'
import { useBenchmarkRoutes } from '../lib/useBenchmarkRoutes.js'
import { useRoundTrips } from '../lib/useRoundTrips.js'

const BANDS = [
  { id: 'short', label: 'Short (<300 mi)', min: 0, max: 300 },
  { id: 'medium', label: 'Medium (300-700 mi)', min: 300, max: 700 },
  { id: 'long', label: 'Long (700-1200 mi)', min: 700, max: 1200 },
  { id: 'very-long', label: 'Very long (1200 mi+)', min: 1200, max: Infinity },
]
const TRIP_TYPES = [
  { id: 'routes', label: 'Single destination' },
  { id: 'multi_city', label: 'Multi-city' },
]

function isFullTank(record) {
  return Number(record.starting_range_miles ?? 500) === 500
}

function bandFor(distance) {
  return BANDS.find((band) => distance >= band.min && distance < band.max) ?? BANDS[BANDS.length - 1]
}

function distanceOf(route) {
  return route.distance_miles ?? route.distance ?? 0
}

function costOf(side) {
  if (!side || side.feasible === false) return null
  return side.total_fuel_cost ?? 0
}

const ROUND_TRIP_REPEATS = [1, 2, 4, 6]

function infeasibleLabel(optimal, baseline) {
  const optimalFailed = optimal?.feasible === false
  const baselineFailed = baseline?.feasible === false
  if (optimalFailed && baselineFailed) return 'both infeasible'
  if (optimalFailed) return 'optimal infeasible'
  if (baselineFailed) return 'baseline infeasible'
  return null
}

function modeResult(optimal, baseline, storedPct = null) {
  const infeasible = infeasibleLabel(optimal, baseline)
  if (infeasible) return { kind: 'infeasible', text: infeasible }
  if (storedPct != null) return { kind: 'pct', value: Number(storedPct) }
  const baselineCost = Number(baseline?.total_fuel_cost ?? 0)
  const optimalCost = Number(optimal?.total_fuel_cost ?? 0)
  if (baselineCost > 0) return { kind: 'pct', value: ((baselineCost - optimalCost) / baselineCost) * 100 }
  return { kind: 'no-stop' }
}

function ModeChip({ label, result }) {
  if (result.kind === 'infeasible') {
    return <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-1 text-[10.5px] font-semibold text-amber-500"><AlertTriangle className="h-3 w-3" />{label}: {result.text}</span>
  }
  if (result.kind === 'no-stop') {
    return <span title="Fits in one tank, so neither plan buys fuel" className="rounded-full bg-surface-muted px-2 py-1 text-[10.5px] font-semibold text-muted">{label}: no fuel stop needed</span>
  }
  return <span title={`${label}: optimal is ${result.value.toFixed(1)}% cheaper than the baseline`} className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10.5px] font-semibold text-emerald-500">{label} {result.value.toFixed(1)}%</span>
}

function ModeChips({ modes }) {
  return (
    <div className="flex max-w-[62%] flex-wrap items-center justify-end gap-1">
      {modes.some(({ result }) => result.kind === 'pct') && <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Saved</span>}
      {modes.map(({ label, result }) => <ModeChip key={label} label={label} result={result} />)}
    </div>
  )
}

function cityName(value) {
  return String(value ?? '').trim().toLocaleLowerCase()
}

function matchesRoutePair(route, trip) {
  const [from, to] = trip.cities ?? []
  return (cityName(route.start) === cityName(from) && cityName(route.finish) === cityName(to))
    || (cityName(route.start) === cityName(to) && cityName(route.finish) === cityName(from))
}

function FilterPills({ label, items, value, onChange, format = (item) => String(item) }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</span>
      {items.map((item) => <button key={item} type="button" onClick={() => onChange(item)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${value === item ? 'bg-accent text-on-accent' : 'bg-surface text-muted ring-1 ring-border hover:text-ink'}`}>{format(item)}</button>)}
    </div>
  )
}

function OneWayRow({ route, roundTrips, index, onClick }) {
  const optimal = costOf(route.optimal)
  const baseline = costOf(route.baseline)
  const modes =[{ label: 'One-way', result: modeResult(route.optimal, route.baseline) }]
  for (const repeats of ROUND_TRIP_REPEATS) {
    const trip = roundTrips.find((candidate) => Number(candidate.repeats) === repeats)
    if (trip) modes.push({ label: `×${repeats}`, result: modeResult(trip.optimal, trip.baseline, trip.pct_saved) })
  }

  return (
    <motion.button key={`${route.start}-${route.finish}-${route.starting_range_miles}-${index}`} type="button" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.015, duration: 0.2 }} onClick={onClick} className="flex items-center gap-3 rounded-xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/40">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{route.start} → {route.finish}</p>
        <p className="mt-0.5 text-xs text-muted">{distanceOf(route).toLocaleString()} mi · optimal {optimal == null ? 'infeasible' : `$${optimal.toFixed(2)}`} · baseline {baseline == null ? 'infeasible' : `$${baseline.toFixed(2)}`}</p>
      </div>
      <ModeChips modes={modes} />
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </motion.button>
  )
}

function ChainedRow({ trip, label, onClick, index }) {
  const optimalCost = costOf(trip.optimal)
  const baselineCost = costOf(trip.baseline)

  return (
    <motion.button type="button" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.015, duration: 0.2 }} onClick={onClick} className="flex items-center gap-3 rounded-xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/40">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{label}</p>
        <p className="mt-0.5 text-xs text-muted">{Number(trip.total_distance_miles ?? 0).toLocaleString()} mi · optimal {optimalCost == null ? 'infeasible' : `$${optimalCost.toFixed(2)}`} · baseline {baselineCost == null ? 'infeasible' : `$${baselineCost.toFixed(2)}`}</p>
      </div>
      <ModeChips modes={[{ label: 'Multi-city', result: modeResult(trip.optimal, trip.baseline, trip.pct_saved) }]} />
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </motion.button>
  )
}

export default function TestsPanel({ onView, onViewTrip }) {
  const { routes, error: oneWayError } = useBenchmarkRoutes()
  const { data: tripData, error: tripError } = useRoundTrips()
  const [tripType, setTripType] = useState('routes')

  const trips = useMemo(() => (tripData?.trips ?? []).filter(isFullTank), [tripData])
  const oneWayRoutes = useMemo(() => (routes ?? []).filter(isFullTank), [routes])
  const groupedBands = useMemo(() => BANDS.map((band) => ({
    band,
    routes: oneWayRoutes.filter((route) => bandFor(distanceOf(route)).id === band.id),
  })).filter((group) => group.routes.length), [oneWayRoutes])

  const multiCityChains = useMemo(() => {
    const groups = new Map()
    trips.filter((trip) => trip.kind === 'multi_city').forEach((trip) => {
      const key = (trip.cities ?? []).join('::')
      if (!groups.has(key)) groups.set(key, { key, label: (trip.cities ?? []).join(' → '), variants: [] })
      groups.get(key).variants.push(trip)
    })
    return [...groups.values()].map((group) => ({ ...group, trip: group.variants[0] }))
  }, [trips])

  const error = tripType === 'routes' ? oneWayError : tripError
  const loading = tripType === 'routes'
    ? ((!routes && !oneWayError) || (!tripData && !tripError))
    : !tripData && !tripError

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-5 flex items-center gap-2"><FlaskConical className="h-5 w-5 text-accent" /><h1 className="text-lg font-semibold text-ink">Benchmark trips</h1></div>
      <p className="mb-5 text-sm text-muted">Browse saved single-destination and multi-city trips. Open a single-destination trip to see it one-way or as stored round trips.</p>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl bg-surface p-3 ring-1 ring-border">
        <FilterPills label="Trip type" items={TRIP_TYPES.map((item) => item.id)} value={tripType} onChange={setTripType} format={(id) => TRIP_TYPES.find((item) => item.id === id)?.label ?? id} />
      </div>

      {error && <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />{error}</div>}
      {loading && <div className="flex items-center gap-2 rounded-xl bg-surface p-4 text-sm text-muted ring-1 ring-border"><Loader2 className="h-4 w-4 animate-spin" />Loading benchmark trips…</div>}

      {!loading && !error && tripType === 'routes' && <div className="flex flex-col gap-6">{groupedBands.map(({ band, routes: bandRoutes }) => <div key={band.id}><p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted">{band.label}</p><div className="flex flex-col gap-2">{bandRoutes.map((route, index) => {
        const roundTrips = trips.filter((trip) => trip.kind === 'round_trip' && matchesRoutePair(route, trip))
        return <OneWayRow key={`${route.start}-${route.finish}-${index}`} route={route} roundTrips={roundTrips} index={index} onClick={() => onView(route, { roundTripVariants: roundTrips, routes: tripData?.routes ?? {} })} />
      })}</div></div>)}{oneWayRoutes.length === 0 && <EmptyState />}</div>}

      {!loading && !error && tripType === 'multi_city' && <div className="flex flex-col gap-2">{multiCityChains.map(({ key, label, trip, variants }, index) => <ChainedRow key={key} trip={trip} label={label} index={index} onClick={() => onViewTrip({ trip, variants, routes: tripData.routes })} />)}{multiCityChains.length === 0 && <EmptyState />}</div>}
    </div>
  )
}

function EmptyState() {
  return <div className="rounded-xl bg-surface p-4 text-center text-sm text-muted ring-1 ring-border">No benchmark trips for this selection.</div>
}
