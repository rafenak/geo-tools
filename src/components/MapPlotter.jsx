import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Rectangle, Marker, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const pointIcon = L.divIcon({
  className: 'coordinate-map-pin',
  html: '<span></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
})

function formatDms(value, positive, negative) {
  const absolute = Math.abs(value)
  const degrees = Math.floor(absolute)
  const minutesValue = (absolute - degrees) * 60
  const minutes = Math.floor(minutesValue)
  const seconds = ((minutesValue - minutes) * 60).toFixed(3)
  return `${degrees}° ${minutes}' ${seconds}" ${value >= 0 ? positive : negative}`
}

function PointPicker({ onPick }) {
  useMapEvents({
    click: (event) => onPick(event.latlng.lat, event.latlng.lng),
  })
  return null
}

function MapSync({ bounds, center }) {
  const map = useMap()
  const lastKey = useRef(null)

  useEffect(() => {
    const key = JSON.stringify({ bounds, center })
    if (key === lastKey.current || (!bounds && !center)) return
    lastKey.current = key
    map.invalidateSize()
    try {
      if (bounds) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 })
      else map.setView(center, 12)
    } catch (_) {}
  }, [map, bounds, center])

  return null
}

function BBoxPicker({ bounds, onPick }) {
  const map = useMap()
  const startRef = useRef(null)
  const [draftBounds, setDraftBounds] = useState(null)

  useMapEvents({
    mousedown: (event) => {
      startRef.current = event.latlng
      setDraftBounds([[event.latlng.lat, event.latlng.lng], [event.latlng.lat, event.latlng.lng]])
      map.dragging.disable()
    },
    mousemove: (event) => {
      const start = startRef.current
      if (!start) return
      setDraftBounds([
        [Math.min(start.lat, event.latlng.lat), Math.min(start.lng, event.latlng.lng)],
        [Math.max(start.lat, event.latlng.lat), Math.max(start.lng, event.latlng.lng)],
      ])
    },
    mouseup: (event) => {
      const start = startRef.current
      if (!start) return
      const west = Math.min(start.lng, event.latlng.lng)
      const east = Math.max(start.lng, event.latlng.lng)
      const south = Math.min(start.lat, event.latlng.lat)
      const north = Math.max(start.lat, event.latlng.lat)
      startRef.current = null
      map.dragging.enable()
      if (west !== east && south !== north) onPick(west, south, east, north)
    },
  })

  useEffect(() => () => {
    startRef.current = null
    map.dragging.enable()
  }, [map])

  const visibleBounds = draftBounds || bounds
  return visibleBounds
    ? <Rectangle bounds={visibleBounds} pathOptions={{ color: '#22a6d6', weight: 2, fillOpacity: 0.14 }} />
    : null
}

