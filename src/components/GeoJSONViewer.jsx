import { memo, useMemo, useRef, useState, useEffect, useCallback, useDeferredValue } from 'react'
import {
  TerraDraw,
  TerraDrawCircleMode,
  TerraDrawLineStringMode,
  TerraDrawModeUndoRedo,
  TerraDrawPointMode,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawSelectMode,
} from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'
import JsonEditor from './JsonEditor'
import {
  collectionOf,
  EMPTY_COLLECTION,
  fitToBounds,
  geojsonBounds,
  maplibregl,
  setBasemap,
  setGeoJSON,
  useMapEvent,
  useMapLibre,
} from '../lib/maplibre'

// Consistent color per geometry type — used by the feature list, table, and map styling
const GEOMETRY_COLORS = {
  Point: '#e07a3f',
  MultiPoint: '#e07a3f',
  LineString: '#22a6d6',
  MultiLineString: '#22a6d6',
  Polygon: '#5651e0',
  MultiPolygon: '#5651e0',
  GeometryCollection: '#8a8fa3',
}

const MAP_FEATURE_COLOR = '#0b8f87'
const MAP_SELECTED_COLOR = '#7c3aed'
const FEATURE_ROW_HEIGHT = 44
const MAX_MAP_LABELS = 300
const INTERNAL_INDEX_KEY = '__geoioIndex'
const TABLE_ROW_HEIGHT = 35
const VIRTUAL_LIST_OVERSCAN = 8

