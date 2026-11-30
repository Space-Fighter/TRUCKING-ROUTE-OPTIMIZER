import { Fuel, Waypoints, Sun, Moon } from 'lucide-react'
import { useTheme } from '../lib/theme.js'

export default function Sidebar() {
  const [isDark, setIsDark] = useTheme()

  return (
    <aside className="flex w-[220px] shrink-0 flex-col border-r border-border bg-surface px-4 py-5">
      <div className="flex items-center gap-2 px-1">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
          <Fuel className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold leading-tight text-ink">Spotter</p>
          <p className="text-[11px] leading-tight text-muted">Fuel Router</p>
        </div>
      </div>

      <div className="mt-8">
        <div className="flex items-center gap-2 rounded-lg bg-accent-light px-3 py-2 text-sm font-medium text-accent">
          <Waypoints className="h-4 w-4" />
          New trip
        </div>
      </div>

      <div className="mt-auto">
        <button
          type="button"
          onClick={() => setIsDark((d) => !d)}
          className="mb-4 flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted transition hover:text-ink"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          {isDark ? 'Light mode' : 'Dark mode'}
        </button>
        <div className="px-1 pb-1 text-[11px] text-muted">
          <p>Fuel-optimal routing</p>
          <p className="mt-0.5">across the continental US</p>
        </div>
      </div>
    </aside>
  )
}
