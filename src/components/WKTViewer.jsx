import { useState, useRef, useEffect, useMemo } from 'react'
import wellknown from 'wellknown'
import { addShapeLayers, EMPTY_COLLECTION, fitToBounds, geojsonBounds, setGeoJSON, useMapLibre } from '../lib/maplibre'

function WKTViewer() {
  const [wktText, setWktText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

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
        const b = geojsonBounds(parsed)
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

  const featureData = useMemo(() =>
    geojson ? { type: 'Feature', geometry: geojson, properties: {} } : null,
    [geojson]
  )

  const mapRef = useRef(null)
  const map = useMapLibre(mapRef)

  useEffect(() => {
    if (map) addShapeLayers(map, 'wkt', { color: '#3388ff', width: 3, fillOpacity: 0.2 })
  }, [map])

  useEffect(() => {
    if (map) setGeoJSON(map, 'wkt', featureData ?? EMPTY_COLLECTION)
  }, [map, featureData])

  // Fit once per parse, after the map container has been shown
  const lastFitKey = useRef(null)
  useEffect(() => {
    if (!map || !bounds || fitKey === lastFitKey.current) return
    lastFitKey.current = fitKey
    fitToBounds(map, bounds, { padding: 20, maxZoom: 17 })
  }, [map, bounds, fitKey])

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

      {/* Always mounted so the map isn't recreated */}
      <div className="map-container" style={{ display: geojson && !error ? 'block' : 'none' }}>
        <div ref={mapRef} style={{ height: '500px', width: '100%' }} />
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
