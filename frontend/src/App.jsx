import { useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import SearchCard from './components/SearchCard.jsx'
import MapView from './components/MapView.jsx'
import SummaryPanel from './components/SummaryPanel.jsx'
import TestsPanel from './components/TestsPanel.jsx'
import PerformancePanel from './components/PerformancePanel.jsx'
import { planRoute, planRouteBaseline } from './lib/api.js'

const INITIAL = { start: 'Chicago, IL', finish: 'Denver, CO', starting_range_miles: 500 }

export default function App() {
  const [section, setSection] = useState('find-route')
  const [seed, setSeed] = useState({ ...INITIAL, key: 0, auto: false })

  const [optimalResult, setOptimalResult] = useState(null)
  const [baselineResult, setBaselineResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [baselineLoading, setBaselineLoading] = useState(false)
  const [error, setError] = useState(null)
  const [baselineError, setBaselineError] = useState(null)

  async function handlePlan(params) {
    setLoading(true)
    setError(null)
    setBaselineError(null)
    setOptimalResult(null)
    setBaselineResult(null)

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

  function handleRerun(route) {
    setSection('find-route')
    setSeed({
      start: route.start,
      finish: route.finish,
      starting_range_miles: route.starting_range_miles || 500,
      key: Date.now(),
      auto: true,
    })
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas">
      <Sidebar section={section} onSectionChange={setSection} />

      {section === 'find-route' && (
        <>
          <main className="relative min-w-0 flex-1">
            <MapView result={optimalResult} baselineResult={baselineResult} />
          </main>

          <SummaryPanel
            result={optimalResult}
            baselineResult={baselineResult}
            baselineLoading={baselineLoading}
            baselineError={baselineError}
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
        </>
      )}

      {section === 'tests' && (
        <main className="min-w-0 flex-1 overflow-y-auto bg-canvas p-6">
          <TestsPanel onRerun={handleRerun} />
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
