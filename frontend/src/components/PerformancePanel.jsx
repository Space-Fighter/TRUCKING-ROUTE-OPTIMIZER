import { Fragment, useMemo, useState } from 'react'
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Legend,
  Cell,
} from 'recharts'
import { AlertTriangle, BarChart3, Loader2, TrendingDown, Hash, DollarSign, ChevronDown } from 'lucide-react'
import { useBenchmarkRoutes } from '../lib/useBenchmarkRoutes.js'
import { useRoundTrips } from '../lib/useRoundTrips.js'

const BANDS = [
  { id: 'short', label: 'Short\n<300mi', min: 0, max: 300 },
  { id: 'medium', label: 'Medium\n300-700mi', min: 300, max: 700 },
  { id: 'long', label: 'Long\n700-1200mi', min: 700, max: 1200 },
  { id: 'very-long', label: 'Very long\n1200mi+', min: 1200, max: Infinity },
]

function bandFor(distance) {
  return BANDS.find((b) => distance >= b.min && distance < b.max) ?? BANDS[BANDS.length - 1]
}

function distanceOf(route) {
  return route.distance_miles ?? route.distance ?? 0
}

function StatTile({ icon, label, value }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface p-4 ring-1 ring-border">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-light text-accent">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
        <p className="truncate text-lg font-semibold text-ink">{value}</p>
      </div>
    </div>
  )
}

const TRIP_FILTERS = [
  { id: 'round_trip_1x', label: 'Round trip ×1' },
  { id: 'round_trip_3x', label: 'Round trip ×3' },
  { id: 'multi_city', label: 'Multi-city' },
]

