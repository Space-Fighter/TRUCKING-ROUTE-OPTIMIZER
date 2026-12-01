import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import SearchCard from './components/SearchCard.jsx'
import MapView from './components/MapView.jsx'
import SummaryPanel from './components/SummaryPanel.jsx'
import TestsPanel from './components/TestsPanel.jsx'
import TestCaseActionBar from './components/TestCaseActionBar.jsx'
import PerformancePanel from './components/PerformancePanel.jsx'
import { planRoute, planRouteBaseline } from './lib/api.js'

const INITIAL = { start: 'Chicago, IL', finish: 'Denver, CO', starting_range_miles: 500 }

const MIN_PANE_PCT = 28
const MAX_PANE_PCT = 60

export default function App() {
  const [section, setSection] = useState('find-route')
  const [seed, setSeed] = useState({ ...INITIAL, key: 0, auto: false })
  const [testDetailRoute, setTestDetailRoute] = useState(null)

  const [optimalResult, setOptimalResult] = useState(null)
  const [baselineResult, setBaselineResult] = useState(null)
  const [plannedRangeMiles, setPlannedRangeMiles] = useState(INITIAL.starting_range_miles)
  const [loading, setLoading] = useState(false)
  const [baselineLoading, setBaselineLoading] = useState(false)
  const [error, setError] = useState(null)
  const [baselineError, setBaselineError] = useState(null)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [rightPaneWidthPct, setRightPaneWidthPct] = useState(40)
  const [splitView, setSplitView] = useState(true)

  const containerRef = useRef(null)
  const draggingRef = useRef(false)

  const onDividerMouseDown = useCallback((e) => {
    e.preventDefault()
    draggingRef.current = true
  }, [])

  useEffect(() => {
    function onMouseMove(e) {
      if (!draggingRef.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const fromRight = rect.right - e.clientX
      let pct = (fromRight / rect.width) * 100
      pct = Math.min(MAX_PANE_PCT, Math.max(MIN_PANE_PCT, pct))
      setRightPaneWidthPct(pct)
    }
    function onMouseUp() {
      draggingRef.current = false
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  async function handlePlan(params) {
    setLoading(true)
    setError(null)
    setBaselineError(null)
    setOptimalResult(null)
    setBaselineResult(null)
    setPlannedRangeMiles(params.starting_range_miles || 500)

    try {
      const optimal = await planRoute(params)
      setOptimalResult(optimal)
      setLoading(false)
    } catch (err) {
      setError(err.message || 'Something went wrong planning this route.')
      setLoading(false)
      setBaselineLoading(false)
      return
    }

    setBaselineLoading(true)
    try {
      const baseline = await planRouteBaseline(params)
      setBaselineResult(baseline)
    } catch (err) {
      setBaselineError(err.message || 'Could not compute the baseline comparison.')
    } finally {
      setBaselineLoading(false)
    }
  }

  function handleRunLive(route) {
    setSection('find-route')
    setSeed({
      start: route.start,
      finish: route.finish,
      starting_range_miles: route.starting_range_miles || 500,
      key: Date.now(),
      auto: true,
    })
  }

  function handleViewTestCase(route) {
    setTestDetailRoute(route)
    setSection('test-detail')
  }

  const showMapLayout = section === 'find-route' || section === 'test-detail'
  const mapResult = section === 'test-detail' ? testDetailRoute?.optimal ?? null : optimalResult
  const mapBaseline = section === 'test-detail' ? testDetailRoute?.baseline ?? null : baselineResult

  // Benchmark entries keep distance_miles on the route record itself, as a
  // sibling of optimal/baseline, rather than duplicating it onto each side
  // the way the live API response does — merge it in so SummaryPanel can
  // read result.distance_miles the same way regardless of where it came from.
  const testDetailSummaryResult = testDetailRoute?.optimal
    ? { ...testDetailRoute.optimal, distance_miles: testDetailRoute.distance_miles }
    : null

  const mapStartingRangeMiles =
    section === 'test-detail' ? testDetailRoute?.starting_range_miles || 500 : plannedRangeMiles

  return (
    <div ref={containerRef} className="flex h-screen w-screen overflow-hidden bg-canvas">
      <Sidebar
        section={section === 'test-detail' ? 'tests' : section}
        onSectionChange={setSection}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
      />

      {showMapLayout && (
        <>
          <main className="relative min-w-0 flex-1">
            <MapView
              result={mapResult}
              baselineResult={mapBaseline}
              splitView={splitView}
              onToggleSplitView={() => setSplitView((v) => !v)}
              startingRangeMiles={mapStartingRangeMiles}
            />
          </main>

          <div
            onMouseDown={onDividerMouseDown}
            className="group relative w-1.5 shrink-0 cursor-col-resize bg-border transition hover:bg-accent/50"
          >
            <div className="absolute inset-y-0 -left-1.5 -right-1.5" />
            <div className="absolute left-1/2 top-1/2 flex h-6 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded bg-border text-muted opacity-0 transition group-hover:opacity-100">
              <ChevronsLeftRight className="h-3 w-3" />
            </div>
          </div>

          {section === 'test-detail' ? (
            <SummaryPanel
              style={{ width: `${rightPaneWidthPct}%` }}
              result={testDetailSummaryResult}
              baselineResult={testDetailRoute?.baseline ?? null}
              baselineLoading={false}
              baselineError={null}
              splitView={splitView}
              onToggleSplitView={() => setSplitView((v) => !v)}
            >
              <TestCaseActionBar
                route={testDetailRoute}
                onBack={() => setSection('tests')}
                onRunLive={handleRunLive}
              />
            </SummaryPanel>
          ) : (
            <SummaryPanel
              style={{ width: `${rightPaneWidthPct}%` }}
              result={optimalResult}
              baselineResult={baselineResult}
              baselineLoading={baselineLoading}
              baselineError={baselineError}
              splitView={splitView}
              onToggleSplitView={() => setSplitView((v) => !v)}
            >
              <SearchCard
                key={seed.key}
                initial={seed}
                autoSubmit={seed.auto}
                onPlan={handlePlan}
                loading={loading}
                error={error}
              />
            </SummaryPanel>
          )}
        </>
      )}

      {section === 'tests' && (
        <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6">
          <TestsPanel onView={handleViewTestCase} />
        </main>
      )}

      {section === 'performance' && (
        <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6">
          <PerformancePanel />
        </main>
      )}
    </div>
  )
}
