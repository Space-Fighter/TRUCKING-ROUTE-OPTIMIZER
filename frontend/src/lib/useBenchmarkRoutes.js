import { useEffect, useState } from 'react'
import { BENCHMARK_URL } from './api.js'

// Module-level cache: survives component unmount/remount (e.g. switching
// between the Tests and Performance tabs, which conditionally mount/unmount
// their panels). Without this, every tab switch re-fetches the whole
// benchmark file and re-shows a loading spinner, even though the data never
// changes within a session.
let cachedData = null
let cachedError = null
let pendingPromise = null

function loadBenchmarkRoutes() {
  if (cachedData || cachedError) return Promise.resolve()
  if (!pendingPromise) {
    pendingPromise = fetch(BENCHMARK_URL)
      .then((res) => {
        if (!res.ok) throw new Error('not-found')
        return res.json().catch(() => {
          throw new Error('not-found')
        })
      })
      .then((data) => {
        cachedData = Array.isArray(data) ? data : []
      })
      .catch(() => {
        cachedError = 'Benchmark routes haven’t been generated yet.'
        pendingPromise = null // allow a retry on next call if it failed
      })
  }
  return pendingPromise
}

export function useBenchmarkRoutes() {
  const [routes, setRoutes] = useState(cachedData)
  const [error, setError] = useState(cachedError)

  useEffect(() => {
    if (cachedData || cachedError) return // already resolved, nothing to do
    let cancelled = false
    loadBenchmarkRoutes().then(() => {
      if (cancelled) return
      setRoutes(cachedData)
      setError(cachedError)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { routes, error }
}
