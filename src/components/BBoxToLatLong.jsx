import { useState, useMemo, useRef, useEffect } from 'react'
import { MapContainer, TileLayer, Rectangle, Marker, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
})

// Fits/pans the map whenever the parsed bbox changes, without remounting the map
function MapSync({ bounds }) {
  const map = useMap()
  const lastKey = useRef(null)
  useEffect(() => {
    if (!bounds) return
    const key = JSON.stringify(bounds)
    if (key === lastKey.current) return
    lastKey.current = key
    map.invalidateSize()
    try {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 })
    } catch (_) {}
  }, [map, bounds])
  return null
}

function BBoxToLatLong() {
  const [minLon, setMinLon] = useState('')
  const [minLat, setMinLat] = useState('')
  const [maxLon, setMaxLon] = useState('')
  const [maxLat, setMaxLat] = useState('')
  const [result, setResult] = useState(null)
  const [quickInput, setQuickInput] = useState('')

  const parseQuickInput = (value) => {
    setQuickInput(value)
    
    // Split by comma and trim whitespace
    const parts = value.split(',').map(s => s.trim()).filter(s => s)
    
    if (parts.length === 4) {
      setMinLon(parts[0])
      setMinLat(parts[1])
      setMaxLon(parts[2])
      setMaxLat(parts[3])
    }
  }

  // Live preview — recomputed on every keystroke so the map updates as values are entered
  const { rectBounds, centerPoint } = useMemo(() => {
    const a = parseFloat(minLon)
    const b = parseFloat(minLat)
    const c = parseFloat(maxLon)
    const d = parseFloat(maxLat)
    if (![a, b, c, d].every(isFinite)) return { rectBounds: null, centerPoint: null }
    const bounds = [
      [Math.min(b, d), Math.min(a, c)],
      [Math.max(b, d), Math.max(a, c)],
    ]
    const center = [(b + d) / 2, (a + c) / 2]
    return { rectBounds: bounds, centerPoint: center }
  }, [minLon, minLat, maxLon, maxLat])

  const convertBBoxToCenter = () => {
    try {
      const minLonNum = parseFloat(minLon)
      const minLatNum = parseFloat(minLat)
      const maxLonNum = parseFloat(maxLon)
      const maxLatNum = parseFloat(maxLat)

      if (isNaN(minLonNum) || isNaN(minLatNum) || isNaN(maxLonNum) || isNaN(maxLatNum)) {
        alert('Please enter valid numbers')
        return
      }

      const centerLon = (minLonNum + maxLonNum) / 2
      const centerLat = (minLatNum + maxLatNum) / 2
      const width = maxLonNum - minLonNum
      const height = maxLatNum - minLatNum

      setResult({
        center: { longitude: centerLon, latitude: centerLat },
        dimensions: { width, height },
        bbox: [minLonNum, minLatNum, maxLonNum, maxLatNum]
      })
    } catch (error) {
      alert('Error converting BBox: ' + error.message)
    }
  }

  const loadExample = () => {
    const exampleValues = '-74.047285, 40.679548, -73.907005, 40.882214'
    setQuickInput(exampleValues)
    setMinLon('-74.047285')
    setMinLat('40.679548')
    setMaxLon('-73.907005')
    setMaxLat('40.882214')
  }

  return (
    <div className="tool-container">
      <h2>BBox to Lat/Long</h2>
      <p className="description">Convert a bounding box to center coordinates</p>

      <div className="form-group" style={{ marginBottom: '1.5rem' }}>
        <label>Quick Input (comma-separated: minLon, minLat, maxLon, maxLat)</label>
        <input
          type="text"
          value={quickInput}
          onChange={(e) => parseQuickInput(e.target.value)}
          placeholder="e.g., -74.047285, 40.679548, -73.907005, 40.882214"
          style={{ fontFamily: 'monospace' }}
        />
      </div>

      <div className="input-divider">OR</div>

      <div className="form-grid">
        <div className="form-group">
          <label>Min Longitude (West)</label>
          <input
            type="number"
            step="any"
            value={minLon}
            onChange={(e) => setMinLon(e.target.value)}
            placeholder="-180 to 180"
          />
        </div>

        <div className="form-group">
          <label>Min Latitude (South)</label>
          <input
            type="number"
            step="any"
            value={minLat}
            onChange={(e) => setMinLat(e.target.value)}
            placeholder="-90 to 90"
          />
        </div>

        <div className="form-group">
          <label>Max Longitude (East)</label>
          <input
            type="number"
            step="any"
            value={maxLon}
            onChange={(e) => setMaxLon(e.target.value)}
            placeholder="-180 to 180"
          />
        </div>

        <div className="form-group">
          <label>Max Latitude (North)</label>
          <input
            type="number"
            step="any"
            value={maxLat}
            onChange={(e) => setMaxLat(e.target.value)}
            placeholder="-90 to 90"
          />
        </div>
      </div>

      <div className="button-group">
        <button onClick={convertBBoxToCenter} className="btn-primary">
          Convert to Center Point
        </button>
        <button onClick={loadExample} className="btn-secondary">
          Load Example
        </button>
      </div>

      {/* Always mounted — avoids Leaflet remount cost; toggled visible once bbox is valid */}
      <div className="map-container" style={{ display: rectBounds ? 'block' : 'none' }}>
        <MapContainer center={[20, 0]} zoom={2} style={{ height: '420px', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {rectBounds && <Rectangle bounds={rectBounds} pathOptions={{ color: '#6d6af6', weight: 2, fillOpacity: 0.12 }} />}
          {centerPoint && <Marker position={centerPoint} />}
          <MapSync bounds={rectBounds} />
        </MapContainer>
      </div>

      {result && (
        <div className="result-box">
          <h3>Results</h3>
          <div className="result-item">
            <strong>Center Point:</strong>
            <div className="coordinate-display">
              Latitude: {result.center.latitude.toFixed(6)}° <br />
              Longitude: {result.center.longitude.toFixed(6)}°
            </div>
          </div>
          <div className="result-item">
            <strong>BBox Dimensions:</strong>
            <div className="coordinate-display">
              Width: {result.dimensions.width.toFixed(6)}° <br />
              Height: {result.dimensions.height.toFixed(6)}°
            </div>
          </div>
          <div className="result-item">
            <strong>BBox Array:</strong>
            <code>[{result.bbox.join(', ')}]</code>
          </div>
        </div>
      )}
    </div>
  )
}

export default BBoxToLatLong
