import { useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import SearchCard from './components/SearchCard.jsx'
import MapView from './components/MapView.jsx'
import SummaryPanel from './components/SummaryPanel.jsx'
import { planRoute } from './lib/api.js'

const INITIAL = { start: 'Chicago, IL', finish: 'Denver, CO', starting_range_miles: 500 }

export default function App() {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handlePlan(params) {
    setLoading(true)
    setError(null)
    try {
      const data = await planRoute(params)
      setResult(data)
    } catch (err) {
      setError(err.message || 'Something went wrong planning this route.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas">
      <Sidebar />

      <main className="relative min-w-0 flex-1">
        <MapView result={result} />
      </main>

      <SummaryPanel result={result}>
        <SearchCard initial={INITIAL} onPlan={handlePlan} loading={loading} error={error} />
      </SummaryPanel>
    </div>
  )
}
