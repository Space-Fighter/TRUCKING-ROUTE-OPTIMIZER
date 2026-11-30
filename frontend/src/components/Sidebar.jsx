import { Fuel, Waypoints, FlaskConical, BarChart3, Sun, Moon, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useTheme } from '../lib/theme.js'

const NAV_ITEMS = [
  { id: 'find-route', label: 'Find Route', icon: Waypoints },
  { id: 'tests', label: 'Tests', icon: FlaskConical },
  { id: 'performance', label: 'Performance', icon: BarChart3 },
]

export default function Sidebar({ section, onSectionChange, collapsed, onToggleCollapsed }) {
  const [isDark, setIsDark] = useTheme()

  return (
    <aside
      className={`relative flex h-full shrink-0 flex-col border-r border-border bg-surface py-5 transition-[width] duration-200 ${
        collapsed ? 'w-[64px] items-center px-2' : 'w-[220px] px-4'
      }`}
    >
      <button
        type="button"
        onClick={onToggleCollapsed}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="absolute -right-3 top-6 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-surface text-muted shadow-sm ring-1 ring-border transition hover:text-ink"
      >
        {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
      </button>

      <div className={`flex items-center gap-2 ${collapsed ? 'justify-center px-0' : 'px-1'}`}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
          <Fuel className="h-5 w-5" />
        </div>
        {!collapsed && (
          <div>
            <p className="text-sm font-semibold leading-tight text-ink">Spotter</p>
            <p className="text-[11px] leading-tight text-muted">Fuel Router</p>
          </div>
        )}
      </div>

      <nav className={`mt-8 flex flex-col gap-1 ${collapsed ? 'w-full items-center' : ''}`}>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = section === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSectionChange(id)}
              title={collapsed ? label : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                collapsed ? 'justify-center px-0 py-2.5' : ''
              } ${active ? 'bg-accent-light text-accent' : 'text-muted hover:text-ink'}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && label}
            </button>
          )
        })}
      </nav>

      <div className={`mt-auto ${collapsed ? 'flex w-full flex-col items-center' : ''}`}>
        <button
          type="button"
          onClick={() => setIsDark((d) => !d)}
          title={collapsed ? (isDark ? 'Light mode' : 'Dark mode') : undefined}
          className={`mb-4 flex items-center gap-2 rounded-lg border border-border text-xs font-medium text-muted transition hover:text-ink ${
            collapsed ? 'w-10 justify-center px-0 py-2' : 'w-full px-3 py-2'
          }`}
        >
          {isDark ? <Sun className="h-3.5 w-3.5 shrink-0" /> : <Moon className="h-3.5 w-3.5 shrink-0" />}
          {!collapsed && (isDark ? 'Light mode' : 'Dark mode')}
        </button>
        {!collapsed && (
          <div className="px-1 pb-1 text-[11px] text-muted">
            <p>Fuel-optimal routing</p>
            <p className="mt-0.5">across the continental US</p>
          </div>
        )}
      </div>
    </aside>
  )
}
