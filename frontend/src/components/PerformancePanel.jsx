import { useEffect, useMemo, useState } from 'react'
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
import { AlertTriangle, BarChart3, Loader2, TrendingDown, Hash, DollarSign } from 'lucide-react'
import { BENCHMARK_URL } from '../lib/api.js'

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

export default function PerformancePanel() {
  const [routes, setRoutes] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    fetch(BENCHMARK_URL)
      .then((res) => {
        if (!res.ok) throw new Error('not-found')
        return res.json().catch(() => {
          throw new Error('not-found')
        })
      })
      .then((data) => {
        if (!cancelled) setRoutes(Array.isArray(data) ? data : [])
      })
      .catch(() => {
        if (!cancelled) setError('Benchmark routes haven’t been generated yet.')
      })
    return () => {
      cancelled = true
    }
  }, [])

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
      <div className="mb-6 flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-accent" />
        <h1 className="text-lg font-semibold text-ink">Performance across the sample</h1>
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
