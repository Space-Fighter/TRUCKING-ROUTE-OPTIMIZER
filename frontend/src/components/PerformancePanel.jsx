import { useMemo, useState } from 'react'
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
  LineChart,
  Line,
  ReferenceLine,
} from 'recharts'
import { AlertTriangle, BarChart3, DollarSign, Hash, TrendingDown } from 'lucide-react'
import { useBenchmarkRoutes } from '../lib/useBenchmarkRoutes.js'
import { useRoundTrips } from '../lib/useRoundTrips.js'

const BANDS = [
  { id: 'short', label: 'Short (<300 mi)', min: 0, max: 300 },
  { id: 'medium', label: 'Medium (300-700 mi)', min: 300, max: 700 },
  { id: 'long', label: 'Long (700-1200 mi)', min: 700, max: 1200 },
  { id: 'very-long', label: 'Very long (1200 mi+)', min: 1200, max: Infinity },
]
const TRIP_TYPES = [
  { id: 'one_way', label: 'One-way' },
  { id: 'round_trip_x1', label: 'Round trip ×1' },
  { id: 'round_trip_x2', label: 'Round trip ×2' },
  { id: 'round_trip_x4', label: 'Round trip ×4' },
  { id: 'round_trip_x6', label: 'Round trip ×6' },
  { id: 'multi_city', label: 'Multi-city' },
]

function bandFor(distance) {
  return BANDS.find((band) => distance >= band.min && distance < band.max) ?? BANDS[BANDS.length - 1]
}

function sideCost(side) {
  if (side?.feasible === false) return null
  if (side?.total_fuel_cost == null) return null
  return Number(side.total_fuel_cost) + Number(side.return_full_cost ?? 0)
}

function pctSaved(record) {
  if (record.pct_saved != null) return Number(record.pct_saved)
  const optimal = sideCost(record.optimal)
  const baseline = sideCost(record.baseline)
  return baseline > 0 && optimal != null ? ((baseline - optimal) / baseline) * 100 : null
}

function selectedRecords(type, range, routes, trips) {
  if (type === 'one_way') {
    return (routes ?? [])
      .filter((route) => Number(route.starting_range_miles ?? 500) === Number(range))
      .map((route) => ({
        ...route,
        total_distance_miles: route.distance_miles ?? route.distance ?? 0,
        pct_saved: null,
      }))
  }
  const [kind, repeatText] = type.startsWith('round_trip_x') ? ['round_trip', type.slice('round_trip_x'.length)] : [type, null]
  return (trips ?? []).filter((trip) => trip.kind === kind
    && Number(trip.starting_range_miles ?? 500) === Number(range)
    && (repeatText == null || Number(trip.repeats) === Number(repeatText)))
}

function summaryKey(type, range) {
  return `${type}@${range}`
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

function MetricTile({ icon, label, value, note }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface p-4 ring-1 ring-border">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-light text-accent">{icon}</div>
      <div className="min-w-0"><p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p><p className="truncate text-lg font-semibold text-ink">{value}</p>{note && <p className="text-[10px] text-muted">{note}</p>}</div>
    </div>
  )
}