function MapPlotter() {
  const [mode, setMode] = useState('point')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [bboxInput, setBboxInput] = useState('')
  const [minLon, setMinLon] = useState('')
  const [minLat, setMinLat] = useState('')
  const [maxLon, setMaxLon] = useState('')
  const [maxLat, setMaxLat] = useState('')
  const [error, setError] = useState('')

  const point = useMemo(() => {
    const lat = parseFloat(latitude)
    const lon = parseFloat(longitude)
    return isFinite(lat) && isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
      ? [lat, lon]
      : null
  }, [latitude, longitude])

  const bbox = useMemo(() => {
    if ([minLon, minLat, maxLon, maxLat].some((value) => value.trim() === '')) return null
    const values = [minLon, minLat, maxLon, maxLat].map(Number)
    if (!values.every(isFinite)) return null
    const [west, south, east, north] = values
    if (west < -180 || west > 180 || east < -180 || east > 180 || south < -90 || south > 90 || north < -90 || north > 90) return null
    return [[Math.min(south, north), Math.min(west, east)], [Math.max(south, north), Math.max(west, east)]]
  }, [minLon, minLat, maxLon, maxLat])

  const pickPoint = (lat, lon) => {
    setLatitude(lat.toFixed(6))
    setLongitude(lon.toFixed(6))
    setError('')
  }

  const updateMode = (nextMode) => {
    setMode(nextMode)
    setError('')
  }

  const parseBboxInput = (value) => {
    setBboxInput(value)
    const parts = value.split(',').map((item) => item.trim())
    if (parts.length === 4 && parts.every(Boolean)) {
      setMinLon(parts[0])
      setMinLat(parts[1])
      setMaxLon(parts[2])
      setMaxLat(parts[3])
    }
  }

  const clear = () => {
    setLatitude('')
    setLongitude('')
    setBboxInput('')
    setMinLon('')
    setMinLat('')
    setMaxLon('')
    setMaxLat('')
    setError('')
  }

  const plotPoint = () => {
    const lat = parseFloat(latitude)
    const lon = parseFloat(longitude)
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      setError('Enter a valid latitude (-90 to 90) and longitude (-180 to 180).')
      return
    }
    setLatitude(lat.toFixed(6))
    setLongitude(lon.toFixed(6))
    setError('')
  }

  const plotBbox = () => {
    if (!bbox) {
      setError('Enter valid west, south, east, and north coordinates.')
      return
    }
    setError('')
  }

  const pickBbox = (west, south, east, north) => {
    setMinLon(west.toFixed(6))
    setMinLat(south.toFixed(6))
    setMaxLon(east.toFixed(6))
    setMaxLat(north.toFixed(6))
    setError('')
  }

  const hasMapShape = mode === 'point' ? point : bbox

  return (
    <div className="tool-container map-plotter">
      <div className="tool-heading-row">
        <div>
          <h2>Map Plotter</h2>
          <p className="description">Pick a point from the map or plot coordinates and bounding boxes.</p>
        </div>
        <button onClick={clear} className="btn-secondary" type="button">Clear</button>
      </div>

      <div className="plotter-mode-switch" role="tablist" aria-label="Map plot type">
        <button type="button" className={mode === 'point' ? 'active' : ''} onClick={() => updateMode('point')}>Point</button>
        <button type="button" className={mode === 'bbox' ? 'active' : ''} onClick={() => updateMode('bbox')}>BBox</button>
      </div>

      {mode === 'point' ? (
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="plot-latitude">Latitude</label>
            <input id="plot-latitude" type="number" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="-90 to 90" />
          </div>
          <div className="form-group">
            <label htmlFor="plot-longitude">Longitude</label>
            <input id="plot-longitude" type="number" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="-180 to 180" />
          </div>
          <div className="button-group plotter-button-row">
            <button onClick={plotPoint} className="btn-primary" type="button">Plot Point</button>
          </div>
        </div>
      ) : (
        <>
          <div className="form-group plotter-quick-input">
            <label htmlFor="plot-bbox-input">BBox (comma-separated: west, south, east, north)</label>
            <input id="plot-bbox-input" type="text" value={bboxInput} onChange={(event) => parseBboxInput(event.target.value)} placeholder="e.g., -74.05, 40.68, -73.90, 40.88" />
          </div>
          <div className="input-divider">OR</div>
          <div className="form-grid bbox-plotter-grid">
          <div className="form-group"><label htmlFor="plot-min-lon">West / min longitude</label><input id="plot-min-lon" type="number" step="any" value={minLon} onChange={(event) => setMinLon(event.target.value)} placeholder="-180 to 180" /></div>
          <div className="form-group"><label htmlFor="plot-min-lat">South / min latitude</label><input id="plot-min-lat" type="number" step="any" value={minLat} onChange={(event) => setMinLat(event.target.value)} placeholder="-90 to 90" /></div>
          <div className="form-group"><label htmlFor="plot-max-lon">East / max longitude</label><input id="plot-max-lon" type="number" step="any" value={maxLon} onChange={(event) => setMaxLon(event.target.value)} placeholder="-180 to 180" /></div>
          <div className="form-group"><label htmlFor="plot-max-lat">North / max latitude</label><input id="plot-max-lat" type="number" step="any" value={maxLat} onChange={(event) => setMaxLat(event.target.value)} placeholder="-90 to 90" /></div>
          <div className="button-group plotter-button-row"><button onClick={plotBbox} className="btn-primary" type="button">Plot BBox</button></div>
          </div>
        </>
      )}

      {error && <div className="error-box">{error}</div>}

      <div className="map-container map-plotter-map">
        <MapContainer center={[20, 0]} zoom={2} style={{ height: '460px', width: '100%' }}>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {mode === 'point' && <PointPicker onPick={pickPoint} />}
          {hasMapShape && mode === 'point' && <Marker position={point} icon={pointIcon} />}
          {mode === 'bbox' && <BBoxPicker bounds={bbox} onPick={pickBbox} />}
          <MapSync bounds={mode === 'bbox' ? bbox : null} center={mode === 'point' ? point : null} />
        </MapContainer>
      </div>

      <p className="map-plotter-hint">{mode === 'point' ? 'Click anywhere on the map to read its latitude and longitude.' : 'Drag on the map to draw a BBox, or enter west, south, east, and north values.'}</p>
      {point && mode === 'point' && <div className="result-box"><h3>Selected Point</h3><div className="coordinate-display">Latitude: {point[0].toFixed(6)}°<br />Longitude: {point[1].toFixed(6)}°<br />DMS: {formatDms(point[0], 'N', 'S')}<br />{formatDms(point[1], 'E', 'W')}</div><div className="button-group output-actions"><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(`${point[0].toFixed(6)}, ${point[1].toFixed(6)}`)} type="button">Copy decimal</button><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(`${formatDms(point[0], 'N', 'S')} ${formatDms(point[1], 'E', 'W')}`)} type="button">Copy DMS</button></div></div>}
      {bbox && mode === 'bbox' && <div className="result-box"><h3>Plotted BBox</h3><div className="coordinate-display">[{bbox[0][1].toFixed(6)}, {bbox[0][0].toFixed(6)}, {bbox[1][1].toFixed(6)}, {bbox[1][0].toFixed(6)}]</div></div>}
    </div>
  )
}

export default MapPlotter
