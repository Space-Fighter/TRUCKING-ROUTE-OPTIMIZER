import { useMemo, useState } from 'react'
import { ArrowLeft, MapPinned, Play, Route } from 'lucide-react'
import MapView from './MapView.jsx'

function buildMapResult(side, routes, cities, totalDistance) {
  if (!side) return null
  const coordinates = []
  const features = []
  for (const leg of side?.legs ?? []) {
    const legCoordinates = routes?.[leg.route_id] ?? []
    if (coordinates.length && legCoordinates.length && coordinates.at(-1)?.[0] === legCoordinates[0][0] && coordinates.at(-1)?.[1] === legCoordinates[0][1]) {
      coordinates.push(...legCoordinates.slice(1))
    } else {
      coordinates.push(...legCoordinates)
    }
    features.push(...(leg.fuel_stops?.features ?? []))
  }

  return {
    ...side,
    feasible: true,
    distance_miles: totalDistance ?? side?.legs?.reduce((sum, leg) => sum + (leg.distance_miles ?? 0), 0) ?? 0,
    route: coordinates.length ? { type: 'LineString', coordinates } : null,
    fuel_stops: { type: 'FeatureCollection', features },
    start: cities?.[0],
    finish: cities?.at(-1),
  }
}

function money(value) {
  return value == null ? '—' : `$${Number(value).toFixed(2)}`
}

function miles(value) {
  return value == null ? '—' : `${Number(value).toFixed(1)} mi`
}

function SideTotals({ label, side, tone }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl bg-surface p-3 ring-1 ring-border">
      <p className={`mb-2 text-[11px] font-semibold uppercase tracking-wide ${tone}`}>{label}</p>
      {side?.feasible === false && <p className="mb-1.5 text-[11px] text-amber-500">Infeasible: {side.infeasible_reason || 'No feasible route.'}</p>}
      <div className="space-y-1 text-xs">
        <Metric label="Fuel cost" value={money(side?.total_fuel_cost)} />
        <Metric label="Refill to full" value={money(side?.return_full_cost)} />
        <Metric label="Stops" value={side?.num_stops ?? '—'} />
        <Metric label="Avg. price / gal" value={side?.avg_price_per_gallon == null ? '—' : `$${Number(side.avg_price_per_gallon).toFixed(2)}`} />
        <Metric label="Detour" value={miles(side?.total_detour_miles)} />
        <Metric label="Server time" value={side?.elapsed_ms == null ? '—' : `${Number(side.elapsed_ms).toFixed(0)} ms`} />
        <Metric label="OSRM calls" value={side?.osrm_call_count ?? '—'} />
      </div>
    </div>
  )
}

function Metric({ label, value }) {
  return <div className="flex items-center justify-between gap-2"><span className="text-muted">{label}</span><span className="font-medium text-ink">{value}</span></div>
}

