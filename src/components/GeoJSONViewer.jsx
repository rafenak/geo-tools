import { memo, useMemo, useRef, useState, useEffect, useCallback, useDeferredValue } from 'react'
import { MapContainer, TileLayer, GeoJSON, FeatureGroup, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw/dist/leaflet.draw.css'
import JsonEditor from './JsonEditor'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
})

if (typeof window !== 'undefined' && !window.L) {
  window.L = L
}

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
      try { map.fitBounds(bounds, { padding: [20, 20], maxZoom: 16 }) } catch (_) {}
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

// Brings a feature selected from the list/table into view. It leaves the map alone when the
// feature is already visible, and keeps it clear of the docked feature panel at the bottom.
function MapSelectionFocus({ focusRequest, featureLayerRef }) {
  const map = useMap()

  useEffect(() => {
    if (!focusRequest) return

    const layer = featureLayerRef.current.get(focusRequest.index)
    if (!layer) return
    layer.bringToFront?.()

    const size = map.getSize()
    const panel = map.getContainer().parentElement?.querySelector('.geoio-feature-panel')
    const panelHeight = panel ? panel.offsetHeight + 12 : Math.min(size.y * 0.5, 340)
    const visibleArea = L.bounds(
      [24, 24],
      [size.x - 24, size.y - panelHeight - 24],
    )
    const padding = { paddingTopLeft: [48, 48], paddingBottomRight: [48, panelHeight + 48] }

    const bounds = layer.getBounds?.() ?? (layer.getLatLng ? L.latLngBounds([layer.getLatLng(), layer.getLatLng()]) : null)
    if (!bounds?.isValid?.()) return

    const topLeft = map.latLngToContainerPoint(bounds.getNorthWest())
    const bottomRight = map.latLngToContainerPoint(bounds.getSouthEast())
    // A feature only a few pixels across can't be seen even when it's "in view", so zoom to it
    const tooSmall = topLeft.distanceTo(bottomRight) < 24 && map.getZoom() < 15
    const inView = visibleArea.contains(topLeft) && visibleArea.contains(bottomRight)
    if (!focusRequest.force && !tooSmall && inView) return

    const maxZoom = focusRequest.force || tooSmall ? 17 : Math.max(map.getZoom(), 15)
    map.fitBounds(bounds, { ...padding, maxZoom, animate: true })
  }, [map, focusRequest, featureLayerRef])

  return null
}

// Clicking empty map space clears the selection (but not while drawing or editing)
function MapClickDeselect({ enabled, onDeselect }) {
  const map = useMap()
  useEffect(() => {
    if (!enabled) return undefined
    map.on('click', onDeselect)
    return () => map.off('click', onDeselect)
  }, [map, enabled, onDeselect])
  return null
}

// Custom pin so drawn markers render reliably (leaflet's default raster icon path breaks under Vite)
const drawMarkerIcon = L.divIcon({
  className: 'geoio-marker-pin',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 20],
})

