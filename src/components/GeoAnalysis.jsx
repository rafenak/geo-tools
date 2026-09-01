import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, Polygon, Polyline, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw'
import 'leaflet-draw/dist/leaflet.draw.css'

const pointIcon = L.divIcon({ className: 'coordinate-map-pin', html: '<span></span>', iconSize: [24, 24], iconAnchor: [12, 12] })
const tileUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

function MapClick({ onClick }) {
  useMapEvents({ click: (event) => onClick([event.latlng.lat, event.latlng.lng]) })
  return null
}

function PolygonDrawer({ onChange }) {
  const map = useMap()
  const drawnItems = useRef(null)

  useEffect(() => {
    drawnItems.current = new L.FeatureGroup().addTo(map)
    const drawControl = new L.Control.Draw({
      draw: { polyline: false, rectangle: false, circle: false, circlemarker: false, marker: false, polygon: { allowIntersection: false, showArea: true } },
      edit: { featureGroup: drawnItems.current },
    })
    map.addControl(drawControl)
    const updatePolygon = (event) => {
      const layer = event.layer || event.layers.getLayers()[0]
      if (!layer?.getLatLngs) return
      const ring = layer.getLatLngs()[0].map((point) => [point.lat, point.lng])
      onChange(ring)
    }
    map.on(L.Draw.Event.CREATED, (event) => { drawnItems.current.clearLayers(); drawnItems.current.addLayer(event.layer); updatePolygon(event) })
    map.on(L.Draw.Event.EDITED, updatePolygon)
    return () => { map.off(L.Draw.Event.CREATED); map.off(L.Draw.Event.EDITED, updatePolygon); map.removeControl(drawControl); map.removeLayer(drawnItems.current) }
  }, [map, onChange])

  return null
}

function radians(value) { return value * Math.PI / 180 }
function degrees(value) { return value * 180 / Math.PI }

function distanceBetween(first, second) {
  const earthRadius = 6371.0088
  const dLat = radians(second[0] - first[0])
  const dLon = radians(second[1] - first[1])
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(first[0])) * Math.cos(radians(second[0])) * Math.sin(dLon / 2) ** 2
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function bearingBetween(first, second) {
  const y = Math.sin(radians(second[1] - first[1])) * Math.cos(radians(second[0]))
  const x = Math.cos(radians(first[0])) * Math.sin(radians(second[0])) - Math.sin(radians(first[0])) * Math.cos(radians(second[0])) * Math.cos(radians(second[1] - first[1]))
  return (degrees(Math.atan2(y, x)) + 360) % 360
}

function polygonArea(points) {
  if (points.length < 3) return 0
  const earthRadius = 6371008.8
  let area = 0
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]
    area += radians(next[1] - point[1]) * (2 + Math.sin(radians(point[0])) + Math.sin(radians(next[0])))
  })
  return Math.abs(area * earthRadius * earthRadius / 2)
}

function polygonPerimeter(points) {
  if (points.length < 2) return 0
  return points.reduce((total, point, index) => total + distanceBetween(point, points[(index + 1) % points.length]), 0)
}

function parseCoordinatePair(value) {
  const pair = value.split(',').map(Number)
  return pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180 ? pair : null
}

function coordinatesFromGeoJson(value, coordinates = []) {
  if (!Array.isArray(value)) return coordinates
  if (value.length >= 2 && value.every((item) => typeof item === 'number')) coordinates.push(value)
  else value.forEach((item) => coordinatesFromGeoJson(item, coordinates))
  return coordinates
}

function geoJsonStats(parsed) {
  const features = parsed.type === 'FeatureCollection' ? parsed.features : [parsed]
  const coordinates = features.flatMap((feature) => coordinatesFromGeoJson(feature.geometry?.coordinates))
  if (!coordinates.length) return { features: features.length, geometries: features.filter((feature) => feature.geometry).length, bounds: null }
  const longitudes = coordinates.map((coordinate) => coordinate[0])
  const latitudes = coordinates.map((coordinate) => coordinate[1])
  return { features: features.length, geometries: features.filter((feature) => feature.geometry).length, bounds: [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)] }
}

