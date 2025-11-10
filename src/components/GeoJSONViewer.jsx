import { useState } from 'react'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

function MapUpdater({ geojson }) {
  const map = useMap()
  
  if (geojson) {
    try {
      const geoJsonLayer = L.geoJSON(geojson)
      const bounds = geoJsonLayer.getBounds()
      if (bounds.isValid()) {
        map.fitBounds(bounds)
      }
    } catch (e) {
      console.error('Error fitting bounds:', e)
    }
  }
  
  return null
}

function GeoJSONViewer() {
  const [geojsonText, setGeojsonText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [error, setError] = useState(null)

  const loadExample = () => {
    const example = {
      "type": "FeatureCollection",
      "features": [
        {
          "type": "Feature",
          "properties": {
            "name": "Central Park"
          },
          "geometry": {
            "type": "Polygon",
            "coordinates": [[
              [-73.9812, 40.7681],
              [-73.9581, 40.7681],
              [-73.9581, 40.8007],
              [-73.9812, 40.8007],
              [-73.9812, 40.7681]
            ]]
          }
        },
        {
          "type": "Feature",
          "properties": {
            "name": "Times Square"
          },
          "geometry": {
            "type": "Point",
            "coordinates": [-73.9855, 40.7580]
          }
        }
      ]
    }
    setGeojsonText(JSON.stringify(example, null, 2))
  }

  const visualizeGeoJSON = () => {
    try {
      setError(null)
      const parsed = JSON.parse(geojsonText)
      setGeojson(parsed)
    } catch (e) {
      setError('Invalid GeoJSON: ' + e.message)
      setGeojson(null)
    }
  }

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
        <button onClick={visualizeGeoJSON} className="btn-primary">
          Visualize on Map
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
            <GeoJSON data={geojson} />
            <MapUpdater geojson={geojson} />
          </MapContainer>
        </div>
      )}

      {geojson && !error && (
        <div className="result-box">
          <h3>GeoJSON Info</h3>
          <div className="result-item">
            <strong>Type:</strong> {geojson.type}
          </div>
          {geojson.features && (
            <div className="result-item">
              <strong>Features:</strong> {geojson.features.length}
            </div>
          )}
          {geojson.geometry && (
            <div className="result-item">
              <strong>Geometry Type:</strong> {geojson.geometry.type}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default GeoJSONViewer
