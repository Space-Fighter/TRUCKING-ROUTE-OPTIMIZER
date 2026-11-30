import { motion, AnimatePresence } from 'framer-motion'
import { Route, DollarSign, Fuel, AlertTriangle, MapPinned } from 'lucide-react'

function StatCard({ icon, label, value, accent = false }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-slate-100">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          accent ? 'bg-accent text-white' : 'bg-accent-light text-accent'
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

function StopCard({ stop, index }) {
  const p = stop.properties
  return (
    <motion.div
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.04, duration: 0.25 }}
      className="flex items-start gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-100"
    >
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-light text-[11px] font-bold text-accent ring-1 ring-accent/20">
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{p.name}</p>
        <p className="text-xs text-muted">{p.city}, {p.state}</p>
        <div className="mt-1.5 flex items-center justify-between text-xs">
          <span className="text-muted">${p.price_per_gallon.toFixed(2)}/gal · {p.distance_into_trip_miles} mi in</span>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-600">
            ${p.cost.toFixed(2)}
          </span>
        </div>
      </div>
    </motion.div>
  )
}

export default function SummaryPanel({ result, children }) {
  if (!result) {
    return (
      <aside className="flex w-full flex-col gap-4 overflow-y-auto border-l border-slate-200 bg-canvas p-4 md:w-[340px]">
        {children}
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-muted">
          <MapPinned className="h-7 w-7 text-slate-300" />
          Plan a trip to see the route summary and fuel stops here.
        </div>
      </aside>
    )
  }

  const stops = result.fuel_stops?.features ?? []

  return (
    <aside className="flex w-full flex-col gap-3 overflow-y-auto border-l border-slate-200 bg-canvas p-4 md:w-[340px]">
      {children}

      <div className="grid grid-cols-1 gap-3">
        <StatCard
          icon={<Route className="h-5 w-5" />}
          label="Total distance"
          value={`${result.distance_miles.toLocaleString()} mi`}
        />
        <StatCard
          icon={<DollarSign className="h-5 w-5" />}
          label="Total fuel cost"
          value={`$${result.total_fuel_cost.toFixed(2)}`}
          accent
        />
        <StatCard icon={<Fuel className="h-5 w-5" />} label="Fuel stops" value={stops.length} />
      </div>

      <div className="mt-1 flex items-center justify-between px-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Stops in order</p>
      </div>

      <AnimatePresence mode="wait">
        {!result.feasible ? (
          <motion.div
            key="infeasible"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            <div>
              <p className="text-sm font-semibold text-amber-800">Route isn't feasible</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-700">
                {result.infeasible_reason || 'No valid sequence of fuel stops covers this trip.'}
              </p>
            </div>
          </motion.div>
        ) : stops.length === 0 ? (
          <motion.div
            key="no-stops"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="rounded-xl bg-white p-4 text-center text-xs text-muted ring-1 ring-slate-100"
          >
            No refueling needed — destination is within starting range.
          </motion.div>
        ) : (
          <motion.div key="stops" className="flex flex-col gap-2">
            {stops.map((stop, i) => (
              <StopCard key={i} stop={stop} index={i} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  )
}
