import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { Layers } from 'lucide-react'

const ACCENT = '#e08a3e'
const ROUTE_COLOR = '#4285f4'
const BASELINE_COLOR = '#5b7a91'

function pinIcon(color, label) {
  return L.divIcon({
    className: '',
    html: `
      <div style="
        width: 28px; height: 28px; border-radius: 9999px;
        background: ${color}; display:flex; align-items:center; justify-content:center;
        box-shadow: 0 4px 10px rgba(15,23,42,0.35); border: 2px solid white;
        color: white; font-size: 12px; font-weight: 700; font-family: Inter, sans-serif;
      ">${label}</div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  })
}

function stopIcon(index) {
  return L.divIcon({
    className: '',
    html: `
      <div style="
        width: 24px; height: 24px; border-radius: 9999px;
        background: white; display:flex; align-items:center; justify-content:center;
        box-shadow: 0 3px 8px rgba(15,23,42,0.3); border: 2px solid ${ACCENT};
        color: ${ACCENT}; font-size: 11px; font-weight: 700; font-family: Inter, sans-serif;
      ">${index}</div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

function baselineStopIcon(index) {
  return L.divIcon({
    className: '',
    html: `
      <div style="
        width: 22px; height: 22px; transform: rotate(45deg);
        background: white; display:flex; align-items:center; justify-content:center;
        box-shadow: 0 3px 8px rgba(15,23,42,0.3); border: 2px solid ${BASELINE_COLOR};
        color: ${BASELINE_COLOR}; font-size: 10px; font-weight: 700; font-family: Inter, sans-serif;
      "><span style="transform: rotate(-45deg);">${index}</span></div>
    `,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })
}

function FitBounds({ positions }) {
  const map = useMap()
  useEffect(() => {
    if (!positions || positions.length === 0) return
    const bounds = L.latLngBounds(positions)
    map.flyToBounds(bounds, { padding: [60, 60], duration: 1.1, easeLinearity: 0.25 })
  }, [positions, map])
  return null
}

function LayerToggle({ satellite, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="absolute bottom-6 right-3 z-[500] flex items-center gap-2 rounded-xl bg-surface/95 px-3 py-2 text-xs font-semibold text-ink shadow-[0_8px_24px_-6px_rgba(15,23,42,0.25)] ring-1 ring-border backdrop-blur-sm transition hover:bg-surface"
    >
      <Layers className="h-3.5 w-3.5 text-muted" />
      {satellite ? 'Map' : 'Satellite'}
    </button>
  )
}

export default function MapView({ result, baselineResult }) {
  const mapRef = useRef(null)
  const [satellite, setSatellite] = useState(true)

  const routeLatLngs = useMemo(() => {
    if (!result?.route?.coordinates) return []
    return result.route.coordinates.map(([lon, lat]) => [lat, lon])
  }, [result])

  const baselineLatLngs = useMemo(() => {
    if (!baselineResult?.route?.coordinates) return []
    return baselineResult.route.coordinates.map(([lon, lat]) => [lat, lon])
  }, [baselineResult])

  const stops = useMemo(() => result?.fuel_stops?.features ?? [], [result])
  const baselineStops = useMemo(() => baselineResult?.fuel_stops?.features ?? [], [baselineResult])

  const combinedLatLngs = useMemo(
    () => [...routeLatLngs, ...baselineLatLngs],
    [routeLatLngs, baselineLatLngs]
  )

  const startLatLng = routeLatLngs[0]
  const finishLatLng = routeLatLngs[routeLatLngs.length - 1]

  return (
    <MapContainer
      center={[41.85, -97.0]}
      zoom={5}
      ref={mapRef}
      zoomControl={false}
      className="h-full w-full"
    >
      {satellite ? (
        <>
          <TileLayer
            attribution="Tiles &copy; Esri"
            url="https://server.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          />
          <TileLayer url="https://server.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}" />
        </>
      ) : (
        <>
          <TileLayer
            attribution="Tiles &copy; Esri"
            url="https://server.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          />
          <TileLayer url="https://server.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}" />
        </>
      )}

      <LayerToggle satellite={satellite} onToggle={() => setSatellite((s) => !s)} />

      {routeLatLngs.length > 0 && (
        <>
          <Polyline positions={routeLatLngs} pathOptions={{ color: '#ffffff', weight: 8, opacity: satellite ? 0.85 : 0 }} />
          <Polyline positions={routeLatLngs} pathOptions={{ color: ROUTE_COLOR, weight: 5, opacity: 0.9 }} />
          <FitBounds positions={combinedLatLngs} />

          {startLatLng && <Marker position={startLatLng} icon={pinIcon('#10b981', 'A')} />}
          {finishLatLng && <Marker position={finishLatLng} icon={pinIcon(ACCENT, 'B')} />}

          {stops.map((stop, i) => {
            const [lon, lat] = stop.geometry.coordinates
            const p = stop.properties
            return (
              <Marker key={i} position={[lat, lon]} icon={stopIcon(i + 1)}>
                <Popup>
                  <div className="min-w-[180px] font-sans">
                    <p className="text-sm font-semibold text-ink">{p.name}</p>
                    <p className="text-xs text-muted">{p.city}, {p.state}</p>
                    <div className="mt-2 space-y-1 text-xs text-muted">
                      <div className="flex justify-between">
                        <span>Price / gal</span>
                        <span className="font-medium text-ink">${p.price_per_gallon.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Distance into trip</span>
                        <span className="font-medium text-ink">{p.distance_into_trip_miles} mi</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Cost at stop</span>
                        <span className="font-medium text-ink">${p.cost.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                </Popup>
              </Marker>
            )
          })}
        </>
      )}

      {baselineLatLngs.length > 0 && (
        <>
          <Polyline positions={baselineLatLngs} pathOptions={{ color: '#ffffff', weight: 7, opacity: satellite ? 0.7 : 0 }} />
          <Polyline
            positions={baselineLatLngs}
            pathOptions={{ color: BASELINE_COLOR, weight: 4, opacity: 0.85, dashArray: '8 6' }}
          />

          {baselineStops.map((stop, i) => {
            const [lon, lat] = stop.geometry.coordinates
            const p = stop.properties
            return (
              <Marker key={`b-${i}`} position={[lat, lon]} icon={baselineStopIcon(i + 1)}>
                <Popup>
                  <div className="min-w-[180px] font-sans">
                    <p className="text-sm font-semibold text-ink">{p.name} <span className="text-[10px] font-normal text-muted">(baseline)</span></p>
                    <p className="text-xs text-muted">{p.city}, {p.state}</p>
                    <div className="mt-2 space-y-1 text-xs text-muted">
                      <div className="flex justify-between">
                        <span>Price / gal</span>
                        <span className="font-medium text-ink">${p.price_per_gallon.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Distance into trip</span>
                        <span className="font-medium text-ink">{p.distance_into_trip_miles} mi</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Cost at stop</span>
                        <span className="font-medium text-ink">${p.cost.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                </Popup>
              </Marker>
            )
          })}
        </>
      )}
    </MapContainer>
  )
}