function legacyTrips(data) {
  if (!Array.isArray(data)) return data?.trips ?? []
  return data.map((trip, index) => ({
    ...trip,
    id: trip.id ?? `${trip.type}-${index}`,
    kind: trip.type === 'multi_city' ? 'multi_city' : `round_trip_${trip.round_trips}x`,
    total_distance_miles: trip.legs?.reduce((sum, leg) => sum + (leg.distance_miles ?? 0), 0) ?? 0,
    pct_saved: trip.percent_saved ?? null,
    optimal: {
      feasible: trip.feasible && trip.legs?.every((leg) => leg.results?.optimal?.feasible !== false),
      infeasible_reason: trip.reason,
      total_fuel_cost: trip.optimal_total_cost,
      return_full_cost: trip.total_costs?.optimal_return_full_cost,
      num_stops: trip.legs?.reduce((sum, leg) => sum + (leg.results?.optimal?.stops?.length ?? 0), 0) ?? 0,
      legs: trip.legs?.map((leg) => ({ from: leg.start, to: leg.finish, distance_miles: leg.distance_miles, start_range_miles: leg.results?.optimal?.fuel_at_start, end_range_miles: leg.results?.optimal?.fuel_at_end, fuel_cost: leg.results?.optimal?.cost, num_stops: leg.results?.optimal?.stops?.length ?? 0 })) ?? [],
    },
    baseline: {
      feasible: trip.feasible && trip.legs?.every((leg) => leg.results?.baseline?.feasible !== false),
      infeasible_reason: trip.reason,
      total_fuel_cost: trip.baseline_total_cost,
      return_full_cost: trip.total_costs?.baseline_return_full_cost,
      num_stops: trip.legs?.reduce((sum, leg) => sum + (leg.results?.baseline?.stops?.length ?? 0), 0) ?? 0,
      legs: trip.legs?.map((leg) => ({ from: leg.start, to: leg.finish, distance_miles: leg.distance_miles, start_range_miles: leg.results?.baseline?.fuel_at_start, end_range_miles: leg.results?.baseline?.fuel_at_end, fuel_cost: leg.results?.baseline?.cost, num_stops: leg.results?.baseline?.stops?.length ?? 0 })) ?? [],
    },
  }))
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function summaryFor(data, trips, routes) {
  if (!Array.isArray(data) && data?.summary) return data.summary
  const summary = {}
  for (const { id } of [{ id: 'one_way' }, ...TRIP_FILTERS.map(({ id }) => ({ id }))]) {
    const rows = id === 'one_way' ? routes ?? [] : trips.filter((trip) => trip.kind === id)
    const values = rows.map((row) => id === 'one_way' ? ((row.baseline?.total_fuel_cost - row.optimal?.total_fuel_cost) / row.baseline?.total_fuel_cost) * 100 : row.pct_saved).filter(Number.isFinite)
    summary[id] = {
      n: values.length,
      mean_pct_saved: mean(values),
      median_pct_saved: median(values),
      total_saved: rows.reduce((sum, row) => sum + ((row.baseline?.total_fuel_cost - row.optimal?.total_fuel_cost) || 0), 0),
    }
  }
  return summary
}

function money(value) { return value == null ? '—' : `$${Number(value).toFixed(2)}` }

function LegSide({ title, side, tone }) {
  return (
    <div className="min-w-0 flex-1">
      <p className={`mb-2 text-xs font-semibold ${tone}`}>{title}</p>
      {side?.feasible === false ? <p title={side.infeasible_reason || 'This route is infeasible'} className="text-xs text-amber-500">Infeasible: {side.infeasible_reason || 'No feasible route'}</p> : (
        <>
          <div className="grid grid-cols-[1.5fr_0.8fr_1fr_0.8fr_0.6fr] gap-2 text-[10px] font-medium text-muted"><span>Leg</span><span>Distance</span><span>Fuel start → end</span><span>Cost</span><span>Stops</span></div>
          {(side?.legs ?? []).map((leg, i) => <div key={`${leg.from}-${i}`} className="grid grid-cols-[1.5fr_0.8fr_1fr_0.8fr_0.6fr] gap-2 border-t border-border py-1.5 text-[11px] text-ink"><span className="truncate">{leg.from} → {leg.to}</span><span>{Number(leg.distance_miles ?? 0).toFixed(0)} mi</span><span>{Number(leg.start_range_miles ?? 0).toFixed(0)} → {Number(leg.end_range_miles ?? 0).toFixed(0)} mi</span><span>{money(leg.fuel_cost)}</span><span>{leg.num_stops ?? 0}</span></div>)}
          <div className="flex justify-between border-t border-border pt-1.5 text-[11px] font-medium text-ink"><span>Refill to full</span><span>{money(side?.return_full_cost)}</span></div>
        </>
      )}
    </div>
  )
}

function RoundTripSection({ data, error, routes }) {
  const [filter, setFilter] = useState('round_trip_1x')
  const [expanded, setExpanded] = useState(null)
  const trips = useMemo(() => legacyTrips(data), [data])
  const summary = useMemo(() => summaryFor(data, trips, routes), [data, trips, routes])
  const visibleTrips = trips.filter((trip) => trip.kind === filter)
  const chartData = [{ id: 'one_way', label: 'One-way' }, ...TRIP_FILTERS.map(({ id, label }) => ({ id, label }))].map(({ id, label }) => ({ label, value: summary[id]?.mean_pct_saved ?? 0 }))

  return <section className="mb-8">
    <h2 className="mb-2 text-base font-semibold text-ink">Fair comparison: round trips</h2>
    <p className="mb-4 max-w-4xl text-sm leading-relaxed text-muted">One-way trips let the optimal plan finish nearly empty while the baseline finishes with fuel left over. Round trips carry leftover fuel into the next leg and refill the truck at the end, so both sides finish in the same state.</p>
    {error ? <p className="mb-4 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-500">{error}</p> : data && <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{chartData.map(({ id, label }) => { const stat = summary[id] ?? {}; return <div key={id} className={`rounded-xl bg-surface p-3 ring-1 ring-border ${id === 'one_way' ? 'opacity-70' : ''}`}><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-muted">{label}</p>{id === 'one_way' && <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted">Overstated</span>}</div><p className="mt-1 text-2xl font-semibold text-ink">{stat.mean_pct_saved == null ? '—' : `${Number(stat.mean_pct_saved).toFixed(1)}%`}</p><p className="text-[11px] text-muted">mean cheaper · median {stat.median_pct_saved == null ? '—' : `${Number(stat.median_pct_saved).toFixed(1)}%`} · n={stat.n ?? 0}</p></div> })}</div>
      <div className="mb-4 rounded-2xl bg-surface p-4 ring-1 ring-border"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Mean percent saved</p><ResponsiveContainer width="100%" height={210}><BarChart data={chartData} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis dataKey="label" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><YAxis unit="%" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} /><Bar dataKey="value" name="Mean % saved" fill="var(--color-accent)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
      <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-border"><div className="flex flex-wrap gap-1 border-b border-border p-3">{TRIP_FILTERS.map(({ id, label }) => <button key={id} type="button" onClick={() => { setFilter(id); setExpanded(null) }} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${filter === id ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink'}`}>{label}</button>)}</div><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-muted"><tr>{['Route', 'Distance', 'Optimal cost', 'Baseline cost', '% saved', 'Stops (O vs B)'].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{visibleTrips.map((trip) => { const failed = trip.optimal?.feasible === false || trip.baseline?.feasible === false; const open = expanded === trip.id; return <Fragment key={trip.id}><tr><td colSpan={6} className="p-0"><button type="button" onClick={() => setExpanded(open ? null : trip.id)} className="grid w-full grid-cols-[2fr_0.7fr_0.8fr_0.8fr_0.6fr_0.7fr] items-center border-t border-border px-3 py-2 text-left text-ink hover:bg-surface-muted/60"><span className="flex items-center gap-1 truncate"><ChevronDown className={`h-3.5 w-3.5 shrink-0 transition ${open ? '' : '-rotate-90'}`} />{(trip.cities ?? []).join(' → ')}</span><span>{Number(trip.total_distance_miles ?? 0).toLocaleString()} mi</span><span title={trip.optimal?.infeasible_reason || undefined}>{trip.optimal?.feasible === false ? 'Infeasible' : money(trip.optimal?.total_fuel_cost)}</span><span title={trip.baseline?.infeasible_reason || undefined}>{trip.baseline?.feasible === false ? 'Infeasible' : money(trip.baseline?.total_fuel_cost)}</span><span>{failed ? '—' : trip.pct_saved == null ? '—' : `${Number(trip.pct_saved).toFixed(1)}%`}</span><span>{trip.optimal?.feasible === false ? '—' : trip.optimal?.num_stops ?? 0} vs {trip.baseline?.feasible === false ? '—' : trip.baseline?.num_stops ?? 0}</span></button></td></tr>{open && <tr><td colSpan={6} className="bg-surface-muted/40 px-4 py-3"><div className="flex flex-col gap-4 md:flex-row"><LegSide title="Optimal" side={trip.optimal} tone="text-accent" /><LegSide title="Baseline" side={trip.baseline} tone="text-baseline" /></div></td></tr>}</Fragment> })}{visibleTrips.length === 0 && <tr><td colSpan={6} className="border-t border-border px-3 py-5 text-center text-muted">No trips in this group.</td></tr>}</tbody></table></div></div>
    </>}</section>
}

