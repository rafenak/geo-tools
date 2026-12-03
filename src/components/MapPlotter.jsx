import { useEffect, useMemo, useRef, useState } from 'react'
import { addShapeLayers, bboxFeature, collectionOf, EMPTY_COLLECTION, fitToBounds, setGeoJSON, useMapEvent, useMapLibre, useMapPins } from '../lib/maplibre'

function formatDms(value, positive, negative) {
  const absolute = Math.abs(value)
  const degrees = Math.floor(absolute)
  const minutesValue = (absolute - degrees) * 60
  const minutes = Math.floor(minutesValue)
  const seconds = ((minutesValue - minutes) * 60).toFixed(3)
  return `${degrees}° ${minutes}' ${seconds}" ${value >= 0 ? positive : negative}`
}

// Bounds in this component are [[south, west], [north, east]]; MapLibre wants [[west, south], [east, north]]
const toLngLatBounds = (bounds) => [[bounds[0][1], bounds[0][0]], [bounds[1][1], bounds[1][0]]]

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

  const mapRef = useRef(null)
  const map = useMapLibre(mapRef)
  const dragStartRef = useRef(null)
  const [draftBounds, setDraftBounds] = useState(null)

  useMapPins(map, mode === 'point' && point ? [[point[1], point[0]]] : [])

  useEffect(() => {
    if (map) addShapeLayers(map, 'plot-bbox', { color: '#22a6d6', fillOpacity: 0.14 })
  }, [map])

  // In BBox mode a drag draws the box, so panning by drag is turned off
  useEffect(() => {
    if (!map) return undefined
    if (mode === 'bbox') map.dragPan.disable()
    else map.dragPan.enable()
    return () => {
      dragStartRef.current = null
      setDraftBounds(null)
      map.dragPan.enable()
    }
  }, [map, mode])

  useMapEvent(map, 'click', (event) => {
    if (mode === 'point') pickPoint(event.lngLat.lat, event.lngLat.lng)
  })
  useMapEvent(map, 'mousedown', (event) => {
    if (mode !== 'bbox') return
    dragStartRef.current = event.lngLat
    setDraftBounds([[event.lngLat.lat, event.lngLat.lng], [event.lngLat.lat, event.lngLat.lng]])
  })
  useMapEvent(map, 'mousemove', (event) => {
    const start = dragStartRef.current
    if (!start) return
    setDraftBounds([
      [Math.min(start.lat, event.lngLat.lat), Math.min(start.lng, event.lngLat.lng)],
      [Math.max(start.lat, event.lngLat.lat), Math.max(start.lng, event.lngLat.lng)],
    ])
  })
  useMapEvent(map, 'mouseup', (event) => {
    const start = dragStartRef.current
    if (!start) return
    dragStartRef.current = null
    setDraftBounds(null)
    const west = Math.min(start.lng, event.lngLat.lng)
    const east = Math.max(start.lng, event.lngLat.lng)
    const south = Math.min(start.lat, event.lngLat.lat)
    const north = Math.max(start.lat, event.lngLat.lat)
    if (west !== east && south !== north) pickBbox(west, south, east, north)
  })

  const visibleBounds = mode === 'bbox' ? draftBounds || bbox : null
  useEffect(() => {
    if (!map) return
    const box = visibleBounds && toLngLatBounds(visibleBounds)
    setGeoJSON(map, 'plot-bbox', box ? collectionOf([bboxFeature(...box[0], ...box[1])]) : EMPTY_COLLECTION)
  }, [map, visibleBounds])

  // Move the view to the plotted point or bbox when it changes (not while a box is being dragged)
  const lastViewKey = useRef(null)
  const viewBounds = mode === 'bbox' ? bbox : null
  const viewCenter = mode === 'point' ? point : null
  useEffect(() => {
    if (!map || draftBounds) return
    const key = JSON.stringify({ viewBounds, viewCenter })
    if (key === lastViewKey.current || (!viewBounds && !viewCenter)) return
    lastViewKey.current = key
    if (viewBounds) {
      fitToBounds(map, toLngLatBounds(viewBounds))
    } else {
      map.resize()
      map.jumpTo({ center: [viewCenter[1], viewCenter[0]], zoom: Math.max(map.getZoom(), 11) })
    }
  }, [map, viewBounds, viewCenter, draftBounds])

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
        <div ref={mapRef} style={{ height: '460px', width: '100%' }} />
      </div>

      <p className="map-plotter-hint">{mode === 'point' ? 'Click anywhere on the map to read its latitude and longitude.' : 'Drag on the map to draw a BBox, or enter west, south, east, and north values.'}</p>
      {point && mode === 'point' && <div className="result-box"><h3>Selected Point</h3><div className="coordinate-display">Latitude: {point[0].toFixed(6)}°<br />Longitude: {point[1].toFixed(6)}°<br />DMS: {formatDms(point[0], 'N', 'S')}<br />{formatDms(point[1], 'E', 'W')}</div><div className="button-group output-actions"><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(`${point[0].toFixed(6)}, ${point[1].toFixed(6)}`)} type="button">Copy decimal</button><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(`${formatDms(point[0], 'N', 'S')} ${formatDms(point[1], 'E', 'W')}`)} type="button">Copy DMS</button></div></div>}
      {bbox && mode === 'bbox' && <div className="result-box"><h3>Plotted BBox</h3><div className="coordinate-display">[{bbox[0][1].toFixed(6)}, {bbox[0][0].toFixed(6)}, {bbox[1][1].toFixed(6)}, {bbox[1][0].toFixed(6)}]</div></div>}
    </div>
  )
}

export default MapPlotter
