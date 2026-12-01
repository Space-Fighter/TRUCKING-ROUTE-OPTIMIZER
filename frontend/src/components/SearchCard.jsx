import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Search, MapPin, Flag, Gauge, Loader2, Plus, X } from 'lucide-react'

const MODES = [
  { id: 'one_way', label: 'One-way' },
  { id: 'round_trip', label: 'Round trip' },
  { id: 'multi_city', label: 'Multi-city' },
]
const REPEATS = [1, 2, 4, 6]

function roundTripCities(start, finish, repeats) {
  const cities = [start]
  for (let i = 0; i < repeats; i += 1) cities.push(finish, start)
  return cities
}

function paramsFor(mode, { start, finish, repeats, range, stops, returnToStart }) {
  const starting_range_miles = Number(range)
  if (mode === 'one_way') return { tripType: mode, start: start.trim(), finish: finish.trim(), starting_range_miles }
  if (mode === 'round_trip') {
    return { tripType: mode, cities: roundTripCities(start.trim(), finish.trim(), repeats), repeats, starting_range_miles }
  }
  const intermediate = stops.map((city) => city.trim()).filter(Boolean)
  const cities = [start.trim(), ...intermediate]
  if (returnToStart) cities.push(start.trim())
  return { tripType: mode, cities, repeats: null, starting_range_miles }
}

export default function SearchCard({ initial, onPlan, loading, error, autoSubmit, tripType, onTripTypeChange }) {
  const [start, setStart] = useState(initial.start ?? '')
  const [finish, setFinish] = useState(initial.finish ?? '')
  const [range, setRange] = useState(initial.starting_range_miles ?? 500)
  const [repeats, setRepeats] = useState(initial.repeats ?? 1)
  const [stops, setStops] = useState(() => {
    if (initial.multiStops) return initial.multiStops
    if (initial.cities?.length) {
      const cities = [...initial.cities]
      const returns = cities.at(-1) === cities[0]
      if (returns) cities.pop()
      return cities.slice(1)
    }
    return ['']
  })
  const [returnToStart, setReturnToStart] = useState(initial.returnToStart ?? true)
  const [formError, setFormError] = useState(null)

  function getParams(mode = tripType) {
    const trimmedStart = start.trim()
    const trimmedFinish = finish.trim()
    if (!trimmedStart) return null
    if ((mode === 'one_way' || mode === 'round_trip') && !trimmedFinish) return null
    if (mode === 'multi_city' && !stops.some((city) => city.trim())) return null

    const params = paramsFor(mode, { start, finish, repeats, range, stops, returnToStart })
    return params
  }

  useEffect(() => {
    if (autoSubmit) {
      const mode = initial.tripType ?? initial.mode ?? tripType
      const initialParams = paramsFor(mode, {
        start: initial.start ?? '',
        finish: initial.finish ?? '',
        repeats: initial.repeats ?? 1,
        range: initial.starting_range_miles ?? 500,
        stops: initial.multiStops ?? (initial.cities?.slice(1, -1) ?? ['']),
        returnToStart: initial.returnToStart ?? true,
      })
      onPlan(initialParams)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleSubmit(event) {
    event.preventDefault()
    if (loading) return
    const params = getParams()
    if (!params) {
      setFormError(tripType === 'multi_city' ? 'Enter a start city and at least one stop.' : 'Enter both cities to plan this trip.')
      return
    }
    setFormError(null)
    onPlan(params)
  }

  const legCount = tripType === 'round_trip'
    ? repeats * 2
    : tripType === 'multi_city'
      ? Math.max(0, stops.filter((city) => city.trim()).length + (returnToStart ? 1 : 0))
      : 1

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="w-full shrink-0 rounded-2xl bg-surface p-3.5 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-border"
    >
      <div className="mb-3 flex items-center gap-2 px-1">
        <Search className="h-4 w-4 text-muted" />
        <span className="text-[13px] font-semibold text-ink">Plan a trip</span>
      </div>

      <div className="mb-3 flex rounded-xl bg-surface-muted p-1" role="group" aria-label="Trip type">
        {MODES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            disabled={loading}
            onClick={() => { setFormError(null); onTripTypeChange(id) }}
            className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${tripType === id ? 'bg-accent text-on-accent shadow-sm' : 'text-muted hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit}>
        <div className="space-y-2.5">
          <Field label="Start" icon={<MapPin className="h-4 w-4 text-emerald-500" />} value={start} onChange={setStart} placeholder="Start location" />

          {tripType === 'one_way' && (
            <Field label="Finish" icon={<Flag className="h-4 w-4 text-muted" />} value={finish} onChange={setFinish} placeholder="Finish location" />
          )}

          {tripType === 'round_trip' && <>
            <Field label="Destination" icon={<Flag className="h-4 w-4 text-muted" />} value={finish} onChange={setFinish} placeholder="Destination" />
            <div className="flex items-center gap-1.5" role="group" aria-label="Number of round trips">
              {REPEATS.map((count) => <Pill key={count} active={repeats === count} onClick={() => setRepeats(count)}>×{count}</Pill>)}
            </div>
          </>}

          {tripType === 'multi_city' && <>
            {stops.map((city, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1"><Field label={`Stop ${index + 1}`} icon={<Flag className="h-4 w-4 text-muted" />} value={city} onChange={(value) => setStops((previous) => previous.map((item, i) => i === index ? value : item))} placeholder="City" /></div>
                {stops.length > 1 && <button type="button" aria-label={`Remove stop ${index + 1}`} onClick={() => setStops((previous) => previous.filter((_, i) => i !== index))} className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted hover:text-ink"><X className="h-4 w-4" /></button>}
              </div>
            ))}
            {stops.length < 3 && <button type="button" onClick={() => setStops((previous) => [...previous, ''])} className="flex items-center gap-1 rounded-lg px-1 py-1 text-xs font-semibold text-accent hover:bg-accent-light"><Plus className="h-3.5 w-3.5" />Add stop</button>}
            <label className="flex items-center gap-2 px-0.5 text-xs text-muted"><input type="checkbox" checked={returnToStart} onChange={(event) => setReturnToStart(event.target.checked)} className="accent-[var(--color-accent)]" />Return to start</label>
          </>}

          <Field label="Starting range (miles)" icon={<Gauge className="h-4 w-4 text-muted" />} value={range} onChange={setRange} placeholder="500" type="number" min={1} max={500} />
        </div>

        <button type="submit" disabled={loading} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {loading ? (tripType === 'one_way' ? 'Planning route…' : `Planning trip… ${legCount} ${legCount === 1 ? 'leg' : 'legs'}`) : tripType === 'one_way' ? 'Plan route' : 'Plan trip'}
        </button>
      </form>

      {(error || formError) && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-2.5 rounded-lg bg-red-500/10 px-3 py-2 text-[12.5px] leading-snug text-red-500">{formError || error}</motion.p>}
    </motion.div>
  )
}

function Pill({ active, onClick, children }) {
  return <button type="button" onClick={onClick} className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${active ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted hover:text-ink'}`}>{children}</button>
}

function Field({ label, icon, value, onChange, placeholder, type = 'text', min, max }) {
  return (
    <label className="block">
      <span className="mb-1 block px-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{label}</span>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-muted px-3 py-2 transition focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent/15">
        {icon}
        <input type={type} min={min} max={max} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full bg-transparent text-sm text-ink placeholder:text-muted outline-none" />
      </div>
    </label>
  )
}