function FilterPills({ label, items, value, onChange, format }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</span>
      {items.map((item) => <button key={item} type="button" onClick={() => onChange(item)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${value === item ? 'bg-accent text-on-accent' : 'bg-surface text-muted ring-1 ring-border hover:text-ink'}`}>{format(item)}</button>)}
    </div>
  )
}

function FairComparison({ data, error }) {
  const summary = data?.summary ?? {}
  const fullFuelSummary = (type) => summary[summaryKey(type, 500)]
  const oneWayMean = fullFuelSummary('one_way')?.mean_pct_saved
  const barData = TRIP_TYPES.map(({ id, label }) => ({ label: id === 'one_way' ? 'One-way' : id === 'multi_city' ? 'Multi-city' : label.replace('Round trip ', ''), value: fullFuelSummary(id)?.mean_pct_saved ?? null, id }))
  const lineData = [1, 2, 4, 6].map((repeats) => ({ repeats, mean: fullFuelSummary(`round_trip_x${repeats}`)?.mean_pct_saved ?? null }))

  return (
    <section className="mb-5 rounded-2xl bg-surface p-4 ring-1 ring-border">
      <div className="mb-2 flex items-center gap-2"><BarChart3 className="h-4 w-4 text-accent" /><h2 className="text-sm font-semibold text-ink">Fair comparison</h2></div>
      <p className="mb-4 text-xs leading-relaxed text-muted">One-way trips can make savings look larger because the optimal plan may finish nearly empty while the baseline keeps fuel. Round trips carry leftover fuel forward and refill at the end.</p>
      {error && <p className="mb-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-500">{error}</p>}
      <div className="grid gap-3 xl:grid-cols-2">
        <ChartCard title="Mean % saved by trip type">
          <div className="mb-2 text-[10px] text-muted"><span className="rounded-full bg-surface-muted px-2 py-0.5 font-semibold">Overstated</span> marks the one-way comparison.</div>
          <ResponsiveContainer width="100%" height={180}><BarChart data={barData} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis dataKey="label" tick={{ fill: 'var(--color-muted)', fontSize: 9 }} stroke="var(--color-border)" /><YAxis unit="%" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 11 }} /><Bar dataKey="value" name="Mean % saved" radius={[4, 4, 0, 0]}>{barData.map((item) => <Cell key={item.id} fill="var(--color-accent)" opacity={item.id === 'one_way' ? 0.45 : 1} />)}</Bar></BarChart></ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Savings as round trips get longer">
          <ResponsiveContainer width="100%" height={205}><LineChart data={lineData} margin={{ top: 8, right: 14, bottom: 4, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis type="number" dataKey="repeats" domain={[1, 6]} ticks={[1, 2, 4, 6]} tick={{ fill: 'var(--color-muted)', fontSize: 10 }} stroke="var(--color-border)" /><YAxis unit="%" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 11 }} /><Line type="monotone" dataKey="mean" name="Round trips" stroke="var(--color-accent)" strokeWidth={2} connectNulls dot={{ r: 3 }} />{oneWayMean != null && <ReferenceLine y={oneWayMean} stroke="var(--color-muted)" strokeDasharray="5 4" label={{ value: 'One-way', fill: 'var(--color-muted)', fontSize: 10, position: 'insideTopRight' }} />}</LineChart></ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  )
}

export default function PerformancePanel() {
  const { routes, error: routesError } = useBenchmarkRoutes()
  const { data: roundTripData, error: roundTripsError } = useRoundTrips()
  const [type, setType] = useState('one_way')
  const [range, setRange] = useState(500)
  const trips = useMemo(() => roundTripData?.trips ?? [], [roundTripData])

  const availableRanges = useMemo(() => {
    const values = type === 'one_way'
      ? (routes ?? []).map((route) => route.starting_range_miles ?? 500)
      : trips.filter((trip) => type === 'multi_city' ? trip.kind === 'multi_city' : trip.kind === 'round_trip' && Number(trip.repeats) === Number(type.slice('round_trip_x'.length))).map((trip) => trip.starting_range_miles ?? 500)
    return [...new Set(values.map(Number))].sort((a, b) => b - a)
  }, [type, routes, trips])

  const selectedRange = availableRanges.includes(range) ? range : availableRanges[0] ?? range

  const records = useMemo(() => selectedRecords(type, selectedRange, routes, trips), [type, selectedRange, routes, trips])
  const selectedSummary = roundTripData?.summary?.[summaryKey(type, selectedRange)]

  const stats = useMemo(() => {
    const savedValues = records.map(pctSaved).filter((value) => value != null && Number.isFinite(value))
    const stopsDiff = records.filter((record) => record.optimal?.num_stops != null && record.baseline?.num_stops != null)
      .map((record) => Number(record.baseline.num_stops) - Number(record.optimal.num_stops))
    const totalSaved = selectedSummary?.total_saved ?? records.reduce((sum, record) => sum + ((sideCost(record.baseline) ?? 0) - (sideCost(record.optimal) ?? 0)), 0)
    const infeasibleOptimal = records.filter((record) => record.optimal?.feasible === false).length
    const infeasibleBaseline = records.filter((record) => record.baseline?.feasible === false).length

    const scatterData = records.map((record) => {
      const pct = pctSaved(record)
      const distance = record.total_distance_miles ?? record.distance_miles ?? record.distance ?? 0
      return pct == null ? null : { distance, pct }
    }).filter(Boolean)

    const byBand = BANDS.map((band) => {
      const group = records.filter((record) => bandFor(record.total_distance_miles ?? record.distance_miles ?? record.distance ?? 0).id === band.id)
      const optimalCosts = group.map((record) => sideCost(record.optimal)).filter((value) => value != null)
      const baselineCosts = group.map((record) => sideCost(record.baseline)).filter((value) => value != null)
      const optimalStops = group.filter((record) => record.optimal?.num_stops != null).map((record) => Number(record.optimal.num_stops))
      const baselineStops = group.filter((record) => record.baseline?.num_stops != null).map((record) => Number(record.baseline.num_stops))
      return {
        band: band.label,
        optimalCost: average(optimalCosts),
        baselineCost: average(baselineCosts),
        optimalStops: average(optimalStops),
        baselineStops: average(baselineStops),
        count: group.length,
      }
    }).filter((bucket) => bucket.count > 0)

    const bucketSize = 5
    const histogram = {}
    for (const pct of savedValues) {
      const bucket = Math.floor(pct / bucketSize) * bucketSize
      histogram[bucket] = (histogram[bucket] ?? 0) + 1
    }
    const histData = Object.entries(histogram).map(([bucket, count]) => ({ bucket: `${bucket}–${Number(bucket) + bucketSize}%`, count, sort: Number(bucket) })).sort((a, b) => a.sort - b.sort)

    return {
      avgPct: selectedSummary?.mean_pct_saved ?? average(savedValues),
      totalSaved,
      avgStopDiff: average(stopsDiff),
      infeasibleOptimal,
      infeasibleBaseline,
      scatterData,
      byBand,
      histData,
    }
  }, [records, selectedSummary])

  if (routesError) return <div className="mx-auto flex max-w-3xl items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />{routesError}</div>
  if (!routes) return <div className="mx-auto max-w-3xl rounded-xl bg-surface p-4 text-sm text-muted ring-1 ring-border">Loading benchmark data…</div>

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center gap-2"><BarChart3 className="h-5 w-5 text-accent" /><h1 className="text-lg font-semibold text-ink">Performance</h1></div>
      <FairComparison data={roundTripData} error={roundTripsError} />

      <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-surface p-3 ring-1 ring-border">
        <FilterPills label="Trip type" items={TRIP_TYPES.filter((item) => item.id !== 'multi_city' || trips.some((trip) => trip.kind === 'multi_city')).map((item) => item.id)} value={type} onChange={setType} format={(id) => TRIP_TYPES.find((item) => item.id === id)?.label ?? id} />
        {!!availableRanges.length && <FilterPills label="Start fuel" items={availableRanges} value={selectedRange} onChange={setRange} format={(value) => value === 500 ? 'Full' : String(value)} />}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricTile icon={<TrendingDown className="h-5 w-5" />} label="Avg. % cheaper" value={stats.avgPct == null ? '—' : `${Number(stats.avgPct).toFixed(1)}%`} />
        <MetricTile icon={<DollarSign className="h-5 w-5" />} label="Total $ saved" value={`$${Number(stats.totalSaved).toFixed(2)}`} />
        <MetricTile icon={<Hash className="h-5 w-5" />} label="Avg. stop-count diff" value={stats.avgStopDiff == null ? '—' : Number(stats.avgStopDiff).toFixed(1)} note="baseline − optimal" />
        <MetricTile icon={<AlertTriangle className="h-5 w-5" />} label="Infeasible (optimal / baseline)" value={`${stats.infeasibleOptimal} / ${stats.infeasibleBaseline}`} />
      </div>

      <ChartCard title="Savings vs. trip distance"><ResponsiveContainer width="100%" height={260}><ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis type="number" dataKey="distance" name="Distance" unit=" mi" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><YAxis type="number" dataKey="pct" name="% savings" unit="%" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} /><Scatter data={stats.scatterData} fill="var(--color-accent)" /></ScatterChart></ResponsiveContainer></ChartCard>

      <ChartCard title="Average fuel cost by distance band"><ResponsiveContainer width="100%" height={260}><BarChart data={stats.byBand} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis dataKey="band" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 12 }} /><Bar dataKey="optimalCost" name="Optimal" fill="var(--color-accent)" radius={[4, 4, 0, 0]} /><Bar dataKey="baselineCost" name="Baseline" fill="var(--color-baseline)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></ChartCard>

      <ChartCard title="Average fuel stops by distance band"><ResponsiveContainer width="100%" height={260}><BarChart data={stats.byBand} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis dataKey="band" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 12 }} /><Bar dataKey="optimalStops" name="Optimal" fill="var(--color-accent)" radius={[4, 4, 0, 0]} /><Bar dataKey="baselineStops" name="Baseline" fill="var(--color-baseline)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></ChartCard>

      <ChartCard title="Distribution of % savings across selected trips"><ResponsiveContainer width="100%" height={260}><BarChart data={stats.histData} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}><CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" /><XAxis dataKey="bucket" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} stroke="var(--color-border)" /><YAxis tick={{ fill: 'var(--color-muted)', fontSize: 11 }} stroke="var(--color-border)" allowDecimals={false} /><Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', fontSize: 12 }} /><Bar dataKey="count" name="Trips" radius={[4, 4, 0, 0]}>{stats.histData.map((bucket) => <Cell key={bucket.bucket} fill="var(--color-accent)" />)}</Bar></BarChart></ResponsiveContainer></ChartCard>
    </div>
  )
}

function ChartCard({ title, children }) {
  return <div className="mb-5 rounded-2xl bg-surface p-4 ring-1 ring-border"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>{children}</div>
}