function formatDms(value, positive, negative) {
  const absolute = Math.abs(value)
  const degreesPart = Math.floor(absolute)
  const minutesValue = (absolute - degreesPart) * 60
  const minutesPart = Math.floor(minutesValue)
  const secondsPart = (minutesValue - minutesPart) * 60
  return `${degreesPart}° ${minutesPart}' ${secondsPart.toFixed(3)}" ${value >= 0 ? positive : negative}`
}

function parseDms(value) {
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:°|d)?\s*(?:(\d+(?:\.\d+)?)\s*(?:'|m)?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|s)?)?\s*([NSEW])?$/i)
  if (!match) return NaN
  const degreesPart = Number(match[1])
  const minutesPart = Number(match[2] || 0)
  const secondsPart = Number(match[3] || 0)
  const direction = (match[4] || '').toUpperCase()
  const result = Math.abs(degreesPart) + minutesPart / 60 + secondsPart / 3600
  return direction === 'S' || direction === 'W' || degreesPart < 0 ? -result : result
}

function GeoAnalysis() {
  const [tool, setTool] = useState('measure')
  const [measureMode, setMeasureMode] = useState('distance')
  const [points, setPoints] = useState([])
  const [typedFirstPoint, setTypedFirstPoint] = useState('40.7128, -74.0060')
  const [typedSecondPoint, setTypedSecondPoint] = useState('40.7580, -73.9855')
  const [dmsLatitude, setDmsLatitude] = useState('40° 42\' 46.08" N')
  const [dmsLongitude, setDmsLongitude] = useState('74° 0\' 21.60" W')
  const [dmsResult, setDmsResult] = useState(null)
  const [geojsonText, setGeojsonText] = useState('')
  const [geojsonOutput, setGeojsonOutput] = useState('')
  const [geojsonMessage, setGeojsonMessage] = useState('')
  const [geojsonStats, setGeojsonStats] = useState(null)
  const fileInputRef = useRef(null)

  const measureResult = useMemo(() => {
    if (measureMode === 'area') return points.length >= 3 ? { area: polygonArea(points), perimeter: polygonPerimeter(points) } : null
    if (points.length < 2) return null
    const first = points[0]
    const second = points[1]
    return { distance: distanceBetween(first, second), bearing: bearingBetween(first, second), midpoint: [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2] }
  }, [measureMode, points])

  const switchTool = (nextTool) => {
    setTool(nextTool)
    setPoints([])
    setGeojsonMessage('')
  }

  const addPoint = (point) => {
    if (measureMode === 'distance' && points.length >= 2) return
    setPoints((current) => [...current, point])
  }

  const useTypedPoints = () => {
    const first = parseCoordinatePair(typedFirstPoint)
    const second = parseCoordinatePair(typedSecondPoint)
    if (!first || !second) return
    setPoints(measureMode === 'distance' ? [first, second] : [first, second])
  }

  const convertDms = () => {
    const latitude = parseDms(dmsLatitude)
    const longitude = parseDms(dmsLongitude)
    if (!isFinite(latitude) || !isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      setDmsResult(null)
      return
    }
    setDmsResult({ latitude, longitude })
  }

  const parseGeoJson = () => {
    try {
      const parsed = JSON.parse(geojsonText)
      if (!parsed || typeof parsed !== 'object' || !['FeatureCollection', 'Feature', 'Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'].includes(parsed.type)) throw new Error('Not a recognized GeoJSON object')
      return parsed.type === 'Feature' || parsed.type === 'FeatureCollection' ? parsed : { type: 'Feature', properties: {}, geometry: parsed }
    } catch (error) {
      setGeojsonMessage(`Invalid GeoJSON: ${error.message}`)
      return null
    }
  }

  const formatGeoJson = (minify) => {
    const parsed = parseGeoJson()
    if (!parsed) return
    setGeojsonOutput(JSON.stringify(parsed, null, minify ? 0 : 2))
    setGeojsonMessage('Valid GeoJSON')
    setGeojsonStats(geoJsonStats(parsed))
  }

  const geoJsonToCsv = () => {
    const parsed = parseGeoJson()
    if (!parsed) return
    const features = parsed.type === 'FeatureCollection' ? parsed.features : [parsed]
    const rows = features.map((feature, index) => ({ index: index + 1, geometry: feature.geometry?.type || '', coordinates: JSON.stringify(feature.geometry?.coordinates ?? ''), ...feature.properties }))
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    const csv = [columns, ...rows.map((row) => columns.map((column) => JSON.stringify(row[column] ?? '')))].map((row) => row.join(',')).join('\n')
    setGeojsonOutput(csv)
    setGeojsonMessage('CSV created')
    setGeojsonStats(geoJsonStats(parsed))
  }

  const mergeFiles = async (event) => {
    const files = [...event.target.files]
    try {
      const collections = await Promise.all(files.map(async (file) => JSON.parse(await file.text())))
      const features = collections.flatMap((item) => item.type === 'FeatureCollection' ? item.features : item.type === 'Feature' ? [item] : [])
      setGeojsonOutput(JSON.stringify({ type: 'FeatureCollection', features }, null, 2))
      setGeojsonMessage(`${features.length} features merged`)
      setGeojsonStats(geoJsonStats({ type: 'FeatureCollection', features }))
    } catch (error) {
      setGeojsonMessage(`Could not merge files: ${error.message}`)
    }
    event.target.value = ''
  }

  const copyOutput = async () => {
    if (geojsonOutput) await navigator.clipboard.writeText(geojsonOutput)
  }

  const downloadOutput = () => {
    if (!geojsonOutput) return
    const isCsv = geojsonOutput.trimStart().startsWith('index,')
    const blob = new Blob([geojsonOutput], { type: isCsv ? 'text/csv' : 'application/geo+json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = isCsv ? 'geojson-export.csv' : 'geojson-output.geojson'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <div className="tool-container geo-analysis">
      <h2>Geospatial Analysis</h2>
      <p className="description">Measure geometry, convert coordinates, and prepare GeoJSON.</p>

      <div className="analysis-tabs" role="tablist" aria-label="Geospatial analysis tools">
        <button className={tool === 'measure' ? 'active' : ''} onClick={() => switchTool('measure')} type="button">Measure</button>
        <button className={tool === 'dms' ? 'active' : ''} onClick={() => switchTool('dms')} type="button">DMS Converter</button>
        <button className={tool === 'geojson' ? 'active' : ''} onClick={() => switchTool('geojson')} type="button">GeoJSON Toolkit</button>
      </div>

      {tool === 'measure' && (
        <>
          <div className="analysis-subtabs">
            <button className={measureMode === 'distance' ? 'active' : ''} onClick={() => { setMeasureMode('distance'); setPoints([]) }} type="button">Distance &amp; Bearing</button>
            <button className={measureMode === 'area' ? 'active' : ''} onClick={() => { setMeasureMode('area'); setPoints([]) }} type="button">Area &amp; Perimeter</button>
          </div>
          <p className="analysis-instruction">{measureMode === 'distance' ? 'Click two locations on the map.' : 'Click at least three locations to outline an area.'}</p>
          {measureMode === 'distance' && <div className="form-grid analysis-coordinate-inputs"><div className="form-group"><label htmlFor="measure-first-point">Point A (lat, lon)</label><input id="measure-first-point" value={typedFirstPoint} onChange={(event) => setTypedFirstPoint(event.target.value)} /></div><div className="form-group"><label htmlFor="measure-second-point">Point B (lat, lon)</label><input id="measure-second-point" value={typedSecondPoint} onChange={(event) => setTypedSecondPoint(event.target.value)} /></div><button className="btn-secondary" onClick={useTypedPoints} type="button">Plot typed points</button></div>}
          <div className="analysis-map"><MapContainer center={[40.7128, -74.006]} zoom={10} style={{ height: '420px', width: '100%' }}><TileLayer attribution={attribution} url={tileUrl} />{measureMode === 'distance' ? <MapClick onClick={addPoint} /> : <PolygonDrawer onChange={setPoints} />}{points.map((point, index) => <Marker key={`${point.join('-')}-${index}`} position={point} icon={pointIcon} />)}{measureMode === 'area' && points.length >= 3 && <Polygon positions={points} pathOptions={{ color: '#0b8f87', fillOpacity: 0.2 }} />}{measureMode === 'distance' && points.length === 2 && <Polyline positions={points} pathOptions={{ color: '#2563eb', weight: 4 }} />}</MapContainer></div>
          <div className="button-group"><button className="btn-secondary" onClick={() => setPoints([])} type="button">Clear points</button></div>
          {measureResult && <div className="result-box"><h3>{measureMode === 'distance' ? 'Measurement' : 'Area & Perimeter'}</h3>{measureMode === 'distance' ? <div className="coordinate-display">Distance: {measureResult.distance.toFixed(3)} km<br />Bearing: {measureResult.bearing.toFixed(2)}°<br />Midpoint: {measureResult.midpoint[0].toFixed(6)}, {measureResult.midpoint[1].toFixed(6)}</div> : <div className="coordinate-display">Area: {(measureResult.area / 1000000).toFixed(4)} km²<br />Area: {measureResult.area.toFixed(2)} m²<br />Perimeter: {measureResult.perimeter.toFixed(3)} km</div>}</div>}
        </>
      )}

      {tool === 'dms' && <div className="analysis-panel"><div className="form-grid"><div className="form-group"><label htmlFor="dms-latitude">Latitude (DMS or decimal)</label><input id="dms-latitude" value={dmsLatitude} onChange={(event) => setDmsLatitude(event.target.value)} /></div><div className="form-group"><label htmlFor="dms-longitude">Longitude (DMS or decimal)</label><input id="dms-longitude" value={dmsLongitude} onChange={(event) => setDmsLongitude(event.target.value)} /></div></div><div className="button-group"><button className="btn-primary" onClick={convertDms} type="button">Convert</button></div>{dmsResult && <div className="result-box"><h3>Coordinate conversion</h3><div className="coordinate-display">Decimal: {dmsResult.latitude.toFixed(8)}, {dmsResult.longitude.toFixed(8)}<br />DMS: {formatDms(dmsResult.latitude, 'N', 'S')}<br />{formatDms(dmsResult.longitude, 'E', 'W')}</div></div>}</div>}

      {tool === 'geojson' && <div className="analysis-panel"><div className="form-group"><label htmlFor="geojson-tool-input">GeoJSON input</label><textarea id="geojson-tool-input" rows="13" value={geojsonText} onChange={(event) => setGeojsonText(event.target.value)} placeholder='Paste a Feature, FeatureCollection, or geometry' /></div><div className="button-group"><button className="btn-primary" onClick={() => formatGeoJson(false)} type="button">Validate &amp; Format</button><button className="btn-secondary" onClick={() => formatGeoJson(true)} type="button">Minify</button><button className="btn-secondary" onClick={geoJsonToCsv} type="button">To CSV</button><button className="btn-secondary" onClick={() => fileInputRef.current?.click()} type="button">Merge files</button><input ref={fileInputRef} type="file" accept=".json,.geojson,application/json,application/geo+json" multiple onChange={mergeFiles} hidden /></div>{geojsonMessage && <div className={geojsonMessage.startsWith('Invalid') || geojsonMessage.startsWith('Could') ? 'error-box' : 'success-box'}>{geojsonMessage}</div>}{geojsonStats && <div className="analysis-stats"><strong>{geojsonStats.features}</strong> features <span>·</span> <strong>{geojsonStats.geometries}</strong> geometries {geojsonStats.bounds && <><span>·</span> bounds: {geojsonStats.bounds.map((value) => value.toFixed(6)).join(', ')}</>}</div>}{geojsonOutput && <><div className="button-group output-actions"><button className="btn-secondary" onClick={copyOutput} type="button">Copy output</button><button className="btn-secondary" onClick={downloadOutput} type="button">Download output</button></div><div className="form-group"><label htmlFor="geojson-tool-output">Output</label><textarea id="geojson-tool-output" rows="13" value={geojsonOutput} readOnly /></div></>}</div>}
    </div>
  )
}

export default GeoAnalysis
