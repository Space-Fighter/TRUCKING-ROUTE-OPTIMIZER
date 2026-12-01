import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import SearchCard from './components/SearchCard.jsx'
import MapView from './components/MapView.jsx'
import SummaryPanel from './components/SummaryPanel.jsx'
import ChainedTripView from './components/ChainedTripView.jsx'
import TestsPanel from './components/TestsPanel.jsx'
import TestCaseActionBar from './components/TestCaseActionBar.jsx'
import PerformancePanel from './components/PerformancePanel.jsx'
import { planRoute, planRouteBaseline, planTrip, planTripBaseline } from './lib/api.js'

const INITIAL = { start: 'Chicago, IL', finish: 'Denver, CO', starting_range_miles: 500 }

const MIN_PANE_PCT = 28
const MAX_PANE_PCT = 60

export default function App() {
  const [section, setSection] = useState('find-route')
  const [tripType, setTripType] = useState('one_way')
  const [seed, setSeed] = useState({ ...INITIAL, tripType: 'one_way', key: 0, auto: false })
  const [testDetailRoute, setTestDetailRoute] = useState(null)
  const [testTripDetail, setTestTripDetail] = useState(null)

  const [optimalResult, setOptimalResult] = useState(null)
  const [baselineResult, setBaselineResult] = useState(null)
  const [tripOptimal, setTripOptimal] = useState(null)
  const [tripBaseline, setTripBaseline] = useState(null)
  const [tripInput, setTripInput] = useState(null)
  const [plannedRangeMiles, setPlannedRangeMiles] = useState(INITIAL.starting_range_miles)
  const [loading, setLoading] = useState(false)
  const [baselineLoading, setBaselineLoading] = useState(false)
  const [tripLoading, setTripLoading] = useState(false)
  const [tripBaselineLoading, setTripBaselineLoading] = useState(false)
  const [error, setError] = useState(null)
  const [baselineError, setBaselineError] = useState(null)
  const [tripError, setTripError] = useState(null)
  const [tripBaselineError, setTripBaselineError] = useState(null)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [rightPaneWidthPct, setRightPaneWidthPct] = useState(40)
  const [splitView, setSplitView] = useState(true)

  const containerRef = useRef(null)
  const draggingRef = useRef(false)

  const onDividerMouseDown = useCallback((event) => {
    event.preventDefault()
    draggingRef.current = true
  }, [])

  useEffect(() => {
    function onMouseMove(event) {
      if (!draggingRef.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const fromRight = rect.right - event.clientX
      const pct = Math.min(MAX_PANE_PCT, Math.max(MIN_PANE_PCT, (fromRight / rect.width) * 100))
      setRightPaneWidthPct(pct)
    }
    function onMouseUp() { draggingRef.current = false }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  async function handlePlan(params) {
    const mode = params.tripType ?? 'one_way'
    setTripType(mode)
    setError(null)
    setBaselineError(null)
    setTripError(null)
    setTripBaselineError(null)
    setOptimalResult(null)
    setBaselineResult(null)
    setTripOptimal(null)
    setTripBaseline(null)
    setPlannedRangeMiles(params.starting_range_miles || 500)

    if (mode === 'one_way') {
      setLoading(true)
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
      return
    }

    setTripInput(params)
    setTripLoading(true)
    try {
      const optimal = await planTrip(params)
      setTripOptimal(optimal)
    } catch (err) {
      setTripError(err.message || 'Something went wrong planning this trip.')
      setTripLoading(false)
      setTripBaselineLoading(false)
      return
    }

    setTripBaselineLoading(true)
    try {
      const baseline = await planTripBaseline(params)
      setTripBaseline(baseline)
    } catch (err) {
      setTripBaselineError(err.message || 'Could not compute the baseline trip.')
    } finally {
      setTripBaselineLoading(false)
      setTripLoading(false)
    }
  }

  function handleTripTypeChange(nextType) {
    setTripType(nextType)
    setOptimalResult(null)
    setBaselineResult(null)
    setTripOptimal(null)
    setTripBaseline(null)
    setError(null)
    setBaselineError(null)
    setTripError(null)
    setTripBaselineError(null)
  }

  function handleRunLive(route) {
    setSection('find-route')
    setTripType('one_way')
    setSeed({
      start: route.start,
      finish: route.finish,
      starting_range_miles: route.starting_range_miles || 500,
      tripType: 'one_way',
      key: Date.now(),
      auto: true,
    })
  }

  function handleRunLiveTrip(trip) {
    const nextType = trip.kind === 'multi_city' ? 'multi_city' : 'round_trip'
    const cities = trip.cities ?? []
    const returnsToStart = nextType === 'multi_city' && cities.length > 2 && cities.at(-1) === cities[0]
    const multiStops = nextType === 'multi_city'
      ? cities.slice(1, returnsToStart ? -1 : undefined)
      : undefined
    setSection('find-route')
    setTripType(nextType)
    setSeed({
      start: cities[0] ?? '',
      finish: nextType === 'round_trip' ? (cities[1] ?? '') : '',
      cities,
      multiStops,
      returnToStart: returnsToStart,
      repeats: trip.repeats ?? 1,
      starting_range_miles: trip.starting_range_miles ?? 500,
      tripType: nextType,
      key: Date.now(),
      auto: true,
    })
  }

  function handleViewTestCase(route) {
    setTestDetailRoute(route)
    setSection('test-detail')
  }

  function handleViewTrip({ trip, variants, routes }) {
    setTestTripDetail({ trip, variants, routes })
    setSection('test-trip-detail')
  }

  const showOneWayLayout = (section === 'find-route' && tripType === 'one_way') || section === 'test-detail'
  const showChainedLayout = (section === 'test-trip-detail') || (section === 'find-route' && tripType !== 'one_way')
  const mapResult = section === 'test-detail' ? testDetailRoute?.optimal ?? null : optimalResult
  const mapBaseline = section === 'test-detail' ? testDetailRoute?.baseline ?? null : baselineResult
  const testDetailSummaryResult = testDetailRoute?.optimal
    ? { ...testDetailRoute.optimal, distance_miles: testDetailRoute.distance_miles }
    : null
  const liveTripPreview = tripOptimal ?? tripBaseline ?? {
    id: 'live-trip',
    kind: tripType,
    cities: tripInput?.cities ?? [],
    total_distance_miles: null,
    starting_range_miles: tripInput?.starting_range_miles ?? plannedRangeMiles,
  }

  return (
    <div ref={containerRef} className="flex h-screen w-screen overflow-hidden bg-canvas">
      <Sidebar
        section={section === 'test-detail' || section === 'test-trip-detail' ? 'tests' : section}
        onSectionChange={setSection}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((collapsed) => !collapsed)}
      />

      {showOneWayLayout && <>
        <main className="relative min-w-0 flex-1">
          <MapView result={mapResult} baselineResult={mapBaseline} splitView={splitView} onToggleSplitView={() => setSplitView((value) => !value)} startingRangeMiles={section === 'test-detail' ? testDetailRoute?.starting_range_miles || 500 : plannedRangeMiles} />
        </main>
        <div onMouseDown={onDividerMouseDown} className="group relative w-1.5 shrink-0 cursor-col-resize bg-border transition hover:bg-accent/50">
          <div className="absolute inset-y-0 -left-1.5 -right-1.5" />
          <div className="absolute left-1/2 top-1/2 flex h-6 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded bg-border text-muted opacity-0 transition group-hover:opacity-100"><ChevronsLeftRight className="h-3 w-3" /></div>
        </div>
        {section === 'test-detail' ? (
          <SummaryPanel style={{ width: `${rightPaneWidthPct}%` }} result={testDetailSummaryResult} baselineResult={testDetailRoute?.baseline ?? null} baselineLoading={false} baselineError={null} splitView={splitView} onToggleSplitView={() => setSplitView((value) => !value)}>
            <TestCaseActionBar route={testDetailRoute} onBack={() => setSection('tests')} onRunLive={handleRunLive} />
          </SummaryPanel>
        ) : (
          <SummaryPanel style={{ width: `${rightPaneWidthPct}%` }} result={optimalResult} baselineResult={baselineResult} baselineLoading={baselineLoading} baselineError={baselineError} splitView={splitView} onToggleSplitView={() => setSplitView((value) => !value)}>
            <SearchCard key={seed.key} initial={seed} autoSubmit={seed.auto} onPlan={handlePlan} loading={loading} error={error} tripType={tripType} onTripTypeChange={handleTripTypeChange} />
          </SummaryPanel>
        )}
      </>}

      {showChainedLayout && <ChainedTripView
        trip={section === 'test-trip-detail' ? testTripDetail.trip : liveTripPreview}
        variants={section === 'test-trip-detail' ? testTripDetail.variants : [liveTripPreview]}
        routeMap={section === 'test-trip-detail' ? testTripDetail.routes : undefined}
        optimal={section === 'test-trip-detail' ? null : tripOptimal}
        baseline={section === 'test-trip-detail' ? null : tripBaseline}
        waiting={section === 'find-route' && tripLoading}
        legCount={tripInput?.cities?.length ? tripInput.cities.length - 1 : undefined}
        error={section === 'find-route' ? tripError : null}
        baselineError={section === 'find-route' ? tripBaselineError : null}
        baselineLoading={section === 'find-route' && tripBaselineLoading}
        splitView={splitView}
        onToggleSplitView={() => setSplitView((value) => !value)}
        onDividerMouseDown={onDividerMouseDown}
        style={{ width: `${rightPaneWidthPct}%` }}
        onBack={section === 'test-trip-detail' ? () => setSection('tests') : undefined}
        onRunLive={section === 'test-trip-detail' ? handleRunLiveTrip : undefined}
        showVariantControls={section === 'test-trip-detail'}
      >
        {section === 'find-route' && <SearchCard key={seed.key} initial={seed} autoSubmit={seed.auto} onPlan={handlePlan} loading={tripLoading} error={null} tripType={tripType} onTripTypeChange={handleTripTypeChange} />}
      </ChainedTripView>}

      {section === 'tests' && <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6"><TestsPanel onView={handleViewTestCase} onViewTrip={handleViewTrip} /></main>}
      {section === 'performance' && <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6"><PerformancePanel /></main>}
    </div>
  )
}