export default function PerformancePanel() {
  const { routes, error } = useBenchmarkRoutes()
  const { data: roundTripData, error: roundTripError } = useRoundTrips()

  const feasible = useMemo(
    () => (routes ?? []).filter((r) => r.optimal?.feasible !== false && r.baseline?.feasible !== false),
    [routes]
  )

  const stats = useMemo(() => {
    if (feasible.length === 0) return null

    const pctSavings = []
    let totalSaved = 0
    let stopDiffSum = 0

    for (const r of feasible) {
      const optCost = r.optimal.total_fuel_cost
      const baseCost = r.baseline.total_fuel_cost
      if (baseCost > 0) pctSavings.push(((baseCost - optCost) / baseCost) * 100)
      totalSaved += baseCost - optCost
      stopDiffSum += (r.baseline.num_stops ?? 0) - (r.optimal.num_stops ?? 0)
    }

    const avgPct = pctSavings.reduce((a, b) => a + b, 0) / pctSavings.length
    const avgStopDiff = stopDiffSum / feasible.length

    const scatterData = feasible
      .map((r) => {
        const baseCost = r.baseline.total_fuel_cost
        if (!(baseCost > 0)) return null
        return {
          distance: distanceOf(r),
          pct: ((baseCost - r.optimal.total_fuel_cost) / baseCost) * 100,
        }
      })
      .filter(Boolean)

    const byBand = BANDS.map((band) => {
      const inBand = feasible.filter((r) => bandFor(distanceOf(r)).id === band.id)
      const n = inBand.length || 1
      return {
        band: band.label,
        optimalCost: inBand.reduce((a, r) => a + r.optimal.total_fuel_cost, 0) / n,
        baselineCost: inBand.reduce((a, r) => a + r.baseline.total_fuel_cost, 0) / n,
        optimalStops: inBand.reduce((a, r) => a + (r.optimal.num_stops ?? 0), 0) / n,
        baselineStops: inBand.reduce((a, r) => a + (r.baseline.num_stops ?? 0), 0) / n,
        count: inBand.length,
      }
    }).filter((b) => b.count > 0)

    const bucketSize = 5
    const histBuckets = {}
    for (const pct of pctSavings) {
      const bucket = Math.floor(pct / bucketSize) * bucketSize
      histBuckets[bucket] = (histBuckets[bucket] ?? 0) + 1
    }
    const histData = Object.entries(histBuckets)
      .map(([bucket, count]) => ({ bucket: `${bucket}-${Number(bucket) + bucketSize}%`, count, sort: Number(bucket) }))
      .sort((a, b) => a.sort - b.sort)

    return { avgPct, totalSaved, avgStopDiff, scatterData, byBand, histData }
  }, [feasible])

  if (error) {
    return (
      <div className="mx-auto flex max-w-3xl items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        {error}
      </div>
    )
  }

  if (!routes || !stats) {
    return (
      <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-xl bg-surface p-4 text-sm text-muted ring-1 ring-border">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading benchmark data…
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl">
      <RoundTripSection data={roundTripData} error={roundTripError} routes={routes} />

      <div className="mb-6 flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-accent" />
        <h1 className="text-lg font-semibold text-ink">One-way trips (baseline keeps leftover fuel)</h1>
      </div>

      <div className="mb-6 grid grid-cols-3 gap-3">
        <StatTile
          icon={<TrendingDown className="h-5 w-5" />}
          label="Avg. % cheaper"
          value={`${stats.avgPct.toFixed(1)}%`}
        />
        <StatTile
          icon={<DollarSign className="h-5 w-5" />}
          label="Total $ saved"
          value={`$${stats.totalSaved.toFixed(2)}`}
        />
        <StatTile
          icon={<Hash className="h-5 w-5" />}
          label="Avg. stop-count diff"
          value={stats.avgStopDiff.toFixed(1)}
        />
      </div>

      <ChartCard title="Savings vs. trip distance">
        <ResponsiveContainer width="100%" height={260}>
          <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis
              type="number"
              dataKey="distance"
              name="Distance"
              unit=" mi"
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              stroke="var(--color-border)"
            />
            <YAxis
              type="number"
              dataKey="pct"
              name="% savings"
              unit="%"
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              stroke="var(--color-border)"
            />
            <Tooltip
              contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }}
            />
            <Scatter data={stats.scatterData} fill="var(--color-accent)" />
          </ScatterChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Average fuel cost by distance band">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={stats.byBand} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="band" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" />
            <YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" />
            <Tooltip
              contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="optimalCost" name="Optimal" fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="baselineCost" name="Baseline" fill="var(--color-baseline)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Average fuel stops by distance band">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={stats.byBand} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="band" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" />
            <YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" />
            <Tooltip
              contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="optimalStops" name="Optimal" fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="baselineStops" name="Baseline" fill="var(--color-baseline)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Distribution of % savings across all routes">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={stats.histData} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="bucket" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} stroke="var(--color-border)" />
            <YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }}
            />
            <Bar dataKey="count" name="Routes" radius={[4, 4, 0, 0]}>
              {stats.histData.map((_, i) => (
                <Cell key={i} fill="var(--color-accent)" />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  )
}

function ChartCard({ title, children }) {
  return (
    <div className="mb-6 rounded-2xl bg-surface p-4 ring-1 ring-border">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
      {children}
    </div>
  )
}
