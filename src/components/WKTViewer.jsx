import { useState } from 'react'
import { MapContainer, TileLayer, Polygon, Polyline, Marker, useMap } from 'react-leaflet'
import wellknown from 'wellknown'
import 'leaflet/dist/leaflet.css'

function MapUpdater({ bounds }) {
  const map = useMap()
  
  if (bounds && bounds.length > 0) {
    try {
      map.fitBounds(bounds)
    } catch (e) {
      console.error('Error fitting bounds:', e)
    }
  }
  
  return null
}

function WKTViewer() {
  const [wktText, setWktText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [error, setError] = useState(null)
  const [bounds, setBounds] = useState(null)

  const loadExample = () => {
    setWktText('POLYGON((-73.9812 40.7681, -73.9581 40.7681, -73.9581 40.8007, -73.9812 40.8007, -73.9812 40.7681))')
  }

  const parseWKT = () => {
    try {
      setError(null)
      const parsed = wellknown.parse(wktText.trim())
      
      if (!parsed) {
        throw new Error('Unable to parse WKT')
      }
      
      setGeojson(parsed)
      
      // Calculate bounds
      const coords = getAllCoordinates(parsed)
      if (coords.length > 0) {
        const lats = coords.map(c => c[1])
        const lngs = coords.map(c => c[0])
        setBounds([
          [Math.min(...lats), Math.min(...lngs)],
          [Math.max(...lats), Math.max(...lngs)]
        ])
      }
    } catch (e) {
      setError('Invalid WKT: ' + e.message)
      setGeojson(null)
      setBounds(null)
    }
  }

  const getAllCoordinates = (geometry) => {
    if (!geometry) return []
    
    switch (geometry.type) {
      case 'Point':
        return [geometry.coordinates]
      case 'LineString':
      case 'MultiPoint':
        return geometry.coordinates
      case 'Polygon':
      case 'MultiLineString':
        return geometry.coordinates.flat()
      case 'MultiPolygon':
        return geometry.coordinates.flat(2)
      default:
        return []
    }
  }

  const renderGeometry = () => {
    if (!geojson) return null

    const coords = geojson.coordinates

    switch (geojson.type) {
      case 'Point':
        return <Marker position={[coords[1], coords[0]]} />
      
      case 'LineString':
        return <Polyline positions={coords.map(c => [c[1], c[0]])} color="blue" />
      
      case 'Polygon':
        return <Polygon positions={coords.map(ring => ring.map(c => [c[1], c[0]]))} />
      
      case 'MultiPoint':
        return coords.map((coord, i) => (
          <Marker key={i} position={[coord[1], coord[0]]} />
        ))
      
      case 'MultiLineString':
        return coords.map((line, i) => (
          <Polyline key={i} positions={line.map(c => [c[1], c[0]])} color="blue" />
        ))
      
      case 'MultiPolygon':
        return coords.map((polygon, i) => (
          <Polygon key={i} positions={polygon.map(ring => ring.map(c => [c[1], c[0]]))} />
        ))
      
      default:
        return null
    }
  }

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
        <button onClick={parseWKT} className="btn-primary">
          Parse & Visualize
        </button>
        <button onClick={loadExample} className="btn-secondary">
          Load Example
        </button>
      </div>

      {error && (
        <div className="error-box">
          {error}
        </div>
      )}

      {geojson && !error && (
        <div className="map-container">
          <MapContainer
            center={[0, 0]}
            zoom={2}
            style={{ height: '500px', width: '100%' }}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {renderGeometry()}
            <MapUpdater bounds={bounds} />
          </MapContainer>
        </div>
      )}

      {geojson && !error && (
        <div className="result-box">
          <h3>WKT Info</h3>
          <div className="result-item">
            <strong>Geometry Type:</strong> {geojson.type}
          </div>
          <div className="result-item">
            <strong>GeoJSON:</strong>
            <pre className="json-display">{JSON.stringify(geojson, null, 2)}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

export default WKTViewer