const BASEMAPS = {
  osm: {
    label: 'Streets',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxzoom: 19,
  },
  satellite: {
    label: 'Satellite',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
    maxzoom: 19,
  },
  terrain: {
    label: 'Terrain',
    tiles: [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    maxzoom: 17,
  },
  light: {
    label: 'Light',
    tiles: ['https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxzoom: 20,
  },
  dark: {
    label: 'Dark',
    tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxzoom: 20,
  },
}

function featureStrokeColor(feature) {
  const stroke = feature?.properties?.stroke
  if (typeof stroke !== 'string') return MAP_FEATURE_COLOR

  const normalized = stroke.trim()
  return /^#[0-9a-f]{3,8}$/i.test(normalized) || /^(rgb|hsl)a?\(/i.test(normalized)
    ? normalized
    : MAP_FEATURE_COLOR
}

function geometryColor(type) {
  return GEOMETRY_COLORS[type] || '#8a8fa3'
}

// ── Labels ─────────────────────────────────────────────────────
// Where to place a feature's label: the point itself, the middle vertex of a line,
// or the bounding-box center of a polygon. Returns [lng, lat] or null.
function labelAnchor(geometry) {
  if (!geometry?.coordinates && geometry?.type !== 'GeometryCollection') return null
  const c = geometry.coordinates
  const middle = (line) => (Array.isArray(line) && line.length ? line[Math.floor(line.length / 2)] : null)
  const ringCenter = (ring) => {
    if (!Array.isArray(ring) || !ring.length) return null
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    ring.forEach(([x, y]) => {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    })
    return [(minX + maxX) / 2, (minY + maxY) / 2]
  }
  let point = null
  switch (geometry.type) {
    case 'Point': point = c; break
    case 'MultiPoint': point = c?.[0]; break
    case 'LineString': point = middle(c); break
    case 'MultiLineString': {
      const longest = (c || []).reduce((best, line) => (line.length > (best?.length ?? 0) ? line : best), null)
      point = middle(longest)
      break
    }
    case 'Polygon': point = ringCenter(c?.[0]); break
    case 'MultiPolygon': point = ringCenter(c?.[0]?.[0]); break
    case 'GeometryCollection': return labelAnchor(geometry.geometries?.[0])
    default: return null
  }
  if (!Array.isArray(point) || !isFinite(point[0]) || !isFinite(point[1])) return null
  return [point[0], point[1]]
}

function formatPropertyValue(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// Renders text labels for features inside the current view. Labels are re-built on
// every pan/zoom and capped so very large files stay responsive.
function useMapLabels(map, labels) {
  useEffect(() => {
    if (!map || !labels.length) return undefined
    let markers = []
    const clear = () => {
      markers.forEach((marker) => marker.remove())
      markers = []
    }

    const render = () => {
      clear()
      const view = map.getBounds()
      const padLng = (view.getEast() - view.getWest()) * 0.1
      const padLat = (view.getNorth() - view.getSouth()) * 0.1
      const west = view.getWest() - padLng, east = view.getEast() + padLng
      const south = view.getSouth() - padLat, north = view.getNorth() + padLat
      const placed = []
      for (const label of labels) {
        const [lng, lat] = label.lngLat
        if (lng < west || lng > east || lat < south || lat > north) continue
        if (placed.length >= MAX_MAP_LABELS) break
        // Skip labels that would overlap one already drawn; zooming in reveals them
        const p = map.project(label.lngLat)
        const halfW = label.text.length * 3.4 + 8
        const box = { x1: p.x - halfW, x2: p.x + halfW, y1: p.y - 10, y2: p.y + 10 }
        if (placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) continue
        placed.push(box)
        const element = document.createElement('div')
        element.className = 'geoio-map-label'
        const text = document.createElement('span')
        text.textContent = label.text
        element.appendChild(text)
        markers.push(new maplibregl.Marker({ element, anchor: 'top-left' }).setLngLat(label.lngLat).addTo(map))
      }
    }

    render()
    map.on('moveend', render)
    return () => {
      map.off('moveend', render)
      clear()
    }
  }, [map, labels])
}

// ── Feature popup ──────────────────────────────────────────────
function haversineKm([lng1, lat1], [lng2, lat2]) {
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function lineLengthKm(line) {
  let total = 0
  for (let i = 1; i < line.length; i += 1) total += haversineKm(line[i - 1], line[i])
  return total
}

function geometryStats(geometry) {
  const c = geometry?.coordinates
  switch (geometry?.type) {
    case 'LineString':
      return { vertices: c.length, lengthKm: lineLengthKm(c) }
    case 'MultiLineString':
      return { vertices: c.reduce((n, l) => n + l.length, 0), lengthKm: c.reduce((n, l) => n + lineLengthKm(l), 0) }
    case 'Polygon':
      return { vertices: c.reduce((n, r) => n + r.length, 0) }
    case 'MultiPolygon':
      return { vertices: c.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0) }
    case 'MultiPoint':
      return { vertices: c.length }
    default:
      return {}
  }
}

function formatLength(km) {
  if (km < 1) return `${Math.round(km * 1000).toLocaleString()} m`
  return `${km.toLocaleString(undefined, { maximumFractionDigits: 2 })} km`
}

function stripInternal(feature) {
  if (!feature) return feature
  const { [INTERNAL_INDEX_KEY]: _omit, ...properties } = feature.properties ?? {}
  return { ...feature, properties }
}

const COLOR_KEY = /^(stroke|fill|marker-color|color)$/i
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i

// Docked panel at the bottom of the map that shows the selected feature (like geojson.io's
// Feature Editor). React renders all values as text, so imported data can't inject HTML.
const FeaturePanel = memo(function FeaturePanel({ feature, index, total, title, onClose, onStep, onZoom }) {
  const [tab, setTab] = useState('properties')
  const [filter, setFilter] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const [copied, setCopied] = useState(false)

  const properties = useMemo(
    () => Object.entries(feature?.properties ?? {}).filter(([key]) => key !== INTERNAL_INDEX_KEY),
    [feature],
  )
  const stats = useMemo(() => geometryStats(feature?.geometry), [feature])
  const shownProperties = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return properties
    return properties.filter(([key, value]) => `${key} ${formatPropertyValue(value)}`.toLowerCase().includes(q))
  }, [properties, filter])
  const featureJson = useMemo(
    () => (tab === 'geojson' ? JSON.stringify(stripInternal(feature), null, 2) : ''),
    [tab, feature],
  )

  useEffect(() => { setCopied(false) }, [feature])

  const copyFeature = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(stripInternal(feature), null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (_) { /* clipboard blocked: ignore */ }
  }

  const meta = [feature?.geometry?.type ?? 'Unknown']
  if (stats.vertices) meta.push(`${stats.vertices.toLocaleString()} points`)
  if (stats.lengthKm !== undefined) meta.push(formatLength(stats.lengthKm))

  return (
    <section className={`geoio-feature-panel ${collapsed ? 'is-collapsed' : ''}`} aria-label="Selected feature">
      <header className="geoio-fp-header">
        <div className="geoio-fp-nav">
          <button onClick={() => onStep(-1)} disabled={index <= 0} title="Previous feature (↑)" aria-label="Previous feature">‹</button>
          <span>{(index + 1).toLocaleString()} / {total.toLocaleString()}</span>
          <button onClick={() => onStep(1)} disabled={index >= total - 1} title="Next feature (↓)" aria-label="Next feature">›</button>
        </div>
        <div className="geoio-fp-title">
          <strong title={title}>{title}</strong>
          <span>{meta.join(' · ')}</span>
        </div>
        <div className="geoio-fp-actions">
          <button onClick={onZoom} title="Zoom to feature">Zoom to</button>
          <button onClick={copyFeature} title="Copy this feature as GeoJSON">{copied ? 'Copied' : 'Copy'}</button>
          <button onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand panel' : 'Collapse panel'} title={collapsed ? 'Expand' : 'Collapse'}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={collapsed ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
            </svg>
          </button>
          <button onClick={onClose} aria-label="Close panel" title="Close (Esc)">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </header>

      {!collapsed && (
        <>
          <div className="geoio-fp-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'properties'} className={tab === 'properties' ? 'active' : ''} onClick={() => setTab('properties')}>
              Properties <em>{properties.length}</em>
            </button>
            <button role="tab" aria-selected={tab === 'geojson'} className={tab === 'geojson' ? 'active' : ''} onClick={() => setTab('geojson')}>
              GeoJSON
            </button>
            {tab === 'properties' && properties.length > 6 && (
              <input
                className="geoio-fp-filter"
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter properties"
                aria-label="Filter properties"
              />
            )}
          </div>

          <div className="geoio-fp-body">
            {tab === 'properties' ? (
              properties.length === 0 ? (
                <p className="geoio-fp-empty">This feature has no properties.</p>
              ) : (
                <table className="geoio-fp-table">
                  <thead>
                    <tr><th>Name</th><th>Value</th></tr>
                  </thead>
                  <tbody>
                    {shownProperties.map(([key, value]) => {
                      const text = formatPropertyValue(value)
                      const kind = typeof value === 'number' ? 'is-number' : typeof value === 'boolean' ? 'is-bool' : ''
                      return (
                        <tr key={key}>
                          <th title={key}>{key}</th>
                          <td className={kind}>
                            {COLOR_KEY.test(key) && HEX_COLOR.test(text) && (
                              <i className="geoio-fp-swatch" style={{ background: text }} aria-hidden="true" />
                            )}
                            {text === '' ? '—' : text}
                          </td>
                        </tr>
                      )
                    })}
                    {shownProperties.length === 0 && (
                      <tr><td colSpan={2} className="geoio-fp-empty">No properties match “{filter}”.</td></tr>
                    )}
                  </tbody>
                </table>
              )
            ) : (
              <pre className="geoio-fp-json">{featureJson}</pre>
            )}
          </div>
        </>
      )}
    </section>
  )
})

// ── Virtualized side lists ─────────────────────────────────────
// These own their scroll position, so scrolling re-renders only the list, not the whole viewer.
function useScrollWindow(rowHeight, itemCount, resetKey) {
  const ref = useRef(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(600)

  useEffect(() => {
    setScrollTop(0)
    ref.current?.scrollTo({ top: 0 })
  }, [resetKey])

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const update = () => setHeight(el.clientHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_LIST_OVERSCAN)
  const end = Math.min(itemCount, start + Math.ceil(height / rowHeight) + VIRTUAL_LIST_OVERSCAN * 2)
  const onScroll = useCallback((event) => setScrollTop(event.currentTarget.scrollTop), [])

  // Keep a row visible when it's selected from elsewhere (map click, panel ‹ › buttons)
  const scrollToIndex = useCallback((index) => {
    const el = ref.current
    if (!el || index === null || index === undefined) return
    const top = index * rowHeight
    if (top < el.scrollTop || top + rowHeight > el.scrollTop + el.clientHeight) {
      el.scrollTo({ top: Math.max(0, top - el.clientHeight / 2) })
    }
  }, [rowHeight])

  return { ref, start, end, onScroll, scrollToIndex }
}

const FeatureList = memo(function FeatureList({ features, selectedIndex, labelFor, onSelect, emptyState }) {
  const { ref, start, end, onScroll, scrollToIndex } = useScrollWindow(FEATURE_ROW_HEIGHT, features.length, features)
  useEffect(() => { scrollToIndex(selectedIndex) }, [selectedIndex, scrollToIndex])

  return (
    <div ref={ref} className="geoio-feature-list" onScroll={onScroll}>
      {features.length === 0 && emptyState}
      <div className="geoio-virtual-list" style={{ height: `${features.length * FEATURE_ROW_HEIGHT}px` }}>
        <div className="geoio-virtual-list-content" style={{ transform: `translateY(${start * FEATURE_ROW_HEIGHT}px)` }}>
          {features.slice(start, end).map((feature, offset) => {
            const index = start + offset
            const geometryLabel = feature?.geometry?.type ?? 'Unknown'
            const label = labelFor(feature)
            return (
              <button
                key={index}
                className={`geoio-feature-item ${selectedIndex === index ? 'active' : ''}`}
                onClick={() => onSelect(index)}
                title={label || geometryLabel}
              >
                <span className="geoio-dot" style={{ background: featureStrokeColor(feature) }} aria-hidden="true" />
                <span className="geoio-feature-item-text">
                  <strong className={label ? '' : 'is-fallback'}>{label || geometryLabel}</strong>
                </span>
                <span className="geoio-feature-index">{index + 1}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
})

const FeatureTable = memo(function FeatureTable({ rows, columns, selectedIndex, onSelect }) {
  const { ref, start, end, onScroll, scrollToIndex } = useScrollWindow(TABLE_ROW_HEIGHT, rows.length, rows)
  useEffect(() => {
    const position = rows.findIndex((row) => row.index === selectedIndex)
    if (position >= 0) scrollToIndex(position)
  }, [selectedIndex, rows, scrollToIndex])
  const span = 2 + columns.length

  return (
    <div ref={ref} className="geoio-table-wrap" onScroll={onScroll}>
      <table className="geoio-table">
        <thead>
          <tr>
            <th>Geometry</th>
            <th>#</th>
            {columns.map((column) => <th key={`head-${column}`}>{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={span} className="geoio-table-empty">No matching features</td></tr>
          )}
          {start > 0 && (
            <tr className="geoio-table-spacer" aria-hidden="true"><td colSpan={span} style={{ height: `${start * TABLE_ROW_HEIGHT}px` }} /></tr>
          )}
          {rows.slice(start, end).map((row) => (
            <tr key={`row-${row.index}`} className={selectedIndex === row.index ? 'active' : ''} onClick={() => onSelect(row.index)}>
              <td>
                <span className="geoio-dot" style={{ background: geometryColor(row.geometry) }} aria-hidden="true" />
                {row.geometry}
              </td>
              <td>{row.index + 1}</td>
              {columns.map((column) => {
                const value = row.properties[column]
                return <td key={`cell-${row.index}-${column}`}>{value === null || value === undefined ? '-' : formatPropertyValue(value)}</td>
              })}
            </tr>
          ))}
          {end < rows.length && (
            <tr className="geoio-table-spacer" aria-hidden="true"><td colSpan={span} style={{ height: `${(rows.length - end) * TABLE_ROW_HEIGHT}px` }} /></tr>
          )}
        </tbody>
      </table>
    </div>
  )
})

// ── Toolbar icons ──────────────────────────────────────────────
const ICON_PATHS = {
  marker: <><path d="M12 21s-6-5.4-6-10.5A6 6 0 0 1 18 10.5C18 15.6 12 21 12 21Z" /><circle cx="12" cy="10.5" r="2.2" /></>,
  point: <circle cx="12" cy="12" r="3.5" fill="currentColor" />,
  line: <><path d="M4 18 10 8l5 6 5-9" /><circle cx="4" cy="18" r="1.4" fill="currentColor" /><circle cx="20" cy="5" r="1.4" fill="currentColor" /></>,
  polygon: <path d="M12 3.5 20 9l-3 10H7L4 9l8-5.5Z" />,
  rectangle: <rect x="4.5" y="6" width="15" height="12" rx="1" />,
  circle: <circle cx="12" cy="12" r="7.5" />,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  delete: <><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" /></>,
  import: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19h14" /></>,
  export: <><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" /><path d="M5 19h14" /></>,
  code: <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />,
  table: <><rect x="4" y="5" width="16" height="14" rx="1" /><path d="M4 10h16M10 10v9" /></>,
  tag: <><path d="M4 4h7l9 9-7 7-9-9V4Z" /><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" /></>,
}

function ToolIcon({ name }) {
  return (
    <svg className="geoio-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {ICON_PATHS[name]}
    </svg>
  )
}

const DRAW_TOOLS = [
  { id: 'marker', label: 'Draw a marker' },
  { id: 'circlemarker', icon: 'point', label: 'Draw a point' },
  { id: 'polyline', icon: 'line', label: 'Draw a line' },
  { id: 'polygon', label: 'Draw a polygon' },
  { id: 'rectangle', label: 'Draw a rectangle' },
  { id: 'circle', label: 'Draw a circle' },
]

const EXAMPLE = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Central Park' }, geometry: { type: 'Polygon', coordinates: [[[-73.9812,40.7681],[-73.9581,40.7681],[-73.9581,40.8007],[-73.9812,40.8007],[-73.9812,40.7681]]] } },
    { type: 'Feature', properties: { name: 'Times Square' }, geometry: { type: 'Point', coordinates: [-73.9855, 40.7580] } }
  ]
}

// Minified JSON (one huge line) is hard to read, so it gets pretty-printed on load.
// Text that already has line breaks near the top is kept exactly as the user wrote it.
function looksFormatted(text) {
  const head = text.slice(0, 4000)
  const lines = head.split('\n').length
  return lines > 3 && head.length / lines < 400
}

function asFeatureCollection(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Payload must be a valid JSON object')
  }

  if (parsed.type === 'FeatureCollection') {
    return {
      type: 'FeatureCollection',
      features: Array.isArray(parsed.features) ? parsed.features : [],
    }
  }

  if (parsed.type === 'Feature') {
    return {
      type: 'FeatureCollection',
      features: [parsed],
    }
  }

  if (typeof parsed.type === 'string' && parsed.coordinates) {
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: parsed }],
    }
  }

  throw new Error('JSON must be GeoJSON FeatureCollection, Feature, or Geometry')
}

// ── Map ────────────────────────────────────────────────────────
const FEATURE_SOURCE = 'geoio-features'
const FEATURE_LAYERS = [`${FEATURE_SOURCE}-fill`, `${FEATURE_SOURCE}-line`, `${FEATURE_SOURCE}-point`]
const COLOR_KEY_INTERNAL = '__geoioColor'
const GEOMETRY_FILTERS = {
  fill: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
  line: ['match', ['geometry-type'], ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'], true, false],
  point: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
}
const IS_SELECTED = ['boolean', ['feature-state', 'selected'], false]
const FEATURE_COLOR = ['case', IS_SELECTED, MAP_SELECTED_COLOR, ['get', COLOR_KEY_INTERNAL]]

// Toolbar tool id → Terra Draw mode. Marker and point both create a Point feature.
const DRAW_MODES = {
  marker: 'point',
  circlemarker: 'point',
  polyline: 'linestring',
  polygon: 'polygon',
  rectangle: 'rectangle',
  circle: 'circle',
}
const DRAW_MODE_NAMES = new Set(Object.values(DRAW_MODES))
const EDITABLE_MODES = { Point: 'point', LineString: 'linestring', Polygon: 'polygon' }
const EDIT_COORDINATES = { draggable: true, midpoints: true, deletable: true }
// Terra Draw rejects coordinates with more than 9 decimals (about 0.1 mm), so round before loading
const roundCoordinates = (value) =>
  typeof value === 'number' ? Math.round(value * 1e9) / 1e9 : value.map(roundCoordinates)

function createDraw(map) {
  const shape = { fillColor: MAP_FEATURE_COLOR, fillOpacity: 0.14, outlineColor: MAP_FEATURE_COLOR, outlineWidth: 3 }
  return new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    undoRedo: { modeLevel: new TerraDrawModeUndoRedo() },
    modes: [
      new TerraDrawPointMode({ styles: { pointColor: MAP_FEATURE_COLOR, pointWidth: 6, pointOutlineColor: '#ffffff', pointOutlineWidth: 2 } }),
      new TerraDrawLineStringMode({ styles: { lineStringColor: MAP_FEATURE_COLOR, lineStringWidth: 3 } }),
      new TerraDrawPolygonMode({ styles: shape }),
      new TerraDrawRectangleMode({ drawInteraction: 'click-move-or-drag', styles: shape }),
      new TerraDrawCircleMode({ drawInteraction: 'click-move-or-drag', styles: shape }),
      new TerraDrawSelectMode({
        flags: {
          point: { feature: { draggable: true } },
          linestring: { feature: { draggable: true, coordinates: EDIT_COORDINATES } },
          polygon: { feature: { draggable: true, coordinates: EDIT_COORDINATES } },
        },
        // Deleting has its own mode; keep keyboard shortcuts from removing or rotating features here
        keyEvents: { deselect: 'Escape', delete: null, rotate: null, scale: null },
        styles: {
          selectedPolygonColor: MAP_SELECTED_COLOR,
          selectedPolygonOutlineColor: MAP_SELECTED_COLOR,
          selectedPolygonFillOpacity: 0.22,
          selectedLineStringColor: MAP_SELECTED_COLOR,
          selectedPointColor: MAP_SELECTED_COLOR,
          selectionPointColor: '#ffffff',
          selectionPointOutlineColor: MAP_SELECTED_COLOR,
          midPointColor: MAP_SELECTED_COLOR,
        },
      }),
    ],
  })
}

// Renders the loaded features with MapLibre and runs Terra Draw for drawing and editing.
// Feature indices are the link between the map and the collection held by the viewer.
const GeoMap = memo(function GeoMap({
  collection,
  baseMap,
  bounds,
  fitKey,
  selectedIndex,
  hiddenIndices,
  labels,
  focusRequest,
  interactionMode,
  onFeatureClick,
  onEmptyClick,
  onDrawCreated,
  onEditSaved,
  registerDrawApi,
}) {
  const containerRef = useRef(null)
  const map = useMapLibre(containerRef, { basemap: BASEMAPS[baseMap] ?? BASEMAPS.osm })
  const drawRef = useRef(null)
  const collectionRef = useRef(collection)
  collectionRef.current = collection
  const interactionRef = useRef(interactionMode)
  interactionRef.current = interactionMode
  const callbacksRef = useRef({ onDrawCreated, onEditSaved })
  callbacksRef.current = { onDrawCreated, onEditSaved }
  // Features loaded into Terra Draw for editing are hidden from the normal layers meanwhile
  const [editHidden, setEditHidden] = useState([])

  // Only the index and color are needed to draw a feature; the panel reads properties from the collection
  const renderData = useMemo(() => collectionOf(
    collection.features.flatMap((feature, index) => (feature?.geometry
      ? [{ type: 'Feature', geometry: feature.geometry, properties: { [INTERNAL_INDEX_KEY]: index, [COLOR_KEY_INTERNAL]: featureStrokeColor(feature) } }]
      : [])),
  ), [collection])

  // Layers and the draw engine are created once the map has loaded
  useEffect(() => {
    if (!map) return undefined
    map.addSource(FEATURE_SOURCE, { type: 'geojson', data: EMPTY_COLLECTION, promoteId: INTERNAL_INDEX_KEY })
    map.addLayer({
      id: FEATURE_LAYERS[0], type: 'fill', source: FEATURE_SOURCE, filter: GEOMETRY_FILTERS.fill,
      paint: { 'fill-color': FEATURE_COLOR, 'fill-opacity': ['case', IS_SELECTED, 0.22, 0.14] },
    })
    map.addLayer({
      id: FEATURE_LAYERS[1], type: 'line', source: FEATURE_SOURCE, filter: GEOMETRY_FILTERS.line,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': FEATURE_COLOR, 'line-width': ['case', IS_SELECTED, 5, 3], 'line-opacity': 0.95 },
    })
    map.addLayer({
      id: FEATURE_LAYERS[2], type: 'circle', source: FEATURE_SOURCE, filter: GEOMETRY_FILTERS.point,
      paint: {
        'circle-radius': ['case', IS_SELECTED, 8, 6],
        'circle-color': FEATURE_COLOR,
        'circle-opacity': 0.78,
        'circle-stroke-color': FEATURE_COLOR,
        'circle-stroke-width': 2,
      },
    })

    const draw = createDraw(map)
    drawRef.current = draw
    draw.start()
    draw.setMode('static')

    let editIds = new Map()
    const changedIds = new Set()

    const clearEdit = () => {
      if (editIds.size) draw.removeFeatures([...editIds.keys()])
      editIds = new Map()
      changedIds.clear()
      setEditHidden([])
    }

    draw.on('finish', (id, context) => {
      if (context.action === 'draw' && DRAW_MODE_NAMES.has(context.mode)) {
        const drawn = draw.getSnapshotFeature(id)
        // Hand the shape to the viewer, which redraws it from the collection
        setTimeout(() => {
          if (draw.hasFeature(id)) draw.removeFeatures([id])
          draw.setMode('static')
        }, 0)
        if (drawn) callbacksRef.current.onDrawCreated({ type: 'Feature', properties: {}, geometry: drawn.geometry })
      } else if (editIds.has(id)) {
        changedIds.add(id)
      }
    })

    registerDrawApi({
      startDraw: (type) => {
        clearEdit()
        if (DRAW_MODES[type]) draw.setMode(DRAW_MODES[type])
      },
      stopActive: () => draw.setMode('static'),
      // Terra Draw finishes lines and polygons on Enter; the toolbar's Finish button sends the same key
      finishShape: () => map.getCanvas().dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' })),
      undoVertex: () => draw.undo(),
      toggleEdit: (enable) => {
        draw.setMode('static')
        clearEdit()
        if (!enable) return
        const indexById = new Map()
        const features = []
        collectionRef.current.features.forEach((feature, index) => {
          const mode = EDITABLE_MODES[feature?.geometry?.type]
          if (!mode) return
          const id = draw.getFeatureId()
          indexById.set(id, index)
          features.push({
            id,
            type: 'Feature',
            geometry: { type: feature.geometry.type, coordinates: roundCoordinates(feature.geometry.coordinates) },
            properties: { mode },
          })
        })
        // Invalid shapes (and multi-part geometries) aren't loaded, so they stay visible but not editable
        draw.addFeatures(features).forEach((result) => {
          if (result.valid && indexById.has(result.id)) editIds.set(result.id, indexById.get(result.id))
        })
        setEditHidden([...editIds.values()])
        draw.setMode('select')
      },
      saveEdit: () => {
        const updates = new Map()
        changedIds.forEach((id) => {
          const feature = draw.getSnapshotFeature(id)
          if (feature) updates.set(editIds.get(id), feature.geometry)
        })
        draw.setMode('static')
        clearEdit()
        if (updates.size) callbacksRef.current.onEditSaved(updates)
      },
    })

    return () => {
      drawRef.current = null
      registerDrawApi(null)
      try { draw.stop() } catch (_) { /* map already removed */ }
    }
  }, [map, registerDrawApi])

  useEffect(() => {
    if (!map) return
    setGeoJSON(map, FEATURE_SOURCE, renderData)
  }, [map, renderData])

  const lastBaseMap = useRef(baseMap)
  useEffect(() => {
    if (!map || lastBaseMap.current === baseMap) return
    lastBaseMap.current = baseMap
    setBasemap(map, BASEMAPS[baseMap] ?? BASEMAPS.osm)
  }, [map, baseMap])

  // Hide features that are being edited or are marked for deletion
  useEffect(() => {
    if (!map) return
    const hidden = [...new Set([...hiddenIndices, ...editHidden])]
    const notHidden = ['!', ['in', ['get', INTERNAL_INDEX_KEY], ['literal', hidden]]]
    ;['fill', 'line', 'point'].forEach((kind, i) => {
      map.setFilter(FEATURE_LAYERS[i], hidden.length ? ['all', GEOMETRY_FILTERS[kind], notHidden] : GEOMETRY_FILTERS[kind])
    })
  }, [map, hiddenIndices, editHidden])

  const previousSelection = useRef(null)
  useEffect(() => {
    if (!map) return
    if (previousSelection.current !== null) map.removeFeatureState({ source: FEATURE_SOURCE, id: previousSelection.current }, 'selected')
    if (selectedIndex !== null) map.setFeatureState({ source: FEATURE_SOURCE, id: selectedIndex }, { selected: true })
    previousSelection.current = selectedIndex
  }, [map, selectedIndex, renderData])

  const lastFitKey = useRef(null)
  useEffect(() => {
    if (!map || !bounds || fitKey === lastFitKey.current) return
    lastFitKey.current = fitKey
    fitToBounds(map, bounds, { padding: 20, maxZoom: 15 })
  }, [map, bounds, fitKey])

  // Brings a feature selected from the list/table into view. It leaves the map alone when the
  // feature is already visible, and keeps it clear of the docked feature panel at the bottom.
  useEffect(() => {
    if (!map || !focusRequest) return
    const featureBounds = geojsonBounds(collectionRef.current.features[focusRequest.index])
    if (!featureBounds) return

    const container = map.getContainer()
    const width = container.clientWidth
    const height = container.clientHeight
    const panel = container.parentElement?.querySelector('.geoio-feature-panel')
    const panelHeight = panel ? panel.offsetHeight + 12 : Math.min(height * 0.5, 340)
    const [[west, south], [east, north]] = featureBounds
    const topLeft = map.project([west, north])
    const bottomRight = map.project([east, south])
    const inside = (p) => p.x >= 24 && p.x <= width - 24 && p.y >= 24 && p.y <= height - panelHeight - 24
    // A feature only a few pixels across can't be seen even when it's "in view", so zoom to it
    const tooSmall = Math.hypot(bottomRight.x - topLeft.x, bottomRight.y - topLeft.y) < 24 && map.getZoom() < 14
    if (!focusRequest.force && !tooSmall && inside(topLeft) && inside(bottomRight)) return

    const maxZoom = focusRequest.force || tooSmall ? 16 : Math.max(map.getZoom(), 14)
    try {
      map.fitBounds(featureBounds, { padding: { top: 48, left: 48, right: 48, bottom: panelHeight + 48 }, maxZoom, maxDuration: 1000 })
    } catch (_) { /* padding larger than the map on tiny screens */ }
  }, [map, focusRequest])

  useMapLabels(map, labels)

  // Clicks select a feature (or mark it in delete mode); clicking empty space clears the selection.
  // Draw and edit modes are left to Terra Draw.
  useMapEvent(map, 'click', (event) => {
    const mode = interactionRef.current
    if (mode && mode !== 'delete') return
    const { x, y } = event.point
    const hit = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: FEATURE_LAYERS })[0]
    const index = hit?.properties?.[INTERNAL_INDEX_KEY]
    if (typeof index === 'number') onFeatureClick(index)
    else if (!mode) onEmptyClick()
  })
  useMapEvent(map, 'mousemove', (event) => {
    if (interactionRef.current && interactionRef.current !== 'delete') return
    const { x, y } = event.point
    const overFeature = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: FEATURE_LAYERS }).length > 0
    map.getCanvas().style.cursor = overFeature ? 'pointer' : ''
  })

  return <div ref={containerRef} className="geoio-map-canvas" />
})

