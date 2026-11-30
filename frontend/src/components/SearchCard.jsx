import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Search, MapPin, Flag, Gauge, Loader2 } from 'lucide-react'

export default function SearchCard({ initial, onPlan, loading, error, autoSubmit }) {
  const [start, setStart] = useState(initial.start)
  const [finish, setFinish] = useState(initial.finish)
  const [range, setRange] = useState(initial.starting_range_miles)

  useEffect(() => {
    if (autoSubmit) {
      onPlan({ start: initial.start.trim(), finish: initial.finish.trim(), starting_range_miles: initial.starting_range_miles })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleSubmit(e) {
    e.preventDefault()
    if (!start.trim() || !finish.trim() || loading) return
    onPlan({ start: start.trim(), finish: finish.trim(), starting_range_miles: range })
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      onSubmit={handleSubmit}
      className="w-full shrink-0 rounded-2xl bg-surface p-3.5 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-border"
    >
      <div className="flex items-center gap-2 px-1 pb-2.5">
        <Search className="h-4 w-4 text-muted" />
        <span className="text-[13px] font-semibold text-ink">Plan a trip</span>
      </div>

      <div className="space-y-2.5">
        <Field
          label="Start"
          icon={<MapPin className="h-4 w-4 text-emerald-500" />}
          value={start}
          onChange={setStart}
          placeholder="Start location"
        />
        <Field
          label="Finish"
          icon={<Flag className="h-4 w-4 text-muted" />}
          value={finish}
          onChange={setFinish}
          placeholder="Finish location"
        />
        <Field
          label="Starting range (miles)"
          icon={<Gauge className="h-4 w-4 text-muted" />}
          value={range}
          onChange={setRange}
          placeholder="500"
          type="number"
          min={1}
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        {loading ? 'Planning route…' : 'Plan route'}
      </button>

      {error && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-2.5 rounded-lg bg-red-500/10 px-3 py-2 text-[12.5px] leading-snug text-red-500"
        >
          {error}
        </motion.p>
      )}
    </motion.form>
  )
}

function Field({ label, icon, value, onChange, placeholder, type = 'text', min }) {
  return (
    <label className="block">
      <span className="mb-1 block px-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{label}</span>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-muted px-3 py-2 transition focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent/15">
        {icon}
        <input
          type={type}
          min={min}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-transparent text-sm text-ink placeholder:text-muted outline-none"
        />
      </div>
    </label>
  )
}
