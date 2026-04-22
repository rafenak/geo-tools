import { useState, useRef, useEffect } from 'react'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

// Compute bounds by walking coordinates — avoids L.geoJSON() overhead and spread stack-overflow
function computeBounds(geojson) {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity
  const visit = (coord) => {
    const lng = coord[0], lat = coord[1]
    if (!isFinite(lat) || !isFinite(lng)) return
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
  }
  const walkGeom = (g) => {
    if (!g || !g.type) return
    switch (g.type) {
      case 'Point': visit(g.coordinates); break
      case 'LineString': case 'MultiPoint': g.coordinates.forEach(visit); break
      case 'Polygon': case 'MultiLineString': g.coordinates.forEach(r => r.forEach(visit)); break
      case 'MultiPolygon': g.coordinates.forEach(p => p.forEach(r => r.forEach(visit))); break
      case 'GeometryCollection': g.geometries?.forEach(walkGeom); break
      default: break
    }
  }
  if (geojson.type === 'FeatureCollection') geojson.features?.forEach(f => walkGeom(f.geometry))
  else if (geojson.type === 'Feature') walkGeom(geojson.geometry)
  else walkGeom(geojson)
  return isFinite(minLat) ? [[minLat, minLng], [maxLat, maxLng]] : null
}

function MapFitter({ bounds, fitKey }) {
  const map = useMap()
  const lastKey = useRef(null)
  useEffect(() => {
    if (bounds && fitKey !== lastKey.current) {
      lastKey.current = fitKey
      // invalidateSize first so fitBounds uses correct dimensions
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

const EXAMPLE = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Central Park' }, geometry: { type: 'Polygon', coordinates: [[[-73.9812,40.7681],[-73.9581,40.7681],[-73.9581,40.8007],[-73.9812,40.8007],[-73.9812,40.7681]]] } },
    { type: 'Feature', properties: { name: 'Times Square' }, geometry: { type: 'Point', coordinates: [-73.9855, 40.7580] } }
  ]
}

function GeoJSONViewer() {
  const [geojsonText, setGeojsonText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const geojsonKeyRef = useRef(0)

  const loadExample = () => setGeojsonText(JSON.stringify(EXAMPLE, null, 2))

  const visualizeGeoJSON = () => {
    setError(null)
    setLoading(true)
    // Defer heavy work so the loading state paints first
    setTimeout(() => {
      try {
        const parsed = JSON.parse(geojsonText)
        const b = computeBounds(parsed)
        geojsonKeyRef.current += 1
        setGeojson(parsed)
        setBounds(b)
        setFitKey(k => k + 1)
      } catch (e) {
        setError('Invalid GeoJSON: ' + e.message)
        setGeojson(null)
        setBounds(null)
      } finally {
        setLoading(false)
      }
    }, 0)
  }

  const featureCount = geojson?.features?.length ?? null

  return (
    <div className="tool-container">
      <h2>GeoJSON Viewer</h2>
      <p className="description">Paste GeoJSON and visualize it on a map</p>

      <div className="form-group">
        <label>GeoJSON Input</label>
        <textarea
          value={geojsonText}
          onChange={(e) => setGeojsonText(e.target.value)}
          placeholder='{"type": "Feature", "geometry": {...}, "properties": {...}}'
          rows={10}
          className="code-textarea"
        />
      </div>

      <div className="button-group">
        <button onClick={visualizeGeoJSON} className="btn-primary" disabled={loading || !geojsonText.trim()}>
          {loading ? 'Loading…' : 'Visualize on Map'}
        </button>
        <button onClick={loadExample} className="btn-secondary" disabled={loading}>
          Load Example
        </button>
      </div>

      {error && <div className="error-box">{error}</div>}

      {featureCount > 2000 && !error && (
        <div className="warn-box">
          Large dataset ({featureCount.toLocaleString()} features) — map may be slow to render.
        </div>
      )}

      {/* Keep MapContainer always mounted to avoid remount cost */}
      <div className="map-container" style={{ display: geojson && !error ? 'block' : 'none' }}>
        <MapContainer center={[0, 0]} zoom={2} style={{ height: '500px', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {geojson && <GeoJSON key={geojsonKeyRef.current} data={geojson} />}
          <MapFitter bounds={bounds} fitKey={fitKey} />
          <MapInvalidator visible={!!(geojson && !error)} />
        </MapContainer>
      </div>

      {geojson && !error && (
        <div className="result-box">
          <h3>GeoJSON Info</h3>
          <div className="result-item"><strong>Type:</strong> {geojson.type}</div>
          {featureCount !== null && (
            <div className="result-item"><strong>Features:</strong> {featureCount.toLocaleString()}</div>
          )}
          {geojson.geometry && (
            <div className="result-item"><strong>Geometry Type:</strong> {geojson.geometry.type}</div>
          )}
        </div>
      )}
    </div>
  )
}

export default GeoJSONViewer
