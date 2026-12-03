import { useRef, useEffect, useState } from 'react'
import * as shapefile from 'shapefile'
import { addShapeLayers, EMPTY_COLLECTION, fitToBounds, geojsonBounds, setGeoJSON, useMapLibre } from '../lib/maplibre'

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`
}

function ShapefileViewer() {
  const mapContainer = useRef(null)
  const mapRef = useRef(null)
  const fileInputRef = useRef(null)
  const [geojson, setGeojson] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const [status, setStatus] = useState('Upload a .shp file with its matching .dbf file to view data on the map.')
  const [errorMessage, setErrorMessage] = useState('')
  const [fileSummary, setFileSummary] = useState(null)

  const map = useMapLibre(mapContainer)
  // Kept for the zoom buttons and location search
  mapRef.current = map

  useEffect(() => {
    if (map) addShapeLayers(map, 'shapes', { color: '#2563eb', fillOpacity: 0.25 })
  }, [map])

  useEffect(() => {
    if (!map) return
    setGeoJSON(map, 'shapes', geojson ?? EMPTY_COLLECTION)
    if (geojson) fitToBounds(map, geojsonBounds(geojson), { padding: 40, maxZoom: 18 })
  }, [map, geojson])

  const handleFileUpload = async (event) => {
    const files = [...event.target.files]
    const shpFile = files.find((f) => f.name.toLowerCase().endsWith('.shp'))
    const dbfFile = files.find((f) => f.name.toLowerCase().endsWith('.dbf'))

    if (!shpFile || !dbfFile) {
      setErrorMessage('Select both the .shp and .dbf files from the same shapefile set.')
      setStatus('Upload could not start because one of the required files is missing.')
      setFileSummary(null)
      return
    }

    try {
      setIsUploading(true)
      setErrorMessage('')
      setStatus(`Reading ${shpFile.name} and ${dbfFile.name}...`)

      const [shpBuffer, dbfBuffer] = await Promise.all([shpFile.arrayBuffer(), dbfFile.arrayBuffer()])
      const source = await shapefile.open(shpBuffer, dbfBuffer)
      const features = []

      let result
      while (!(result = await source.read()).done) {
        features.push({
          type: 'Feature',
          geometry: result.value.geometry,
          properties: result.value.properties,
        })
      }

      setGeojson({ type: 'FeatureCollection', features })
      setFileSummary({
        shpName: shpFile.name,
        dbfName: dbfFile.name,
        totalSize: shpFile.size + dbfFile.size,
        featureCount: features.length,
      })
      setStatus(`Loaded ${features.length.toLocaleString()} feature${features.length === 1 ? '' : 's'} from the uploaded shapefile.`)
    } catch (error) {
      console.error('Error reading shapefile:', error)
      setErrorMessage('The files could not be read. Check that they belong to the same shapefile and use a supported geometry type.')
      setStatus('Upload failed.')
      setFileSummary(null)
    } finally {
      setIsUploading(false)
    }
  }

  const clearShapefile = () => {
    setGeojson(null)
    setFileSummary(null)
    setErrorMessage('')
    setStatus('Upload a .shp file with its matching .dbf file to view data on the map.')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const searchLocation = async (e) => {
    e.preventDefault()
    const query = e.target.elements.location.value.trim()
    if (!query) return

    try {
      setErrorMessage('')
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`
      )
      const results = await response.json()
      if (results.length > 0) {
        const { lat, lon } = results[0]
        mapRef.current?.flyTo({ center: [parseFloat(lon), parseFloat(lat)], zoom: 12 })
        setStatus(`Moved map to ${query}.`)
      } else {
        setErrorMessage('Location not found. Try a broader place name or nearby city.')
      }
    } catch {
      setErrorMessage('Location search is temporarily unavailable.')
    }
  }

  return (
    <div className="tool-container shp-viewer">
      <h2>Shapefile Viewer</h2>
      <p className="description">Upload a .shp + .dbf pair to visualize shapefile data on a map</p>

      <div className="shp-toolbar">
        {/* Upload panel */}
        <div className="shp-card">
          <p className="shp-card-label">Data Upload</p>
          <h3>Open a shapefile set</h3>
          <p className="shp-helper">Choose the matching .shp and .dbf files. Large files may take a moment to parse.</p>

          <label className="shp-file-picker" htmlFor="shapefile-upload">
            <span>{isUploading ? 'Reading files…' : 'Choose files'}</span>
            <input
              id="shapefile-upload"
              type="file"
              multiple
              accept=".shp,.dbf,.shx,.prj"
              onChange={handleFileUpload}
              ref={fileInputRef}
              disabled={isUploading}
            />
          </label>

          {fileSummary && (
            <div className="shp-summary">
              <span>{fileSummary.shpName}</span>
              <span>{fileSummary.dbfName}</span>
              <span>{formatBytes(fileSummary.totalSize)}</span>
              <span>{fileSummary.featureCount.toLocaleString()} features</span>
            </div>
          )}
        </div>

        {/* Controls panel */}
        <div className="shp-card">
          <p className="shp-card-label">Map Tools</p>
          <h3>Navigate and search</h3>

          <div className="shp-btn-row">
            <button
              type="button"
              className="btn-secondary"
              onClick={clearShapefile}
              disabled={!geojson && !fileSummary}
            >
              Clear
            </button>
            <button type="button" className="btn-secondary" onClick={() => mapRef.current?.zoomIn()}>
              Zoom In
            </button>
            <button type="button" className="btn-secondary" onClick={() => mapRef.current?.zoomOut()}>
              Zoom Out
            </button>
          </div>

          <form onSubmit={searchLocation} className="shp-search-form">
            <input type="text" name="location" placeholder="Search location…" aria-label="Search location" />
            <button type="submit" className="btn-primary">Search</button>
          </form>
        </div>
      </div>

      <div className="shp-status" aria-live="polite">
        <p className="shp-status-text">{status}</p>
        {errorMessage && <p className="shp-error-text">{errorMessage}</p>}
      </div>

      <div className="shp-map-wrapper">
        {isUploading && <div className="shp-map-overlay">Loading shapefile data…</div>}
        <div ref={mapContainer} className="shp-map-canvas" />
      </div>
    </div>
  )
}

export default ShapefileViewer
