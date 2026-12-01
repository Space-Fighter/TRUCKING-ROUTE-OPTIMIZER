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
import RouteTripPills from './components/RouteTripPills.jsx'
import { planRoute, planRouteBaseline, planTrip, planTripBaseline } from './lib/api.js'

const INITIAL = { start: 'Chicago, IL', finish: 'Denver, CO', starting_range_miles: 500 }

const NO_STORED_ROUND_TRIPS = 'No stored round trips for this route: trips under 500 mi need no fuel stop, so there is nothing to compare. Use Run live to try one.'

const MIN_PANE_PCT = 28
const MAX_PANE_PCT = 60

export default function App() {
  const [section, setSection] = useState('find-route')
  const [tripType, setTripType] = useState('one_way')
  const [seed, setSeed] = useState({ ...INITIAL, tripType: 'one_way', key: 0, auto: false })
  const [testDetailRoute, setTestDetailRoute] = useState(null)
  const [testDetailMeta, setTestDetailMeta] = useState({ roundTripVariants: [], routes: {} })
  const [testTripDetail, setTestTripDetail] = useState(null)
  const [testRouteRepeat, setTestRouteRepeat] = useState(null)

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
  const [routeParams, setRouteParams] = useState(INITIAL)
  const [routeView, setRouteView] = useState(null)
  const [liveRoundTrip, setLiveRoundTrip] = useState(null)
  const [routeTripError, setRouteTripError] = useState(null)
  const [routeTripLoading, setRouteTripLoading] = useState([])

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [rightPaneWidthPct, setRightPaneWidthPct] = useState(40)
  const [splitView, setSplitView] = useState(true)

  const containerRef = useRef(null)
  const draggingRef = useRef(false)
  const routeTripCacheRef = useRef(new Map())
  const routeTripGenerationRef = useRef(0)
  const routeViewRef = useRef(null)

  function clearRouteTripCache(keepView = false) {
    routeTripGenerationRef.current += 1
    routeTripCacheRef.current.clear()
    if (!keepView) {
      routeViewRef.current = null
      setRouteView(null)
    }
    setLiveRoundTrip(null)
    setRouteTripError(null)
    setRouteTripLoading([])
  }

  function handleRouteInputChange() {
    clearRouteTripCache(true)
    setOptimalResult(null)
    setBaselineResult(null)
    setError(null)
    setBaselineError(null)
  }

  function roundTripCities(start, finish, repeats) {
    const cities = [start]
    for (let index = 0; index < repeats; index += 1) cities.push(finish, start)
    return cities
  }

  function routeCacheKey(route, repeats) {
    return JSON.stringify([
      String(route.start ?? '').trim().toLocaleLowerCase(),
      String(route.finish ?? '').trim().toLocaleLowerCase(),
      Number(route.starting_range_miles ?? 500),
      repeats,
    ])
  }

  async function selectLiveRouteView(repeats, route = routeParams) {
    routeViewRef.current = repeats
    setRouteView(repeats)
    setRouteTripError(null)
    if (repeats == null) {
      setLiveRoundTrip(null)
      if (!optimalResult && route?.start && route?.finish) {
        handlePlan({ ...route, tripType: 'one_way' })
      }
      return
    }

    setLiveRoundTrip(null)
    const key = routeCacheKey(route, repeats)
    const generation = routeTripGenerationRef.current
    setRouteTripLoading((previous) => previous.includes(repeats) ? previous : [...previous, repeats])
    let pending = routeTripCacheRef.current.get(key)
    if (!pending) {
      const params = {
        cities: roundTripCities(route.start, route.finish, repeats),
        starting_range_miles: Number(route.starting_range_miles ?? 500),
      }
      pending = (async () => {
        const optimal = await planTrip(params)
        const baseline = await planTripBaseline(params)
        return { optimal, baseline, params }
      })()
      routeTripCacheRef.current.set(key, pending)
    }

    try {
      const result = await pending
      if (generation === routeTripGenerationRef.current && routeViewRef.current === repeats) {
        setLiveRoundTrip({ ...result, repeats, id: `live-route-${repeats}` })
      }
    } catch (err) {
      routeTripCacheRef.current.delete(key)
      if (generation === routeTripGenerationRef.current && routeViewRef.current === repeats) {
        setRouteTripError(err.message || 'Could not plan this round trip.')
      }
    } finally {
      if (generation === routeTripGenerationRef.current) {
        setRouteTripLoading((previous) => previous.filter((count) => count !== repeats))
      }
    }
  }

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
      const nextRoute = {
        start: params.start,
        finish: params.finish,
        starting_range_miles: Number(params.starting_range_miles ?? 500),
      }
      if (routeCacheKey(nextRoute, 0) !== routeCacheKey(routeParams, 0)) clearRouteTripCache(true)
      setRouteParams(nextRoute)
      setSeed((previous) => ({ ...previous, ...nextRoute, tripType: 'one_way', auto: false }))

      if (routeViewRef.current != null) {
        selectLiveRouteView(routeViewRef.current, nextRoute)
        return
      }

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

  function handleRepeatsChange(repeats, form) {
    setSeed((previous) => ({
      ...previous,
      start: form.start,
      finish: form.finish,
      starting_range_miles: form.range,
      tripType: 'one_way',
      auto: false,
    }))
    const alreadyPlanned = Boolean(optimalResult) || routeTripCacheRef.current.size > 0
    if (alreadyPlanned) {
      selectLiveRouteView(repeats, routeParams)
      return
    }
    routeViewRef.current = repeats
    setRouteView(repeats)
    setLiveRoundTrip(null)
    setRouteTripError(null)
  }

  function handleTripTypeChange(nextType) {
    setTripType(nextType)
    clearRouteTripCache()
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
    clearRouteTripCache()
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
    const nextType = trip.kind === 'multi_city' ? 'multi_city' : 'one_way'
    const cities = trip.cities ?? []
    const returnsToStart = nextType === 'multi_city' && cities.length > 2 && cities.at(-1) === cities[0]
    const multiStops = nextType === 'multi_city'
      ? cities.slice(1, returnsToStart ? -1 : undefined)
      : undefined
    setSection('find-route')
    setTripType(nextType)
    clearRouteTripCache()
    if (nextType === 'one_way') {
      const route = {
        start: cities[0] ?? '',
        finish: cities[1] ?? '',
        starting_range_miles: trip.starting_range_miles ?? 500,
      }
      setRouteParams(route)
      setSeed({ ...route, tripType: 'one_way', key: Date.now(), auto: false })
      selectLiveRouteView(trip.repeats ?? 1, route)
      return
    }
    setSeed({
      start: cities[0] ?? '',
      finish: '',
      cities,
      multiStops,
      returnToStart: returnsToStart,
      starting_range_miles: trip.starting_range_miles ?? 500,
      tripType: nextType,
      key: Date.now(),
      auto: true,
    })
  }

  function handleViewTestCase(route, meta = { roundTripVariants: [], routes: {} }) {
    setTestDetailRoute(route)
    setTestDetailMeta(meta)
    setTestRouteRepeat(null)
    setSection('test-detail')
  }

  function handleTestRouteView(repeats) {
    setTestRouteRepeat(repeats)
    if (repeats == null) {
      setSection('test-detail')
      return
    }
    const routeRange = Number(testDetailRoute?.starting_range_miles ?? 500)
    const candidates = testDetailMeta.roundTripVariants
      .filter((variant) => Number(variant.repeats) === Number(repeats))
      .sort((left, right) => Math.abs(Number(left.starting_range_miles ?? 500) - routeRange) - Math.abs(Number(right.starting_range_miles ?? 500) - routeRange))
    if (!candidates.length) return
    setTestTripDetail({
      trip: candidates[0],
      variants: testDetailMeta.roundTripVariants,
      routes: testDetailMeta.routes,
      fromRoute: true,
    })
    setSection('test-trip-detail')
  }

  function handleViewTrip({ trip, variants, routes }) {
    setTestTripDetail({ trip, variants, routes, fromRoute: false })
    setSection('test-trip-detail')
  }

  const showOneWayLayout = (section === 'find-route' && tripType === 'one_way' && routeView == null) || section === 'test-detail'
  const showChainedLayout = section === 'test-trip-detail' || (section === 'find-route' && (tripType === 'multi_city' || routeView != null))
  const mapResult = section === 'test-detail' ? testDetailRoute?.optimal ?? null : optimalResult
  const mapBaseline = section === 'test-detail' ? testDetailRoute?.baseline ?? null : baselineResult
  const testDetailSummaryResult = testDetailRoute?.optimal
    ? { ...testDetailRoute.optimal, distance_miles: testDetailRoute.distance_miles }
    : null
  const liveTripPreview = routeView != null
    ? {
        ...(liveRoundTrip?.optimal ?? {}),
        id: liveRoundTrip?.id ?? `live-route-${routeView}`,
        kind: 'round_trip',
        repeats: routeView,
        cities: roundTripCities(seed.start, seed.finish, routeView),
        total_distance_miles: liveRoundTrip?.optimal?.total_distance_miles ?? null,
        starting_range_miles: routeParams.starting_range_miles ?? plannedRangeMiles,
      }
    : tripOptimal ?? tripBaseline ?? {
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
            <TestCaseActionBar
              route={testDetailRoute}
              onBack={() => setSection('tests')}
              onRunLive={handleRunLive}
              tripControls={<RouteTripPills selected={null} onSelect={handleTestRouteView} available={[...new Set(testDetailMeta.roundTripVariants.map((variant) => Number(variant.repeats)))]} disabledNote={NO_STORED_ROUND_TRIPS} />}
            />
          </SummaryPanel>
        ) : (
          <SummaryPanel style={{ width: `${rightPaneWidthPct}%` }} result={optimalResult} baselineResult={baselineResult} baselineLoading={baselineLoading} baselineError={baselineError} splitView={splitView} onToggleSplitView={() => setSplitView((value) => !value)}>
            <SearchCard key={seed.key} initial={seed} autoSubmit={seed.auto} onPlan={handlePlan} loading={loading} error={error} tripType={tripType} onTripTypeChange={handleTripTypeChange} onRouteInputChange={handleRouteInputChange} repeats={routeView} onRepeatsChange={handleRepeatsChange} loadingRepeats={routeTripLoading} />
          </SummaryPanel>
        )}
      </>}

      {showChainedLayout && <ChainedTripView
        key={section === 'test-trip-detail' && testTripDetail.fromRoute ? testTripDetail.trip.id : 'chained-trip-view'}
        trip={section === 'test-trip-detail' ? testTripDetail.trip : liveTripPreview}
        variants={section === 'test-trip-detail' ? testTripDetail.variants : [liveTripPreview]}
        routeMap={section === 'test-trip-detail' ? testTripDetail.routes : undefined}
        optimal={section === 'test-trip-detail' ? null : (routeView != null ? liveRoundTrip?.optimal : tripOptimal)}
        baseline={section === 'test-trip-detail' ? null : (routeView != null ? liveRoundTrip?.baseline : tripBaseline)}
        waiting={section === 'find-route' && (routeView != null ? routeTripLoading.includes(routeView) : tripLoading)}
        legCount={section === 'find-route' && routeView != null ? routeView * 2 : (section === 'find-route' && tripInput?.cities?.length ? tripInput.cities.length - 1 : undefined)}
        error={section === 'find-route' ? (routeView != null ? routeTripError : tripError) : null}
        baselineError={section === 'find-route' ? (routeView != null ? null : tripBaselineError) : null}
        baselineLoading={section === 'find-route' && routeView == null && tripBaselineLoading}
        splitView={splitView}
        onToggleSplitView={() => setSplitView((value) => !value)}
        onDividerMouseDown={onDividerMouseDown}
        style={{ width: `${rightPaneWidthPct}%` }}
        onBack={section === 'test-trip-detail' ? () => (testTripDetail.fromRoute ? handleTestRouteView(null) : setSection('tests')) : undefined}
        onRunLive={section === 'test-trip-detail' ? handleRunLiveTrip : undefined}
        showVariantControls={section === 'test-trip-detail' && !testTripDetail.fromRoute}
        idle={section === 'find-route'}
      >
        {section === 'test-trip-detail' && testTripDetail.fromRoute && <RouteTripPills selected={testRouteRepeat} onSelect={handleTestRouteView} available={[...new Set(testDetailMeta.roundTripVariants.map((variant) => Number(variant.repeats)))]} disabledNote={NO_STORED_ROUND_TRIPS} />}
        {section === 'find-route' && (
          <SearchCard key={seed.key} initial={seed} autoSubmit={seed.auto} onPlan={handlePlan} loading={routeView != null ? routeTripLoading.includes(routeView) : tripLoading} error={null} tripType={tripType} onTripTypeChange={handleTripTypeChange} onRouteInputChange={handleRouteInputChange} repeats={routeView} onRepeatsChange={handleRepeatsChange} loadingRepeats={routeTripLoading} />
        )}
      </ChainedTripView>}

      {section === 'tests' && <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6"><TestsPanel onView={handleViewTestCase} onViewTrip={handleViewTrip} /></main>}
      {section === 'performance' && <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6"><PerformancePanel /></main>}
    </div>
  )
}