function LegTable({ label, side, tone }) {
  return (
    <section className="rounded-xl bg-surface p-3 ring-1 ring-border">
      <h3 className={`mb-2 text-xs font-semibold ${tone}`}>{label} legs</h3>
      {side?.feasible === false && <p className="mb-2 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-500">{side.infeasible_reason || 'This trip is infeasible.'}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[470px] text-left text-[11px]">
          <thead className="text-[10px] uppercase tracking-wide text-muted"><tr><th className="pb-1.5 pr-2">Leg</th><th className="pb-1.5 pr-2">Distance</th><th className="pb-1.5 pr-2">Fuel start → end</th><th className="pb-1.5 pr-2">Cost</th><th className="pb-1.5">Stops</th></tr></thead>
          <tbody>
            {(side?.legs ?? []).map((leg, index) => <tr key={`${leg.route_id}-${index}`} className="border-t border-border text-ink">
              <td className="py-1.5 pr-2">{leg.from} → {leg.to}{leg.fuel_warning && <p className="mt-1 rounded-md bg-amber-500/10 px-1.5 py-1 text-[10px] leading-snug text-amber-500">{leg.fuel_warning}</p>}</td>
              <td className="py-1.5 pr-2">{miles(leg.distance_miles)}</td>
              <td className="py-1.5 pr-2">{Number(leg.start_range_miles ?? 0).toFixed(0)} → {Number(leg.end_range_miles ?? 0).toFixed(0)} mi</td>
              <td className="py-1.5 pr-2">{money(leg.fuel_cost)}</td>
              <td className="py-1.5">{leg.num_stops ?? 0}</td>
            </tr>)}
            <tr className="border-t border-border font-semibold text-ink"><td colSpan={4} className="pt-2">Refill to full</td><td className="pt-2">{money(side?.return_full_cost)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Pill({ selected, onClick, children }) {
  return <button type="button" onClick={onClick} className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${selected ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted hover:text-ink'}`}>{children}</button>
}

function TripVariantControls({ variants, selectedTrip, onSelect }) {
  const roundTrips = [...new Set(variants.map((variant) => variant.repeats).filter((value) => value != null))].sort((a, b) => a - b)
  const ranges = [...new Set(variants.map((variant) => Number(variant.starting_range_miles ?? 500)))].sort((a, b) => b - a)

  function selectVariant({ repeats = selectedTrip.repeats, range = Number(selectedTrip.starting_range_miles ?? 500) }) {
    const exact = variants.find((variant) => variant.repeats === repeats && Number(variant.starting_range_miles ?? 500) === range)
    const sameRepeat = variants.find((variant) => variant.repeats === repeats)
    const sameRange = variants.find((variant) => Number(variant.starting_range_miles ?? 500) === range)
    onSelect(exact ?? sameRepeat ?? sameRange ?? variants[0])
  }

  return (
    <div className="space-y-2 rounded-xl bg-surface p-3 ring-1 ring-border">
      {roundTrips.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Round trips</span>{roundTrips.map((count) => <Pill key={count} selected={selectedTrip.repeats === count} onClick={() => selectVariant({ repeats: count })}>×{count}</Pill>)}</div>}
      <div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Start fuel</span>{ranges.map((range) => <Pill key={range} selected={Number(selectedTrip.starting_range_miles ?? 500) === range} onClick={() => selectVariant({ range })}>{range === 500 ? 'Full' : range}</Pill>)}</div>
    </div>
  )
}

export default function ChainedTripView({
  trip,
  variants = [trip],
  routeMap,
  optimal,
  baseline,
  waiting = false,
  legCount,
  error,
  baselineError,
  baselineLoading = false,
  splitView,
  onToggleSplitView,
  onDividerMouseDown,
  style,
  children,
  onBack,
  onRunLive,
  showVariantControls = false,
}) {
  const [selectedId, setSelectedId] = useState(trip?.id)
  const selectedTrip = useMemo(() => variants.find((candidate) => candidate.id === selectedId) ?? trip, [variants, selectedId, trip])
  const isLive = Boolean(optimal || baseline || waiting || error || baselineLoading)
  const optimalSide = optimal ?? selectedTrip?.optimal
  const baselineSide = baseline ?? selectedTrip?.baseline
  const cities = selectedTrip?.cities ?? []
  const distance = selectedTrip?.total_distance_miles
  const optimalMap = buildMapResult(optimalSide, optimal?.routes ?? routeMap, cities, distance)
  const baselineMap = buildMapResult(baselineSide, baseline?.routes ?? routeMap, cities, distance)
  const optimalTotalCost = optimalSide?.total_fuel_cost == null ? null : Number(optimalSide.total_fuel_cost) + Number(optimalSide.return_full_cost ?? 0)
  const baselineTotalCost = baselineSide?.total_fuel_cost == null ? null : Number(baselineSide.total_fuel_cost) + Number(baselineSide.return_full_cost ?? 0)
  const pctSaved = selectedTrip?.pct_saved ?? (optimalTotalCost != null && baselineTotalCost > 0
    ? ((baselineTotalCost - optimalTotalCost) / baselineTotalCost) * 100
    : null)
  const totalLegs = legCount ?? Math.max(optimalSide?.legs?.length ?? 0, baselineSide?.legs?.length ?? 0, cities.length - 1)

  function selectVariant(variant) {
    setSelectedId(variant.id)
  }

  return (
    <div className="flex h-full min-w-0 flex-1">
      <main className="relative min-w-0 flex-1">
        <MapView result={optimalMap} baselineResult={baselineMap} splitView={splitView} onToggleSplitView={onToggleSplitView} startingRangeMiles={selectedTrip?.starting_range_miles ?? 500} />
      </main>
      <div onMouseDown={onDividerMouseDown} className="group relative w-1.5 shrink-0 cursor-col-resize bg-border transition hover:bg-accent/50">
        <div className="absolute inset-y-0 -left-1.5 -right-1.5" />
        <div className="absolute left-1/2 top-1/2 flex h-6 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded bg-border text-muted opacity-0 transition group-hover:opacity-100"><span className="text-xs">↔</span></div>
      </div>
      <aside style={style} className="flex shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-canvas p-4">
        {children}
        {onBack && <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" />Back to Tests</button>}
        {showVariantControls && <TripVariantControls variants={variants} selectedTrip={selectedTrip} onSelect={selectVariant} />}

        <div className="rounded-xl bg-surface p-3 ring-1 ring-border">
          <div className="mb-2 flex items-center gap-2"><Route className="h-4 w-4 text-accent" /><p className="text-xs font-semibold text-ink">{cities.join(' → ') || 'Chained trip'}</p></div>
          <p className="text-[11px] text-muted">{miles(selectedTrip?.total_distance_miles)} · {totalLegs} {totalLegs === 1 ? 'leg' : 'legs'} · start range {selectedTrip?.starting_range_miles ?? 500} mi</p>
        </div>

        {waiting && <div className="rounded-xl bg-accent-light px-3 py-2.5 text-xs font-semibold text-accent">Planning trip… {totalLegs} {totalLegs === 1 ? 'leg' : 'legs'}</div>}
        {error && <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-xs text-red-500">{error}</div>}
        {baselineError && <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-xs text-red-500">Baseline: {baselineError}</div>}

        {isLive && !baseline && baselineLoading && <div className="flex items-center gap-2 rounded-xl bg-surface p-3 text-xs text-muted ring-1 ring-border">Planning baseline trip…</div>}
        {pctSaved != null && <p className="px-1 text-xs font-medium text-ink">Optimal is <span className={pctSaved >= 0 ? 'text-emerald-500' : 'text-amber-500'}>{Math.abs(pctSaved).toFixed(1)}% {pctSaved >= 0 ? 'cheaper' : 'more expensive'}</span> than the baseline.</p>}

        {(optimalSide || baselineSide) && <div className="flex gap-2"><SideTotals label="Optimal" side={optimalSide} tone="text-accent" /><SideTotals label="Baseline" side={baselineSide} tone="text-baseline" /></div>}
        {isLive && !optimalSide && !waiting && !error && <div className="rounded-xl bg-surface p-4 text-center text-xs text-muted ring-1 ring-border"><MapPinned className="mx-auto mb-2 h-5 w-5" />Plan a trip to see its legs here.</div>}

        {optimalSide && <LegTable label="Optimal" side={optimalSide} tone="text-accent" />}
        {baselineSide && <LegTable label="Baseline" side={baselineSide} tone="text-baseline" />}

        {onRunLive && selectedTrip && <button type="button" onClick={() => onRunLive(selectedTrip)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition active:scale-[0.98]"><Play className="h-4 w-4" />Run live</button>}
      </aside>
    </div>
  )
}