function GeoJSONViewer() {
  // Text handed to the JSON editor; bump editorVersion to load it. Live edits stay inside the editor.
  const [geojsonText, setGeojsonText] = useState('')
  const [editorVersion, setEditorVersion] = useState(0)
  const [editorHasText, setEditorHasText] = useState(false)
  const editorRef = useRef(null)
  const [geojson, setGeojson] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  const [baseMap, setBaseMap] = useState('osm')
  const [rightTab, setRightTab] = useState('json')
  const [mobilePane, setMobilePane] = useState('map')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedFeatureIndex, setSelectedFeatureIndex] = useState(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [interactionMode, setInteractionMode] = useState(null)
  const [labelProperty, setLabelProperty] = useState('')
  const [showMapLabels, setShowMapLabels] = useState(true)
  const [focusRequest, setFocusRequest] = useState(null)
  const fileInputRef = useRef(null)
  const dragCounterRef = useRef(0)
  // Features clicked in delete mode; removed on Save, restored on Cancel
  const [pendingDeletes, setPendingDeletes] = useState([])
  const drawApiRef = useRef(null)
  const deferredSearchTerm = useDeferredValue(searchTerm)

  const featureCollection = useMemo(() => geojson ?? { type: 'FeatureCollection', features: [] }, [geojson])
  const featureCount = featureCollection.features.length

  // Every property key found in the file, in first-seen order — used for the label picker
  const propertyKeys = useMemo(() => {
    const keys = new Set()
    featureCollection.features.forEach((feature) => {
      Object.keys(feature?.properties ?? {}).forEach((key) => keys.add(key))
    })
    return Array.from(keys)
  }, [featureCollection.features])

  // Keep the label choice valid for the loaded file; prefer a "name"-like key on first load
  useEffect(() => {
    setLabelProperty((current) => {
      if (current && propertyKeys.includes(current)) return current
      return propertyKeys.find((key) => /^(name|label|title)$/i.test(key)) ?? ''
    })
  }, [propertyKeys])

  const featureLabel = useCallback((feature) => {
    if (!labelProperty) return ''
    return formatPropertyValue(feature?.properties?.[labelProperty])
  }, [labelProperty])

  const mapLabels = useMemo(() => {
    if (!labelProperty || !showMapLabels) return []
    const labels = []
    featureCollection.features.forEach((feature) => {
      const text = featureLabel(feature)
      if (!text) return
      const lngLat = labelAnchor(feature?.geometry)
      if (lngLat) labels.push({ lngLat, text: text.length > 40 ? `${text.slice(0, 39)}…` : text })
    })
    return labels
  }, [featureCollection.features, featureLabel, labelProperty, showMapLabels])

  const registerDrawApi = useCallback((api) => {
    drawApiRef.current = api
  }, [])


  const selectDrawTool = (type) => {
    if (interactionMode === type) {
      drawApiRef.current?.stopActive()
      setInteractionMode(null)
      return
    }
    drawApiRef.current?.startDraw(type)
    setInteractionMode(type)
  }

  const toggleEditMode = () => {
    const next = interactionMode === 'edit' ? null : 'edit'
    drawApiRef.current?.toggleEdit(next === 'edit')
    setInteractionMode(next)
  }

  const toggleDeleteMode = () => {
    const next = interactionMode === 'delete' ? null : 'delete'
    drawApiRef.current?.toggleEdit(false)
    setPendingDeletes([])
    setInteractionMode(next)
  }

  const cancelInteraction = () => {
    drawApiRef.current?.stopActive()
    drawApiRef.current?.toggleEdit(false)
    setPendingDeletes([])
    setInteractionMode(null)
  }

  const loadEditorText = useCallback((text) => {
    setGeojsonText(text)
    setEditorVersion((v) => v + 1)
    setEditorHasText(text.trim().length > 0)
  }, [])

  const syncTextAndMap = useCallback((nextCollection, displayText = null) => {
    setGeojson(nextCollection)
    setSelectedFeatureIndex(null)
    if (displayText !== false) loadEditorText(displayText ?? JSON.stringify(nextCollection, null, 2))
    setBounds(geojsonBounds(nextCollection))
    setFitKey((k) => k + 1)
  }, [loadEditorText])

  // Lets the map callbacks below stay stable while reading the latest collection
  const collectionRef = useRef(featureCollection)
  collectionRef.current = featureCollection

  // A drawn shape is appended to the collection; a single shape ends the draw mode
  const handleDrawCreated = useCallback((feature) => {
    syncTextAndMap(collectionOf([...collectionRef.current.features, feature]))
    setError(null)
    setInteractionMode(null)
  }, [syncTextAndMap])

  // updates: Map of feature index → reshaped geometry
  const handleEditSaved = useCallback((updates) => {
    const features = collectionRef.current.features.map((feature, index) =>
      (updates.has(index) ? { ...feature, geometry: updates.get(index) } : feature))
    syncTextAndMap({ ...collectionRef.current, features })
    setError(null)
  }, [syncTextAndMap])

  const confirmInteraction = () => {
    if (interactionMode === 'edit') drawApiRef.current?.saveEdit()
    if (interactionMode === 'delete' && pendingDeletes.length) {
      const removed = new Set(pendingDeletes)
      syncTextAndMap({ ...featureCollection, features: featureCollection.features.filter((_, index) => !removed.has(index)) })
    }
    setPendingDeletes([])
    setInteractionMode(null)
  }

  // fromEditor: the text came from the editor's Apply, so don't reload it unless it was reformatted
  const applyTextToMap = useCallback((rawText, { fromEditor = false } = {}) => {
    setError(null)
    setLoading(true)

    // Defer parsing so the loading state paints first for large documents
    setTimeout(() => {
      try {
        const parsed = JSON.parse(rawText)
        const normalized = asFeatureCollection(parsed)
        let display = null
        if (parsed?.type === 'FeatureCollection') {
          // Format from the parsed original so extra top-level members (e.g. "properties") are kept
          display = looksFormatted(rawText) ? rawText : JSON.stringify(parsed, null, 2)
        }
        syncTextAndMap(normalized, fromEditor && display === rawText ? false : display)
      } catch (e) {
        setError('Invalid GeoJSON: ' + e.message)
      } finally {
        setLoading(false)
      }
    }, 0)
  }, [syncTextAndMap])

  const applyEditor = useCallback(() => {
    const text = editorRef.current?.getText() ?? ''
    if (text.trim()) applyTextToMap(text, { fromEditor: true })
  }, [applyTextToMap])

  // Pretty-print the editor contents without applying them to the map
  const formatEditor = () => {
    const text = editorRef.current?.getText() ?? ''
    if (!text.trim()) return
    try {
      editorRef.current.setText(JSON.stringify(JSON.parse(text), null, 2))
      setError(null)
    } catch (e) {
      setError('Cannot format — invalid JSON: ' + e.message)
    }
  }

  const onEditorEdit = useCallback((length) => setEditorHasText(length > 0), [])

  const loadExample = () => {
    applyTextToMap(JSON.stringify(EXAMPLE, null, 2))
  }

  const clearAll = () => {
    const empty = { type: 'FeatureCollection', features: [] }
    setGeojson(empty)
    loadEditorText(JSON.stringify(empty, null, 2))
    setBounds(null)
    setError(null)
    setSelectedFeatureIndex(null)
  }

  const triggerImport = () => {
    fileInputRef.current?.click()
  }

  const importGeoJSONFile = async (file) => {
    if (!file) return

    try {
      const content = await file.text()
      applyTextToMap(content)
    } catch (e) {
      setError('Failed to read file: ' + e.message)
    }
  }

  const importFile = async (event) => {
    const file = event.target.files?.[0]
    await importGeoJSONFile(file)
    event.target.value = ''
  }

  const onDragEnter = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dragCounterRef.current += 1
    setIsDraggingFile(true)
  }

  const onDragOver = (event) => {
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDragLeave = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
    if (dragCounterRef.current === 0) {
      setIsDraggingFile(false)
    }
  }

  const onDrop = async (event) => {
    event.preventDefault()
    event.stopPropagation()
    dragCounterRef.current = 0
    setIsDraggingFile(false)

    const file = event.dataTransfer.files?.[0]
    await importGeoJSONFile(file)
  }

  const exportFile = () => {
    const payload = JSON.stringify(featureCollection, null, 2)
    const blob = new Blob([payload], { type: 'application/geo+json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'features.geojson'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const tableColumns = useMemo(() => {
    const reserved = new Set(['sequence'])
    const keys = new Set()
    featureCollection.features.forEach((feature) => {
      Object.keys(feature?.properties ?? {}).forEach((key) => {
        if (!reserved.has(key)) keys.add(key)
      })
    })
    return Array.from(keys)
  }, [featureCollection.features])

  const allTableRows = useMemo(() => featureCollection.features.map((feature, index) => ({
    index,
    geometry: feature?.geometry?.type ?? 'Unknown',
    properties: feature?.properties ?? {},
    search: `${index + 1} ${feature?.geometry?.type ?? ''} ${JSON.stringify(feature?.properties ?? {})}`.toLowerCase(),
  })), [featureCollection.features])

  const filteredTableRows = useMemo(() => {
    const query = deferredSearchTerm.trim().toLowerCase()
    return query ? allTableRows.filter((row) => row.search.includes(query)) : allTableRows
  }, [deferredSearchTerm, allTableRows])

  const activeFeature =
    selectedFeatureIndex === null
      ? null
      : featureCollection.features[selectedFeatureIndex] ?? null

  // Selecting from the list, table or panel arrows brings the feature into view
  const selectFeature = useCallback((index) => {
    setSelectedFeatureIndex(index)
    setFocusRequest({ index, nonce: Date.now() })
    setMobilePane('map')
  }, [])

  const clearSelection = useCallback(() => setSelectedFeatureIndex(null), [])

  const interactionModeRef = useRef(interactionMode)
  interactionModeRef.current = interactionMode
  const handleMapFeatureClick = useCallback((index) => {
    if (interactionModeRef.current === 'delete') {
      setPendingDeletes((current) => (current.includes(index) ? current : [...current, index]))
      setSelectedFeatureIndex((current) => (current === index ? null : current))
    } else {
      setSelectedFeatureIndex(index)
    }
  }, [])

  const selectedIndexRef = useRef(null)
  useEffect(() => { selectedIndexRef.current = selectedFeatureIndex }, [selectedFeatureIndex])

  const stepSelection = useCallback((delta) => {
    const current = selectedIndexRef.current
    if (current === null) return
    const next = Math.min(featureCount - 1, Math.max(0, current + delta))
    if (next === current) return
    setSelectedFeatureIndex(next)
    setFocusRequest({ index: next, nonce: Date.now() })
  }, [featureCount])

  // Keyboard: ↑/↓ walk through features (handy for routes), Esc closes the panel
  useEffect(() => {
    if (selectedFeatureIndex === null) return undefined
    const onKey = (event) => {
      if (event.target.closest?.('input, textarea, select, [contenteditable]')) return
      if (event.key === 'Escape') clearSelection()
      else if (event.key === 'ArrowDown') { event.preventDefault(); stepSelection(1) }
      else if (event.key === 'ArrowUp') { event.preventDefault(); stepSelection(-1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedFeatureIndex, clearSelection, stepSelection])

  // Memoized so the list component isn't re-rendered on every keystroke in the JSON editor
  // (the handlers only use refs/stable setters, so a stale closure is safe here)
  const emptyState = useMemo(() => (
    <div className="geoio-empty">
      <span className="geoio-empty-icon" aria-hidden="true">◈</span>
      <span>Draw on the map, paste GeoJSON on the right, or drop a file anywhere.</span>
      <button onClick={triggerImport} className="btn-primary" disabled={loading}>Import file</button>
      <button onClick={loadExample} className="geoio-link-btn" disabled={loading}>Load an example</button>
    </div>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [loading])

  return (
    <div className="tool-container geoio-layout">
      <div className="geoio-toolbar" role="toolbar" aria-label="GeoJSON tools">
        <div className="geoio-toolbar-group">
          <h2 className="geoio-title">GeoJSON</h2>
          <span className="geoio-toolbar-sep" aria-hidden="true" />
          {DRAW_TOOLS.map((tool) => (
            <button
              key={tool.id}
              className={`geoio-icon-btn ${interactionMode === tool.id ? 'active' : ''}`}
              onClick={() => selectDrawTool(tool.id)}
              disabled={loading}
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={interactionMode === tool.id}
            >
              <ToolIcon name={tool.icon ?? tool.id} />
            </button>
          ))}
          <span className="geoio-toolbar-sep" aria-hidden="true" />
          <button
            className={`geoio-icon-btn ${interactionMode === 'edit' ? 'active' : ''}`}
            onClick={toggleEditMode}
            disabled={loading || featureCount === 0}
            title="Edit shapes"
            aria-label="Edit shapes"
            aria-pressed={interactionMode === 'edit'}
          >
            <ToolIcon name="edit" />
          </button>
          <button
            className={`geoio-icon-btn ${interactionMode === 'delete' ? 'active' : ''}`}
            onClick={toggleDeleteMode}
            disabled={loading || featureCount === 0}
            title="Delete shapes"
            aria-label="Delete shapes"
            aria-pressed={interactionMode === 'delete'}
          >
            <ToolIcon name="delete" />
          </button>
        </div>

        <div className="geoio-toolbar-group">
          <label className="geoio-basemap-switch" htmlFor="geoio-basemap">
            <span className={`geoio-basemap-preview ${baseMap}`} aria-hidden="true" />
            <span className="sr-only">Base map</span>
            <select
              id="geoio-basemap"
              value={baseMap}
              onChange={(event) => setBaseMap(event.target.value)}
              disabled={loading}
            >
              {Object.entries(BASEMAPS).map(([id, map]) => (
                <option key={id} value={id}>{map.label}</option>
              ))}
            </select>
          </label>
          <span className="geoio-toolbar-sep" aria-hidden="true" />
          <button onClick={loadExample} className="geoio-text-btn" disabled={loading}>Example</button>
          <button onClick={clearAll} className="geoio-text-btn" disabled={loading || featureCount === 0}>Clear</button>
          <button onClick={triggerImport} className="geoio-text-btn" disabled={loading}>
            <ToolIcon name="import" /> Import
          </button>
          <button onClick={exportFile} className="geoio-text-btn is-primary" disabled={loading || featureCount === 0}>
            <ToolIcon name="export" /> Export
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            onChange={importFile}
            style={{ display: 'none' }}
          />
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <div
        className={`geoio-shell ${isDraggingFile ? 'dragging' : ''}`}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="geoio-mobile-tabs" role="tablist" aria-label="GeoJSON mobile panels">
          <button
            role="tab"
            aria-selected={mobilePane === 'map'}
            className={mobilePane === 'map' ? 'active' : ''}
            onClick={() => setMobilePane('map')}
          >
            Map
          </button>
          <button
            role="tab"
            aria-selected={mobilePane === 'features'}
            className={mobilePane === 'features' ? 'active' : ''}
            onClick={() => setMobilePane('features')}
          >
            Features
          </button>
          <button
            role="tab"
            aria-selected={mobilePane === 'data'}
            className={mobilePane === 'data' ? 'active' : ''}
            onClick={() => setMobilePane('data')}
          >
            Data
          </button>
        </div>

        <aside className={`geoio-left ${mobilePane === 'features' ? 'is-mobile-active' : ''}`}>
          <div className="geoio-label-picker">
            <label htmlFor="geoio-label-prop">
              <ToolIcon name="tag" />
              <span>Label</span>
            </label>
            <select
              id="geoio-label-prop"
              value={labelProperty}
              onChange={(event) => setLabelProperty(event.target.value)}
              disabled={propertyKeys.length === 0}
              title="Choose a property to show as a label on the map and in this list"
            >
              <option value="">None</option>
              {propertyKeys.map((key) => (
                <option key={key} value={key}>{key}</option>
              ))}
            </select>
            <label className="geoio-label-toggle" title="Show labels on the map">
              <input
                type="checkbox"
                checked={showMapLabels}
                onChange={(event) => setShowMapLabels(event.target.checked)}
                disabled={!labelProperty}
              />
              <span>Map</span>
            </label>
          </div>
          <div className="geoio-panel-header">
            <span>Features</span>
            <span>{featureCount.toLocaleString()}</span>
          </div>
          <FeatureList
            features={featureCollection.features}
            selectedIndex={selectedFeatureIndex}
            labelFor={featureLabel}
            onSelect={selectFeature}
            emptyState={emptyState}
          />
        </aside>

        <section className={`geoio-center ${mobilePane === 'map' ? 'is-mobile-active' : ''}`}>
          {interactionMode && (
            <div className="geoio-draw-status" aria-live="polite">
              <span>
                {interactionMode === 'edit' ? 'Click a feature, then drag it or its points to reshape it.' :
                  interactionMode === 'delete' ? 'Click features to remove them.' :
                    interactionMode === 'rectangle' ? 'Drag on the map to draw a rectangle.' :
                      interactionMode === 'circle' ? 'Drag on the map to draw a circle.' :
                        interactionMode === 'marker' || interactionMode === 'circlemarker' ? 'Click the map to place a point.' :
                          'Click to add points.'}
              </span>
              {(interactionMode === 'polyline' || interactionMode === 'polygon') && (
                <>
                  <button onClick={() => drawApiRef.current?.undoVertex()}>Undo point</button>
                  <button className="is-primary" onClick={() => drawApiRef.current?.finishShape()}>Finish</button>
                </>
              )}
              {(interactionMode === 'edit' || interactionMode === 'delete') && (
                <button className="is-primary" onClick={confirmInteraction}>Save</button>
              )}
              <button onClick={cancelInteraction}>Cancel</button>
            </div>
          )}

          <div className="geoio-map-wrapper">
            <GeoMap
              collection={featureCollection}
              baseMap={baseMap}
              bounds={bounds}
              fitKey={fitKey}
              selectedIndex={selectedFeatureIndex}
              hiddenIndices={pendingDeletes}
              labels={mapLabels}
              focusRequest={focusRequest}
              interactionMode={interactionMode}
              onFeatureClick={handleMapFeatureClick}
              onEmptyClick={clearSelection}
              onDrawCreated={handleDrawCreated}
              onEditSaved={handleEditSaved}
              registerDrawApi={registerDrawApi}
            />

            {activeFeature && (
              <FeaturePanel
                feature={activeFeature}
                index={selectedFeatureIndex}
                total={featureCount}
                title={featureLabel(activeFeature) || `Feature #${selectedFeatureIndex + 1}`}
                onClose={clearSelection}
                onStep={stepSelection}
                onZoom={() => setFocusRequest({ index: selectedFeatureIndex, nonce: Date.now(), force: true })}
              />
            )}

            {isDraggingFile && (
              <div className="geoio-drop-overlay">
                <div className="geoio-drop-card">Drop GeoJSON file to import</div>
              </div>
            )}
          </div>
        </section>

        <aside className={`geoio-right ${mobilePane === 'data' ? 'is-mobile-active' : ''}`}>
          <div className="geoio-right-tabs">
            <button className={rightTab === 'json' ? 'active' : ''} onClick={() => setRightTab('json')}><ToolIcon name="code" /> JSON</button>
            <button className={rightTab === 'table' ? 'active' : ''} onClick={() => setRightTab('table')}><ToolIcon name="table" /> Table</button>
          </div>

          <div className="geoio-right-search">
            {rightTab === 'json' && (
              <>
                <span className="geoio-editor-label">Edit, then apply <kbd>⌘/Ctrl ↵</kbd></span>
                <button onClick={formatEditor} className="geoio-text-btn" disabled={loading || !editorHasText} title="Pretty-print the JSON">
                  Format
                </button>
                <button onClick={applyEditor} className="btn-primary" disabled={loading || !editorHasText}>
                  {loading ? 'Applying…' : 'Apply'}
                </button>
              </>
            )}
            {rightTab === 'table' && (
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter features"
              />
            )}
          </div>

          {/* Kept mounted while the Table tab is open so unapplied edits aren't lost */}
          <div className="geoio-json-pane" hidden={rightTab !== 'json'}>
            <JsonEditor
              ref={editorRef}
              text={geojsonText}
              version={editorVersion}
              onEdit={onEditorEdit}
              onSubmit={applyEditor}
            />
          </div>
          {rightTab === 'json' ? null : (
            <FeatureTable
              rows={filteredTableRows}
              columns={tableColumns}
              selectedIndex={selectedFeatureIndex}
              onSelect={selectFeature}
            />
          )}

        </aside>
      </div>

      {featureCount > 2000 && (
        <div className="warn-box">
          Large dataset ({featureCount.toLocaleString()} features) — rendering performance may decrease.
        </div>
      )}
    </div>
  )
}

export default GeoJSONViewer
