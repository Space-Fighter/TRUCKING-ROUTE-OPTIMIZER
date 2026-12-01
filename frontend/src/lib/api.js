const API_BASE =
  import.meta.env.VITE_API_BASE_URL ??
  (import.meta.env.PROD ? 'https://trucking-route-optimizer-api.onrender.com' : '')

export const BENCHMARK_URL = `${API_BASE}/data/benchmark_routes.json`
export const ROUND_TRIPS_URL = `${API_BASE}/data/benchmark_round_trips.json`

async function postRoute(path, { start, finish, starting_range_miles }) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start,
      finish,
      ...(starting_range_miles ? { starting_range_miles: Number(starting_range_miles) } : {}),
    }),
  })

  const data = await res.json().catch(() => null)

  if (!res.ok) {
    const message = data?.detail || `Request failed with status ${res.status}`
    throw new Error(message)
  }

  return data
}

async function postTrip(path, { cities, starting_range_miles }) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cities,
      ...(starting_range_miles ? { starting_range_miles: Number(starting_range_miles) } : {}),
    }),
  })

  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = data?.detail || `Request failed with status ${res.status}`
    throw new Error(message)
  }
  return data
}

export function planRoute(params) {
  return postRoute('/api/route/', params)
}

export function planRouteBaseline(params) {
  return postRoute('/api/route/baseline/', params)
}

export function planTrip(params) {
  return postTrip('/api/trip/', params)
}

export function planTripBaseline(params) {
  return postTrip('/api/trip/baseline/', params)
}