// Runs the draw/edit engine without Leaflet's built-in on-map toolbar — buttons live outside the map instead
function DrawEngine({ featureGroupRef, onChange, onDrawFinished, registerApi }) {
  const map = useMap()
  const activeHandlerRef = useRef(null)
  const editHandlerRef = useRef(null)
  const deleteHandlerRef = useRef(null)

  useEffect(() => {
    const featureGroup = featureGroupRef.current
    if (!featureGroup) return undefined

    let isCancelled = false
    let onCreated = null

    const stopActive = () => {
      if (activeHandlerRef.current) {
        try { activeHandlerRef.current.disable() } catch (_) {}
        activeHandlerRef.current = null
      }
      if (map.dragging) map.dragging.enable()
    }

    const stopEdit = () => {
      if (editHandlerRef.current) {
        try { editHandlerRef.current.disable() } catch (_) {}
        editHandlerRef.current = null
      }
    }

    const stopDelete = () => {
      if (deleteHandlerRef.current) {
        try { deleteHandlerRef.current.disable() } catch (_) {}
        deleteHandlerRef.current = null
      }
    }

    const setup = async () => {
      if (typeof window !== 'undefined' && !window.L) {
        window.L = L
      }

      await import('leaflet-draw')
      if (isCancelled) return

      if (!L?.Draw?.Event) {
        console.error('leaflet-draw plugin did not initialize correctly')
        return
      }

      onCreated = (event) => {
        featureGroup.addLayer(event.layer)
        activeHandlerRef.current = null
        onChange()
        onDrawFinished()
      }

      map.on(L.Draw.Event.CREATED, onCreated)
      map.on(L.Draw.Event.EDITED, onChange)
      map.on(L.Draw.Event.DELETED, onChange)

      const shapeHandlers = {
        marker: () => new L.Draw.Marker(map, { icon: drawMarkerIcon }),
        circlemarker: () => new L.Draw.CircleMarker(map, {}),
        polyline: () => new L.Draw.Polyline(map, {}),
        polygon: () => new L.Draw.Polygon(map, {}),
        rectangle: () => new L.Draw.Rectangle(map, {}),
        circle: () => new L.Draw.Circle(map, {}),
      }

      registerApi({
        startDraw: (type) => {
          stopActive()
          stopEdit()
          stopDelete()
          const factory = shapeHandlers[type]
          if (!factory) return
          if (map.dragging) map.dragging.disable()
          const handler = factory()
          handler.enable()
          activeHandlerRef.current = handler
        },
        stopActive,
        // Multi-click shapes (line/polygon) need an explicit finish — mirrors leaflet-draw's own "Finish" action
        finishShape: () => activeHandlerRef.current?.completeShape?.(),
        undoVertex: () => activeHandlerRef.current?.deleteLastVertex?.(),
        toggleEdit: (enable) => {
          stopActive()
          stopDelete()
          if (enable) {
            editHandlerRef.current = new L.EditToolbar.Edit(map, { featureGroup })
            editHandlerRef.current.enable()
          } else {
            stopEdit()
          }
        },
        saveEdit: () => {
          if (editHandlerRef.current) {
            editHandlerRef.current.save()
            stopEdit()
            onChange()
          }
        },
        toggleDelete: (enable) => {
          stopActive()
          stopEdit()
          if (enable) {
            deleteHandlerRef.current = new L.EditToolbar.Delete(map, { featureGroup })
            deleteHandlerRef.current.enable()
          } else {
            stopDelete()
          }
        },
        saveDelete: () => {
          if (deleteHandlerRef.current) {
            deleteHandlerRef.current.save()
            stopDelete()
            onChange()
          }
        },
      })
    }

    setup()

    return () => {
      isCancelled = true
      stopActive()
      stopEdit()
      stopDelete()
      if (L?.Draw?.Event) {
        if (onCreated) map.off(L.Draw.Event.CREATED, onCreated)
        map.off(L.Draw.Event.EDITED, onChange)
        map.off(L.Draw.Event.DELETED, onChange)
      }
    }
  }, [map, featureGroupRef, onChange, onDrawFinished, registerApi])

  return null
}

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
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    tiles: [
      'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
      'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
      'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
    ],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  terrain: {
    label: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    tiles: [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  },
  light: {
    label: 'Light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    tiles: ['https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  dark: {
    label: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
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
// or the bounding-box center of a polygon. Returns [lat, lng] or null.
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
  return [point[1], point[0]]
}

function formatPropertyValue(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// Renders text labels for features inside the current view. Labels are re-built on
// every pan/zoom and capped so very large files stay responsive.
function MapLabels({ labels }) {
  const map = useMap()

  useEffect(() => {
    if (!labels.length) return undefined
    const group = L.layerGroup().addTo(map)

    const render = () => {
      group.clearLayers()
      const view = map.getBounds().pad(0.1)
      const placed = []
      for (const label of labels) {
        if (!view.contains(label.latlng)) continue
        if (placed.length >= MAX_MAP_LABELS) break
        // Skip labels that would overlap one already drawn; zooming in reveals them
        const p = map.latLngToContainerPoint(label.latlng)
        const halfW = label.text.length * 3.4 + 8
        const box = { x1: p.x - halfW, x2: p.x + halfW, y1: p.y - 10, y2: p.y + 10 }
        if (placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) continue
        placed.push(box)
        const text = document.createElement('span')
        text.textContent = label.text
        L.marker(label.latlng, {
          icon: L.divIcon({ className: 'geoio-map-label', html: text, iconSize: null }),
          interactive: false,
          keyboard: false,
        }).addTo(group)
      }
    }

    render()
    map.on('moveend', render)
    return () => {
      map.off('moveend', render)
      group.remove()
    }
  }, [map, labels])

  return null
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

function MapFeatureSelection({ selectedFeatureIndex, featureLayerRef }) {
  const previousSelectionRef = useRef(null)

  useEffect(() => {
    const updateLayer = (index, isSelected) => {
      if (index === null) return
      const layer = featureLayerRef.current.get(index)
      if (!layer?.setStyle) return

      const color = isSelected ? MAP_SELECTED_COLOR : featureStrokeColor(layer.feature)
      layer.setStyle({
        color,
        weight: isSelected ? 5 : 3,
        fillColor: color,
        fillOpacity: isSelected ? 0.22 : 0.14,
      })
    }

    updateLayer(previousSelectionRef.current, false)
    updateLayer(selectedFeatureIndex, true)
    previousSelectionRef.current = selectedFeatureIndex
  }, [selectedFeatureIndex, featureLayerRef])

  return null
}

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

function featureCollectionFromGroup(group) {
  const features = []

  group.eachLayer((layer) => {
    if (typeof layer.toGeoJSON !== 'function') return

    const output = layer.toGeoJSON()
    if (output?.type === 'FeatureCollection' && Array.isArray(output.features)) {
      output.features.forEach((f) => features.push(f))
      return
    }

    if (output?.type === 'Feature') {
      const baseProps = layer.feature?.properties ?? {}
      output.properties = { ...baseProps, ...(output.properties ?? {}) }
      delete output.properties[INTERNAL_INDEX_KEY]
      features.push(output)
    }
  })

  return { type: 'FeatureCollection', features }
}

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
  const geojsonKeyRef = useRef(0)
  const featureGroupRef = useRef(null)
  const fileInputRef = useRef(null)
  const dragCounterRef = useRef(0)
  const featureLayerRef = useRef(new Map())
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
      const latlng = labelAnchor(feature?.geometry)
      if (latlng) labels.push({ latlng, text: text.length > 40 ? `${text.slice(0, 39)}…` : text })
    })
    return labels
  }, [featureCollection.features, featureLabel, labelProperty, showMapLabels])

  const renderCollection = useMemo(() => {
    return {
      type: 'FeatureCollection',
      features: featureCollection.features.map((feature, index) => ({
        ...feature,
        properties: {
          ...(feature?.properties ?? {}),
          [INTERNAL_INDEX_KEY]: index,
        },
      })),
    }
  }, [featureCollection])

  const styleFeature = useCallback((feature) => {
    const color = featureStrokeColor(feature)
    return {
      color,
      weight: 3,
      opacity: 0.95,
      fillColor: color,
      fillOpacity: 0.14,
    }
  }, [])

  const pointToLayer = useCallback((feature, latlng) => {
    const color = featureStrokeColor(feature)
    return L.circleMarker(latlng, {
      radius: 6,
      color,
      weight: 2,
      fillColor: color,
      fillOpacity: 0.78,
    })
  }, [])

  const onEachFeature = useCallback((feature, layer) => {
    const idx = feature?.properties?.[INTERNAL_INDEX_KEY]
    if (typeof idx === 'number') {
      featureLayerRef.current.set(idx, layer)
      layer.on('click', (event) => {
        L.DomEvent.stopPropagation(event)
        setSelectedFeatureIndex(idx)
      })
    }
  }, [])

  const registerDrawApi = useCallback((api) => {
    drawApiRef.current = api
  }, [])

  // A single shape auto-finishes and disables itself, so clear the active button state
  const handleDrawFinished = useCallback(() => {
    setInteractionMode(null)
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
    drawApiRef.current?.toggleDelete(next === 'delete')
    setInteractionMode(next)
  }

  const confirmInteraction = () => {
    if (interactionMode === 'edit') drawApiRef.current?.saveEdit()
    if (interactionMode === 'delete') drawApiRef.current?.saveDelete()
    setInteractionMode(null)
  }

  const cancelInteraction = () => {
    drawApiRef.current?.stopActive()
    drawApiRef.current?.toggleEdit(false)
    drawApiRef.current?.toggleDelete(false)
    setInteractionMode(null)
  }

  const loadEditorText = useCallback((text) => {
    setGeojsonText(text)
    setEditorVersion((v) => v + 1)
    setEditorHasText(text.trim().length > 0)
  }, [])

  const syncTextAndMap = useCallback((nextCollection, displayText = null) => {
    geojsonKeyRef.current += 1
    setGeojson(nextCollection)
    setSelectedFeatureIndex(null)
    if (displayText !== false) loadEditorText(displayText ?? JSON.stringify(nextCollection, null, 2))
    setBounds(computeBounds(nextCollection))
    setFitKey((k) => k + 1)
  }, [loadEditorText])

  const syncFromLayers = useCallback(() => {
    const group = featureGroupRef.current
    if (!group) return

    const nextCollection = featureCollectionFromGroup(group)
    // Drop the raw drawn/edited layers — the <GeoJSON> re-render below repopulates the group from state
    group.clearLayers()
    syncTextAndMap(nextCollection)
    setError(null)
  }, [syncTextAndMap])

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
    geojsonKeyRef.current += 1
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

  const activeBaseMap = BASEMAPS[baseMap] ?? BASEMAPS.osm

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
                {interactionMode === 'edit' ? 'Drag the handles to reshape features.' :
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
            <MapContainer center={[0, 0]} zoom={2} preferCanvas style={{ height: '100%', width: '100%' }}>
              <TileLayer attribution={activeBaseMap.attribution} url={activeBaseMap.url} />
              <FeatureGroup ref={featureGroupRef}>
                <DrawEngine
                  featureGroupRef={featureGroupRef}
                  onChange={syncFromLayers}
                  onDrawFinished={handleDrawFinished}
                  registerApi={registerDrawApi}
                />
                <GeoJSON
                  key={geojsonKeyRef.current}
                  data={renderCollection}
                  style={styleFeature}
                  smoothFactor={2}
                  pointToLayer={pointToLayer}
                  onEachFeature={onEachFeature}
                />
              </FeatureGroup>
              <MapFitter bounds={bounds} fitKey={fitKey} />
              <MapFeatureSelection selectedFeatureIndex={selectedFeatureIndex} featureLayerRef={featureLayerRef} />
              <MapSelectionFocus focusRequest={focusRequest} featureLayerRef={featureLayerRef} />
              <MapLabels labels={mapLabels} />
              <MapClickDeselect enabled={!interactionMode} onDeselect={clearSelection} />
              <MapInvalidator visible={mobilePane === 'map'} />
            </MapContainer>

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
