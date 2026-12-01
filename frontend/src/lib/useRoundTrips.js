import { useEffect, useState } from 'react'
import { ROUND_TRIPS_URL } from './api.js'

let cachedData = null
let cachedError = null
let pendingPromise = null

function loadRoundTrips() {
  if (cachedData || cachedError) return Promise.resolve()
  if (!pendingPromise) {
    pendingPromise = fetch(ROUND_TRIPS_URL)
      .then((res) => {
        if (!res.ok) throw new Error('not-found')
        return res.json()
      })
      .then((data) => {
        cachedData = data
      })
      .catch(() => {
        cachedError = 'Round-trip benchmark data could not be loaded.'
        pendingPromise = null
      })
  }
  return pendingPromise
}

export function useRoundTrips() {
  const [data, setData] = useState(cachedData)
  const [error, setError] = useState(cachedError)

  useEffect(() => {
    if (cachedData || cachedError) return
    let cancelled = false
    loadRoundTrips().then(() => {
      if (cancelled) return
      setData(cachedData)
      setError(cachedError)
    })
    return () => { cancelled = true }
  }, [])

  return { data, error }
}
