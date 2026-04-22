import { useState, useRef, useEffect, useMemo } from 'react'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'
import wellknown from 'wellknown'
import 'leaflet/dist/leaflet.css'

// Safe bounds via a loop — spread operator stack-overflows on large arrays
function computeBoundsFromGeom(geometry) {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity
  const visit = (coord) => {
    const lng = coord[0], lat = coord[1]
    if (!isFinite(lat) || !isFinite(lng)) return
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
  }
  switch (geometry.type) {
    case 'Point': visit(geometry.coordinates); break
    case 'LineString': case 'MultiPoint': geometry.coordinates.forEach(visit); break
    case 'Polygon': case 'MultiLineString': geometry.coordinates.forEach(r => r.forEach(visit)); break
    case 'MultiPolygon': geometry.coordinates.forEach(p => p.forEach(r => r.forEach(visit))); break
    default: break
  }
  return isFinite(minLat) ? [[minLat, minLng], [maxLat, maxLng]] : null
}

function MapFitter({ bounds, fitKey }) {
  const map = useMap()
  const lastKey = useRef(null)
  useEffect(() => {
    if (bounds && fitKey !== lastKey.current) {
      lastKey.current = fitKey
      map.invalidateSize()
      try { map.fitBounds(bounds, { padding: [20, 20] }) } catch (_) {}
    }
  }, [map, bounds, fitKey])
  return null
}

function MapInvalidator({ visible }) {
  const map = useMap()
  useEffect(() => {
    if (visible) {
      const id = setTimeout(() => map.invalidateSize(), 10)
      return () => clearTimeout(id)
    }
  }, [map, visible])
  return null
}

function WKTViewer() {
  const [wktText, setWktText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const geojsonKeyRef = useRef(0)

  const loadExample = () =>
    setWktText('POLYGON((-73.9812 40.7681, -73.9581 40.7681, -73.9581 40.8007, -73.9812 40.8007, -73.9812 40.7681))')

  const parseWKT = () => {
    setError(null)
    setLoading(true)
    // Defer so the loading state renders before the main-thread parse begins
    setTimeout(() => {
      try {
        const parsed = wellknown.parse(wktText.trim())
        if (!parsed) throw new Error('Unable to parse WKT')
        const b = computeBoundsFromGeom(parsed)
        geojsonKeyRef.current += 1
        setGeojson(parsed)
        setBounds(b)
        setFitKey(k => k + 1)
      } catch (e) {
        setError('Invalid WKT: ' + e.message)
        setGeojson(null)
        setBounds(null)
      } finally {
        setLoading(false)
      }
    }, 0)
  }

  // Wrap geometry in a Feature so <GeoJSON> handles all types — avoids per-feature React components
  const featureData = useMemo(() =>
    geojson ? { type: 'Feature', geometry: geojson, properties: {} } : null,
    [geojson]
  )

  // Defer large stringify so it doesn't block the render cycle
  const [jsonStr, setJsonStr] = useState('')
  useEffect(() => {
    if (!geojson) { setJsonStr(''); return }
    const id = setTimeout(() => setJsonStr(JSON.stringify(geojson, null, 2)), 0)
    return () => clearTimeout(id)
  }, [geojson])

  return (
    <div className="tool-container">
      <h2>WKT Viewer</h2>
      <p className="description">Parse and visualize Well-Known Text (WKT) geometries</p>

      <div className="form-group">
        <label>WKT Input</label>
        <textarea
          value={wktText}
          onChange={(e) => setWktText(e.target.value)}
          placeholder="POINT(-73.9855 40.7580) or POLYGON(...)"
          rows={6}
          className="code-textarea"
        />
      </div>

      <div className="button-group">
        <button onClick={parseWKT} className="btn-primary" disabled={loading || !wktText.trim()}>
          {loading ? 'Parsing…' : 'Parse & Visualize'}
        </button>
        <button onClick={loadExample} className="btn-secondary" disabled={loading}>
          Load Example
        </button>
      </div>

      {error && <div className="error-box">{error}</div>}

      {/* Always mounted — avoids Leaflet remount cost */}
      <div className="map-container" style={{ display: geojson && !error ? 'block' : 'none' }}>
        <MapContainer center={[0, 0]} zoom={2} style={{ height: '500px', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {featureData && <GeoJSON key={geojsonKeyRef.current} data={featureData} />}
          <MapFitter bounds={bounds} fitKey={fitKey} />
          <MapInvalidator visible={!!(geojson && !error)} />
        </MapContainer>
      </div>

      {geojson && !error && (
        <div className="result-box">
          <h3>WKT Info</h3>
          <div className="result-item">
            <strong>Geometry Type:</strong> {geojson.type}
          </div>
          <div className="result-item">
            <strong>GeoJSON:</strong>
            <pre className="json-display">{jsonStr || '…'}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

export default WKTViewer
