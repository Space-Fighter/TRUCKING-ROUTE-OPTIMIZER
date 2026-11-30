const API_BASE =
  import.meta.env.VITE_API_BASE_URL ??
  (import.meta.env.PROD ? 'https://trucking-route-optimizer-api.onrender.com' : '')

export async function planRoute({ start, finish, starting_range_miles }) {
  const res = await fetch(`${API_BASE}/api/route/`, {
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
