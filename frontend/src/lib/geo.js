const EARTH_RADIUS_MILES = 3958.8

function toRad(deg) {
  return (deg * Math.PI) / 180
}

export function haversineMiles([lon1, lat1], [lon2, lat2]) {
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(a))
}

// Splits a [lon, lat] coordinate list into the portion actually reachable
// within maxMiles (interpolating a cut point mid-segment) and the remaining
// portion beyond it, so an infeasible route can be drawn as "how far the
// truck actually got" rather than the full A-to-B geometry.
export function splitRouteAtDistance(coordinates, maxMiles) {
  if (!coordinates || coordinates.length < 2 || maxMiles <= 0) {
    return { reached: [], remaining: coordinates ?? [] }
  }

  let cumulative = 0
  for (let i = 1; i < coordinates.length; i++) {
    const segmentMiles = haversineMiles(coordinates[i - 1], coordinates[i])
    if (cumulative + segmentMiles >= maxMiles) {
      const t = segmentMiles === 0 ? 0 : (maxMiles - cumulative) / segmentMiles
      const [lon1, lat1] = coordinates[i - 1]
      const [lon2, lat2] = coordinates[i]
      const cutPoint = [lon1 + (lon2 - lon1) * t, lat1 + (lat2 - lat1) * t]
      return {
        reached: [...coordinates.slice(0, i), cutPoint],
        remaining: [cutPoint, ...coordinates.slice(i)],
      }
    }
    cumulative += segmentMiles
  }

  return { reached: coordinates, remaining: [] }
}
