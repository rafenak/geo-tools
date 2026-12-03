import { useState, useMemo, useRef, useEffect } from 'react'
import { addShapeLayers, bboxFeature, collectionOf, EMPTY_COLLECTION, fitToBounds, setGeoJSON, useMapLibre, useMapPins } from '../lib/maplibre'

function LatLongToBBox() {
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [distance, setDistance] = useState('')
  const [result, setResult] = useState(null)
  const [quickInput, setQuickInput] = useState('')

  const parseQuickInput = (value) => {
    setQuickInput(value)
    
    // Split by comma and trim whitespace
    const parts = value.split(',').map(s => s.trim()).filter(s => s)
    
    if (parts.length === 3) {
      setLatitude(parts[0])
      setLongitude(parts[1])
      setDistance(parts[2])
    }
  }

  // Live preview — the marker tracks lat/lon as typed; the rectangle appears once a result exists
  // The center is [lng, lat] and bounds are [[west, south], [east, north]], as MapLibre expects
  const centerPoint = useMemo(() => {
    const lat = parseFloat(latitude)
    const lon = parseFloat(longitude)
    return isFinite(lat) && isFinite(lon) ? [lon, lat] : null
  }, [latitude, longitude])

  const rectBounds = useMemo(() => {
    if (!result) return null
    return [
      [result.bbox.minLon, result.bbox.minLat],
      [result.bbox.maxLon, result.bbox.maxLat],
    ]
  }, [result])

  const mapRef = useRef(null)
  const map = useMapLibre(mapRef)
  useMapPins(map, centerPoint ? [centerPoint] : [])

  useEffect(() => {
    if (map) addShapeLayers(map, 'bbox', { color: '#6d6af6', fillOpacity: 0.12 })
  }, [map])

  // Redraw the bbox and move the view when the center or result changes, without recreating the map
  const lastViewKey = useRef(null)
  useEffect(() => {
    if (!map) return
    setGeoJSON(map, 'bbox', rectBounds ? collectionOf([bboxFeature(...rectBounds[0], ...rectBounds[1])]) : EMPTY_COLLECTION)
    const key = JSON.stringify(rectBounds || centerPoint)
    if (!key || key === 'null' || key === lastViewKey.current) return
    lastViewKey.current = key
    if (rectBounds) {
      fitToBounds(map, rectBounds)
    } else {
      map.resize()
      try { map.jumpTo({ center: centerPoint, zoom: 11 }) } catch (_) { /* out-of-range coordinates */ }
    }
  }, [map, rectBounds, centerPoint])

  const convertLatLongToBBox = () => {
    try {
      const lat = parseFloat(latitude)
      const lon = parseFloat(longitude)
      const dist = parseFloat(distance)

      if (isNaN(lat) || isNaN(lon) || isNaN(dist)) {
        alert('Please enter valid numbers')
        return
      }

      // Approximate degrees per kilometer
      // 1 degree latitude ≈ 111 km
      // 1 degree longitude ≈ 111 km * cos(latitude)
      const kmPerDegreeLat = 111.0
      const kmPerDegreeLon = 111.0 * Math.cos(lat * Math.PI / 180)

      const deltaLat = dist / kmPerDegreeLat
      const deltaLon = dist / kmPerDegreeLon

      const bbox = {
        minLon: lon - deltaLon,
        minLat: lat - deltaLat,
        maxLon: lon + deltaLon,
        maxLat: lat + deltaLat
      }

      setResult({
        bbox,
        array: [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat],
        wkt: `POLYGON((${bbox.minLon} ${bbox.minLat}, ${bbox.maxLon} ${bbox.minLat}, ${bbox.maxLon} ${bbox.maxLat}, ${bbox.minLon} ${bbox.maxLat}, ${bbox.minLon} ${bbox.minLat}))`
      })
    } catch (error) {
      alert('Error converting to BBox: ' + error.message)
    }
  }

  const loadExample = () => {
    const exampleValues = '40.7128, -74.0060, 5'
    setQuickInput(exampleValues)
    setLatitude('40.7128')
    setLongitude('-74.0060')
    setDistance('5')
  }

  return (
    <div className="tool-container">
      <h2>Lat/Long to BBox</h2>
      <p className="description">Generate a bounding box from center coordinates and distance</p>

      <div className="form-group" style={{ marginBottom: '1.5rem' }}>
        <label>Quick Input (comma-separated: latitude, longitude, distance)</label>
        <input
          type="text"
          value={quickInput}
          onChange={(e) => parseQuickInput(e.target.value)}
          placeholder="e.g., 40.7128, -74.0060, 5"
          style={{ fontFamily: 'monospace' }}
        />
      </div>

      <div className="input-divider">OR</div>

      <div className="form-grid">
        <div className="form-group">
          <label>Latitude</label>
          <input
            type="number"
            step="any"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
            placeholder="-90 to 90"
          />
        </div>

        <div className="form-group">
          <label>Longitude</label>
          <input
            type="number"
            step="any"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
            placeholder="-180 to 180"
          />
        </div>

        <div className="form-group">
          <label>Distance (km)</label>
          <input
            type="number"
            step="any"
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            placeholder="Distance from center"
          />
        </div>
      </div>

      <div className="button-group">
        <button onClick={convertLatLongToBBox} className="btn-primary">
          Generate BBox
        </button>
        <button onClick={loadExample} className="btn-secondary">
          Load Example
        </button>
      </div>

      {/* Always mounted so the map isn't recreated; shown once lat/lon is valid */}
      <div className="map-container" style={{ display: centerPoint ? 'block' : 'none' }}>
        <div ref={mapRef} style={{ height: '420px', width: '100%' }} />
      </div>

      {result && (
        <div className="result-box">
          <h3>Results</h3>
          <div className="result-item">
            <strong>Bounding Box:</strong>
            <div className="coordinate-display">
              Min Longitude (West): {result.bbox.minLon.toFixed(6)}° <br />
              Min Latitude (South): {result.bbox.minLat.toFixed(6)}° <br />
              Max Longitude (East): {result.bbox.maxLon.toFixed(6)}° <br />
              Max Latitude (North): {result.bbox.maxLat.toFixed(6)}°
            </div>
          </div>
          <div className="result-item">
            <strong>BBox Array:</strong>
            <code>[{result.array.map(v => v.toFixed(6)).join(', ')}]</code>
          </div>
          <div className="result-item">
            <strong>WKT Polygon:</strong>
            <code className="wkt-code">{result.wkt}</code>
          </div>
        </div>
      )}
    </div>
  )
}

export default LatLongToBBox
