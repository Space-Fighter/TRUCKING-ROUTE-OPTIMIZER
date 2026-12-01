import { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { Layers, Columns2, Map as MapIcon } from 'lucide-react'
import { splitRouteAtDistance } from '../lib/geo.js'

const ACCENT = '#e08a3e'
const ROUTE_COLOR = '#4285f4'
const BASELINE_COLOR = '#5b7a91'
const STUCK_COLOR = '#f59e0b'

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

function stuckIcon() {
  return L.divIcon({
    className: '',
    html: `
      <div style="
        width: 22px; height: 22px; border-radius: 9999px;
        background: ${STUCK_COLOR}; display:flex; align-items:center; justify-content:center;
        box-shadow: 0 3px 8px rgba(15,23,42,0.35); border: 2px solid white;
        color: white; font-size: 13px; font-weight: 800; font-family: Inter, sans-serif;
      ">!</div>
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
    let id2
    const id1 = requestAnimationFrame(() => {
      map.invalidateSize()
      id2 = requestAnimationFrame(() => {
        map.invalidateSize()
        const size = map.getSize()
        // Padding is capped relative to the pane's own size so a narrow split-view
        // map doesn't lose most of its width to fixed 60px margins and zoom out
        // far more aggressively than a full-width map would for the same route.
        const padX = Math.min(60, size.x * 0.12)
        const padY = Math.min(60, size.y * 0.12)
        map.flyToBounds(bounds, { padding: [padX, padY], duration: 1.1, easeLinearity: 0.25 })
      })
    })
    return () => {
      cancelAnimationFrame(id1)
      cancelAnimationFrame(id2)
    }
  }, [positions, map])
  return null
}

function InvalidateOnResize() {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer()
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(container)
    return () => ro.disconnect()
  }, [map])
  return null
}

function TileLayers({ satellite }) {
  return satellite ? (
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
  )
}

function stopPopup(p, variant) {
  return (
    <Popup>
      <div className="min-w-[180px] font-sans">
        <p className="text-sm font-semibold text-ink">
          {p.name} {variant === 'baseline' && <span className="text-[10px] font-normal text-muted">(baseline)</span>}
        </p>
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
  )
}

function RouteLayer({ result, satellite, variant, visible = true, startingRangeMiles }) {
  const isBaseline = variant === 'baseline'
  const color = isBaseline ? BASELINE_COLOR : ROUTE_COLOR
  const iconFn = isBaseline ? baselineStopIcon : stopIcon
  const infeasible = result?.feasible === false

  const coordinates = result?.route?.coordinates
  const latlngs = useMemo(() => {
    if (!coordinates) return []
    return coordinates.map(([lon, lat]) => [lat, lon])
  }, [coordinates])

  // When the route couldn't be completed, draw only the portion the truck
  // could actually cover on its starting range as the normal solid line, and
  // the remaining gap to the destination as a thin dashed line — not the
  // full A-to-B geometry as if the trip succeeded.
  const split = useMemo(() => {
    if (!infeasible || !coordinates) return null
    const { reached, remaining } = splitRouteAtDistance(coordinates, startingRangeMiles || 500)
    return {
      reached: reached.map(([lon, lat]) => [lat, lon]),
      remaining: remaining.map(([lon, lat]) => [lat, lon]),
    }
  }, [infeasible, coordinates, startingRangeMiles])

  const stops = useMemo(() => result?.fuel_stops?.features ?? [], [result])

  if (latlngs.length === 0 || !visible) return null

  const startLatLng = latlngs[0]
  const finishLatLng = latlngs[latlngs.length - 1]
  const stuckLatLng = split?.reached?.[split.reached.length - 1]

  return (
    <>
      {split ? (
        <>
          <Polyline
            positions={split.reached}
            pathOptions={{ color: '#ffffff', weight: isBaseline ? 7 : 8, opacity: satellite ? (isBaseline ? 0.7 : 0.85) : 0 }}
          />
          <Polyline
            positions={split.reached}
            pathOptions={
              isBaseline
                ? { color, weight: 4, opacity: 0.95, dashArray: '8 6' }
                : { color, weight: 5, opacity: 0.95 }
            }
          />
          <Polyline
            positions={split.remaining}
            pathOptions={{ color: '#ffffff', weight: 6, opacity: satellite ? 0.55 : 0 }}
          />
          <Polyline positions={split.remaining} pathOptions={{ color, weight: 3, opacity: 0.75, dashArray: '2 8' }} />
        </>
      ) : (
        <>
          <Polyline
            positions={latlngs}
            pathOptions={{ color: '#ffffff', weight: isBaseline ? 7 : 8, opacity: satellite ? (isBaseline ? 0.7 : 0.85) : 0 }}
          />
          <Polyline
            positions={latlngs}
            pathOptions={
              isBaseline
                ? { color, weight: 4, opacity: 0.95, dashArray: '8 6' }
                : { color, weight: 5, opacity: 0.95 }
            }
          />
        </>
      )}

      {startLatLng && <Marker position={startLatLng} icon={pinIcon('#10b981', 'A')} />}
      {finishLatLng && <Marker position={finishLatLng} icon={pinIcon(ACCENT, 'B')} />}
      {stuckLatLng && (
        <Marker position={stuckLatLng} icon={stuckIcon()}>
          <Popup>
            <div className="min-w-[160px] font-sans text-xs text-muted">
              <p className="font-semibold text-ink">Ran out of range here</p>
              <p className="mt-1 leading-relaxed">{result.infeasible_reason || 'Could not reach a fuel stop in range.'}</p>
            </div>
          </Popup>
        </Marker>
      )}

      {stops.map((stop, i) => {
        const [lon, lat] = stop.geometry.coordinates
        return (
          <Marker key={`${variant}-${i}`} position={[lat, lon]} icon={iconFn(i + 1)}>
            {stopPopup(stop.properties, variant)}
          </Marker>
        )
      })}
    </>
  )
}

function MapControls({ satellite, onToggleSatellite, splitView, onToggleSplitView }) {
  return (
    <div className="absolute bottom-6 right-3 z-[500] flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={onToggleSplitView}
        className="flex items-center gap-2 rounded-xl bg-surface/95 px-3 py-2 text-xs font-semibold text-ink shadow-[0_8px_24px_-6px_rgba(15,23,42,0.25)] ring-1 ring-border backdrop-blur-sm transition hover:bg-surface"
      >
        {splitView ? <MapIcon className="h-3.5 w-3.5 text-muted" /> : <Columns2 className="h-3.5 w-3.5 text-muted" />}
        {splitView ? 'Single map' : 'Split view'}
      </button>
      <button
        type="button"
        onClick={onToggleSatellite}
        className="flex items-center gap-2 rounded-xl bg-surface/95 px-3 py-2 text-xs font-semibold text-ink shadow-[0_8px_24px_-6px_rgba(15,23,42,0.25)] ring-1 ring-border backdrop-blur-sm transition hover:bg-surface"
      >
        <Layers className="h-3.5 w-3.5 text-muted" />
        {satellite ? 'Map' : 'Satellite'}
      </button>
    </div>
  )
}

function PaneLabel({ children, colorClass }) {
  return (
    <div className="absolute left-3 top-3 z-[500] flex items-center gap-1.5 rounded-lg bg-surface/95 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-sm ring-1 ring-border backdrop-blur-sm">
      <span className={`h-2 w-2 rounded-full ${colorClass}`} />
      {children}
    </div>
  )
}

// Exclusive — exactly one route shows at a time in single-map mode (picking
// one hides the other), rather than independent show/hide toggles.
function RouteLegend({ activeRoute, onSelect }) {
  return (
    <div className="absolute left-3 top-3 z-[500] flex items-center gap-1 rounded-lg bg-surface/95 p-1 shadow-sm ring-1 ring-border backdrop-blur-sm">
      <button
        type="button"
        onClick={() => onSelect('optimal')}
        className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
          activeRoute === 'optimal' ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink'
        }`}
      >
        <span className="h-2 w-2 rounded-full bg-accent" />
        Optimal
      </button>
      <button
        type="button"
        onClick={() => onSelect('baseline')}
        className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
          activeRoute === 'baseline' ? 'bg-baseline text-on-accent' : 'text-muted hover:text-ink'
        }`}
      >
        <span className="h-2 w-2 rounded-full bg-baseline" />
        Baseline
      </button>
    </div>
  )
}

export default function MapView({ result, baselineResult, splitView, onToggleSplitView, startingRangeMiles }) {
  const [satellite, setSatellite] = useState(true)
  const [activeRoute, setActiveRoute] = useState('optimal')

  const routeLatLngs = useMemo(() => {
    if (!result?.route?.coordinates) return []
    return result.route.coordinates.map(([lon, lat]) => [lat, lon])
  }, [result])

  const baselineLatLngs = useMemo(() => {
    if (!baselineResult?.route?.coordinates) return []
    return baselineResult.route.coordinates.map(([lon, lat]) => [lat, lon])
  }, [baselineResult])

  if (splitView) {
    return (
      <div className="relative flex h-full w-full">
        <div className="relative h-full w-1/2 border-r border-border">
          <PaneLabel colorClass="bg-accent">Optimal</PaneLabel>
          <MapContainer center={[41.85, -97.0]} zoom={5} zoomControl={false} className="h-full w-full">
            <TileLayers satellite={satellite} />
            <RouteLayer result={result} satellite={satellite} variant="optimal" startingRangeMiles={startingRangeMiles} />
            <InvalidateOnResize />
            {routeLatLngs.length > 0 && <FitBounds positions={routeLatLngs} />}
          </MapContainer>
        </div>
        <div className="relative h-full w-1/2">
          <PaneLabel colorClass="bg-baseline">Baseline</PaneLabel>
          <MapContainer center={[41.85, -97.0]} zoom={5} zoomControl={false} className="h-full w-full">
            <TileLayers satellite={satellite} />
            <RouteLayer result={baselineResult} satellite={satellite} variant="baseline" startingRangeMiles={startingRangeMiles} />
            <InvalidateOnResize />
            {baselineLatLngs.length > 0 && <FitBounds positions={baselineLatLngs} />}
          </MapContainer>
        </div>
        <MapControls
          satellite={satellite}
          onToggleSatellite={() => setSatellite((s) => !s)}
          splitView={splitView}
          onToggleSplitView={onToggleSplitView}
        />
      </div>
    )
  }

  const activeLatLngs = activeRoute === 'optimal' ? routeLatLngs : baselineLatLngs

  return (
    <div className="relative h-full w-full">
      <MapContainer center={[41.85, -97.0]} zoom={5} zoomControl={false} className="h-full w-full">
        <TileLayers satellite={satellite} />
        <RouteLayer
          result={result}
          satellite={satellite}
          variant="optimal"
          visible={activeRoute === 'optimal'}
          startingRangeMiles={startingRangeMiles}
        />
        <RouteLayer
          result={baselineResult}
          satellite={satellite}
          variant="baseline"
          visible={activeRoute === 'baseline'}
          startingRangeMiles={startingRangeMiles}
        />
        <InvalidateOnResize />
        {activeLatLngs.length > 0 && <FitBounds positions={activeLatLngs} />}
      </MapContainer>
      {(result || baselineResult) && <RouteLegend activeRoute={activeRoute} onSelect={setActiveRoute} />}
      <MapControls
        satellite={satellite}
        onToggleSatellite={() => setSatellite((s) => !s)}
        splitView={splitView}
        onToggleSplitView={onToggleSplitView}
      />
    </div>
  )
}
