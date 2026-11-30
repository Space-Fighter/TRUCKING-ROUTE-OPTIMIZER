import { useState } from 'react'
import { motion } from 'framer-motion'
import { Search, MapPin, Flag, Gauge, Loader2 } from 'lucide-react'

export default function SearchCard({ initial, onPlan, loading, error }) {
  const [start, setStart] = useState(initial.start)
  const [finish, setFinish] = useState(initial.finish)
  const [range, setRange] = useState(initial.starting_range_miles)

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
      className="absolute right-4 top-4 z-[500] w-[320px] rounded-2xl bg-white/95 p-3.5 shadow-[0_12px_36px_-8px_rgba(15,23,42,0.22)] ring-1 ring-black/5 backdrop-blur-sm sm:w-[360px]"
    >
      <div className="flex items-center gap-2 px-1 pb-2.5">
        <Search className="h-4 w-4 text-muted" />
        <span className="text-[13px] font-semibold text-ink">Plan a trip</span>
      </div>

      <div className="space-y-2">
        <Field icon={<MapPin className="h-4 w-4 text-emerald-500" />} value={start} onChange={setStart} placeholder="Start location" />
        <Field icon={<Flag className="h-4 w-4 text-accent" />} value={finish} onChange={setFinish} placeholder="Finish location" />
        <Field
          icon={<Gauge className="h-4 w-4 text-muted" />}
          value={range}
          onChange={setRange}
          placeholder="Starting range (miles)"
          type="number"
          min={1}
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        {loading ? 'Planning route…' : 'Plan route'}
      </button>

      {error && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-2.5 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] leading-snug text-red-600"
        >
          {error}
        </motion.p>
      )}
    </motion.form>
  )
}

function Field({ icon, value, onChange, placeholder, type = 'text', min }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 transition focus-within:border-accent focus-within:bg-white focus-within:ring-2 focus-within:ring-accent/15">
      {icon}
      <input
        type={type}
        min={min}
        value={value}
        onChange={(e) => onChange(type === 'number' ? e.target.value : e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent text-sm text-ink placeholder:text-slate-400 outline-none"
      />
    </div>
  )
}
