import { useMemo, useRef, useState, useEffect, useCallback, useDeferredValue } from 'react'
import { MapContainer, TileLayer, GeoJSON, FeatureGroup, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw/dist/leaflet.draw.css'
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

function MapSelectionFocus({ selectedFeatureIndex, featureLayerRef }) {
  const map = useMap()

  useEffect(() => {
    if (selectedFeatureIndex === null) return

    const layer = featureLayerRef.current.get(selectedFeatureIndex)
    if (!layer) return

    if (typeof layer.bringToFront === 'function') {
      layer.bringToFront()
    }

    if (typeof layer.getBounds === 'function') {
      const bounds = layer.getBounds()
      if (bounds?.isValid?.()) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 })
        return
      }
    }

    if (typeof layer.getLatLng === 'function') {
      const latlng = layer.getLatLng()
      map.flyTo(latlng, Math.max(map.getZoom(), 16), { duration: 0.45 })
    }
  }, [map, selectedFeatureIndex, featureLayerRef])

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
const MAP_SELECTED_COLOR = '#2563eb'
const FEATURE_ROW_HEIGHT = 58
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
      features.push(output)
    }
  })

  return { type: 'FeatureCollection', features }
}

function GeoJSONViewer() {
  const [geojsonText, setGeojsonText] = useState('')
  const [geojson, setGeojson] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  const [baseMap, setBaseMap] = useState('osm')
  const [rightTab, setRightTab] = useState('json')
  const [mobilePane, setMobilePane] = useState('map')
  const [searchTerm, setSearchTerm] = useState('')
  const [featureListScrollTop, setFeatureListScrollTop] = useState(0)
  const [featureListHeight, setFeatureListHeight] = useState(640)
  const [tableScrollTop, setTableScrollTop] = useState(0)
  const [tableHeight, setTableHeight] = useState(480)
  const [selectedFeatureIndex, setSelectedFeatureIndex] = useState(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [interactionMode, setInteractionMode] = useState(null)
  const geojsonKeyRef = useRef(0)
  const featureGroupRef = useRef(null)
  const fileInputRef = useRef(null)
  const dragCounterRef = useRef(0)
  const featureLayerRef = useRef(new Map())
  const drawApiRef = useRef(null)
  const featureListRef = useRef(null)
  const tableRef = useRef(null)
  const deferredSearchTerm = useDeferredValue(searchTerm)

  const featureCollection = useMemo(() => geojson ?? { type: 'FeatureCollection', features: [] }, [geojson])
  const featureCount = featureCollection.features.length

  useEffect(() => {
    setFeatureListScrollTop(0)
    setTableScrollTop(0)
    featureListRef.current?.scrollTo({ top: 0 })
    tableRef.current?.scrollTo({ top: 0 })
  }, [featureCollection])

  useEffect(() => {
    const container = featureListRef.current
    if (!container) return undefined
    const updateHeight = () => setFeatureListHeight(container.clientHeight)
    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(container)
    return () => observer.disconnect()
  }, [featureCount])

  useEffect(() => {
    const container = tableRef.current
    if (!container || rightTab !== 'table') return undefined
    const updateHeight = () => setTableHeight(container.clientHeight)
    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(container)
    return () => observer.disconnect()
  }, [rightTab, featureCount])

  const renderCollection = useMemo(() => {
    return {
      type: 'FeatureCollection',
      features: featureCollection.features.map((feature, index) => ({
        ...feature,
        properties: {
          ...(feature?.properties ?? {}),
          __geoioIndex: index,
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
    const idx = feature?.properties?.__geoioIndex
    if (typeof idx === 'number') {
      featureLayerRef.current.set(idx, layer)
      layer.on('click', () => {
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

  const loadExample = () => {
    const next = JSON.stringify(EXAMPLE, null, 2)
    setGeojsonText(next)
    applyTextToMap(next)
  }

  const syncTextAndMap = useCallback((nextCollection) => {
    geojsonKeyRef.current += 1
    setGeojson(nextCollection)
    setGeojsonText(JSON.stringify(nextCollection, null, 2))
    setBounds(computeBounds(nextCollection))
    setFitKey((k) => k + 1)
  }, [])

  const syncFromLayers = useCallback(() => {
    const group = featureGroupRef.current
    if (!group) return

    const nextCollection = featureCollectionFromGroup(group)
    // Drop the raw drawn/edited layers — the <GeoJSON> re-render below repopulates the group from state
    group.clearLayers()
    syncTextAndMap(nextCollection)
    setError(null)
  }, [syncTextAndMap])

  const applyTextToMap = useCallback((rawText = geojsonText) => {
    setError(null)
    setLoading(true)

    // Defer parsing so loading state paints immediately for larger documents.
    setTimeout(() => {
      try {
        const parsed = JSON.parse(rawText)
        const normalized = asFeatureCollection(parsed)
        syncTextAndMap(normalized)
      } catch (e) {
        setError('Invalid GeoJSON: ' + e.message)
      } finally {
        setLoading(false)
      }
    }, 0)
  }, [geojsonText, syncTextAndMap])

  const clearAll = () => {
    const empty = { type: 'FeatureCollection', features: [] }
    geojsonKeyRef.current += 1
    setGeojson(empty)
    setGeojsonText(JSON.stringify(empty, null, 2))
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
      setGeojsonText(content)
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

  const geometryTypes = [...new Set(featureCollection.features.map((f) => f?.geometry?.type).filter(Boolean))]

  const activeBaseMap = BASEMAPS[baseMap] ?? BASEMAPS.osm

  const tableColumns = useMemo(() => {
    const reserved = new Set(['sequence'])
    const keys = new Set()
    featureCollection.features.forEach((feature) => {
      Object.keys(feature?.properties ?? {}).forEach((key) => {
        if (!reserved.has(key)) keys.add(key)
      })
    })
    return Array.from(keys).slice(0, 8)
  }, [featureCollection.features])

  const filteredTableRows = useMemo(() => {
    const query = deferredSearchTerm.trim().toLowerCase()
    const rows = []

    featureCollection.features.forEach((feature, index) => {
      if (query) {
        const haystack = [
          String(index + 1),
          feature?.geometry?.type ?? '',
          feature?.properties?.name ?? '',
          JSON.stringify(feature?.properties ?? {}),
        ].join(' ').toLowerCase()
        if (!haystack.includes(query)) return
      }

      rows.push({
        index,
        geometry: feature?.geometry?.type ?? 'Unknown',
        properties: feature?.properties ?? {},
      })
    })

    return rows
  }, [deferredSearchTerm, featureCollection.features])

  const featureWindowStart = Math.max(0, Math.floor(featureListScrollTop / FEATURE_ROW_HEIGHT) - VIRTUAL_LIST_OVERSCAN)
  const featureWindowEnd = Math.min(
    featureCount,
    featureWindowStart + Math.ceil(featureListHeight / FEATURE_ROW_HEIGHT) + VIRTUAL_LIST_OVERSCAN * 2,
  )
  const tableWindowStart = Math.max(0, Math.floor(tableScrollTop / TABLE_ROW_HEIGHT) - VIRTUAL_LIST_OVERSCAN)
  const tableWindowEnd = Math.min(
    filteredTableRows.length,
    tableWindowStart + Math.ceil(tableHeight / TABLE_ROW_HEIGHT) + VIRTUAL_LIST_OVERSCAN * 2,
  )
  const virtualTableRows = filteredTableRows.slice(tableWindowStart, tableWindowEnd)

  const activeFeature =
    selectedFeatureIndex === null
      ? null
      : featureCollection.features[selectedFeatureIndex] ?? null

  const selectFeature = (index) => {
    setSelectedFeatureIndex(index)
    setMobilePane('map')
  }

  return (
    <div className="tool-container geoio-layout">
      <div className="geoio-topbar">
        <div className="geoio-heading">
          <h2>GeoJSON Viewer</h2>
          <span className="geoio-feature-badge">{featureCount.toLocaleString()} {featureCount === 1 ? 'feature' : 'features'}</span>
        </div>
        <div className="geoio-toolbar-actions">
          <button onClick={exportFile} className="btn-secondary" disabled={loading || featureCount === 0}>Export</button>
          <button onClick={loadExample} className="btn-secondary" disabled={loading}>Example</button>
          <button onClick={clearAll} className="btn-secondary" disabled={loading}>Clear</button>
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
          <div className="geoio-panel-header">Layers <span>{featureCount.toLocaleString()}</span></div>
          <div className="geoio-import-panel">
            <p>Draw on the map, paste GeoJSON, or import a file.</p>
            <button onClick={triggerImport} className="btn-primary" disabled={loading}>Import GeoJSON</button>
          </div>
          <div
            ref={featureListRef}
            className="geoio-feature-list"
            onScroll={(event) => setFeatureListScrollTop(event.currentTarget.scrollTop)}
          >
            {featureCollection.features.length === 0 && (
              <div className="geoio-empty">
                <span className="geoio-empty-icon" aria-hidden="true">◈</span>
                No layers yet—draw on the map or import a file to get started.
              </div>
            )}
            <div className="geoio-virtual-list" style={{ height: `${featureCount * FEATURE_ROW_HEIGHT}px` }}>
            <div className="geoio-virtual-list-content" style={{ transform: `translateY(${featureWindowStart * FEATURE_ROW_HEIGHT}px)` }}>
            {featureCollection.features.slice(featureWindowStart, featureWindowEnd).map((feature, offset) => {
              const index = featureWindowStart + offset
              const geometryLabel = feature?.geometry?.type ?? 'Unknown'
              const label = feature?.properties?.name || feature?.properties?.label || geometryLabel
              return (
                <button
                  key={`${geometryLabel}-${index}`}
                  className={`geoio-feature-item ${selectedFeatureIndex === index ? 'active' : ''}`}
                  onClick={() => selectFeature(index)}
                >
                  <span className="geoio-dot" style={{ background: geometryColor(geometryLabel) }} aria-hidden="true" />
                  <span className="geoio-feature-item-text">
                    <strong>{label}</strong>
                    <em>{geometryLabel}</em>
                  </span>
                </button>
              )
            })}
            </div>
            </div>
          </div>
        </aside>

        <section className={`geoio-center ${mobilePane === 'map' ? 'is-mobile-active' : ''}`}>
          <div className="geoio-map-toolbar">
            <div className="geoio-basemap-switch">
              <span className={`geoio-basemap-preview ${baseMap}`} aria-hidden="true" />
              <label className="geoio-basemap-label" htmlFor="geoio-basemap">
                <span>Base map</span>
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
            </div>
            <div className="geoio-map-meta">
              <span>{featureCount.toLocaleString()} features</span>
              <span>{geometryTypes.length ? geometryTypes.join(', ') : 'No geometry'}</span>
            </div>
          </div>

          <div className="geoio-draw-toolbar" role="toolbar" aria-label="Drawing tools">
            <div className="geoio-draw-tools">
              <button className={interactionMode === 'marker' ? 'active' : ''} onClick={() => selectDrawTool('marker')} disabled={loading} title="Draw a marker">Marker</button>
              <button className={interactionMode === 'circlemarker' ? 'active' : ''} onClick={() => selectDrawTool('circlemarker')} disabled={loading} title="Draw a point">Point</button>
              <button className={interactionMode === 'polyline' ? 'active' : ''} onClick={() => selectDrawTool('polyline')} disabled={loading} title="Draw a line">Line</button>
              <button className={interactionMode === 'polygon' ? 'active' : ''} onClick={() => selectDrawTool('polygon')} disabled={loading} title="Draw a polygon">Polygon</button>
              <button className={interactionMode === 'rectangle' ? 'active' : ''} onClick={() => selectDrawTool('rectangle')} disabled={loading} title="Draw a rectangle">Rectangle</button>
              <button className={interactionMode === 'circle' ? 'active' : ''} onClick={() => selectDrawTool('circle')} disabled={loading} title="Draw a circle">Circle</button>
              {(interactionMode === 'polyline' || interactionMode === 'polygon') && (
                <>
                  <button className="geoio-draw-confirm" onClick={() => drawApiRef.current?.finishShape()}>Finish</button>
                  <button onClick={() => drawApiRef.current?.undoVertex()}>Undo point</button>
                </>
              )}
            </div>
            <div className="geoio-draw-tools">
              <button className={interactionMode === 'edit' ? 'active' : ''} onClick={toggleEditMode} disabled={loading || featureCount === 0} title="Edit layers">Edit</button>
              <button className={interactionMode === 'delete' ? 'active' : ''} onClick={toggleDeleteMode} disabled={loading || featureCount === 0} title="Delete layers">Delete</button>
              {(interactionMode === 'edit' || interactionMode === 'delete') && (
                <>
                  <button className="geoio-draw-confirm" onClick={confirmInteraction}>Save</button>
                  <button onClick={cancelInteraction}>Cancel</button>
                </>
              )}
            </div>
          </div>

          {interactionMode && !['edit', 'delete'].includes(interactionMode) && (
            <div className="geoio-draw-status" aria-live="polite">
              {interactionMode === 'rectangle' ? 'Drag on the map to draw a rectangle.' :
                interactionMode === 'circle' ? 'Drag on the map to draw a circle.' :
                  interactionMode === 'marker' || interactionMode === 'circlemarker' ? 'Click the map to place a point.' :
                    'Click on the map to add points, then select Finish.'}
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
              <MapSelectionFocus selectedFeatureIndex={selectedFeatureIndex} featureLayerRef={featureLayerRef} />
              <MapInvalidator visible />
            </MapContainer>

            {isDraggingFile && (
              <div className="geoio-drop-overlay">
                <div className="geoio-drop-card">Drop GeoJSON file to import</div>
              </div>
            )}
          </div>
        </section>

        <aside className={`geoio-right ${mobilePane === 'data' ? 'is-mobile-active' : ''}`}>
          <div className="geoio-right-tabs">
            <button className={rightTab === 'json' ? 'active' : ''} onClick={() => setRightTab('json')}>JSON</button>
            <button className={rightTab === 'table' ? 'active' : ''} onClick={() => setRightTab('table')}>Table</button>
          </div>

          <div className="geoio-right-search">
            {rightTab === 'json' && (
              <>
                <span className="geoio-editor-label">Feature collection</span>
                <button onClick={() => applyTextToMap()} className="btn-primary" disabled={loading || !geojsonText.trim()}>
                  {loading ? 'Applying…' : 'Apply changes'}
                </button>
              </>
            )}
            {rightTab === 'table' && (
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  setTableScrollTop(0)
                  tableRef.current?.scrollTo({ top: 0 })
                }}
                placeholder="Filter features"
              />
            )}
          </div>

          {rightTab === 'json' ? (
            <textarea
              value={geojsonText}
              onChange={(e) => setGeojsonText(e.target.value)}
              placeholder='{"type": "FeatureCollection", "features": []}'
              className="geoio-json-textarea"
            />
          ) : (
            <div ref={tableRef} className="geoio-table-wrap" onScroll={(event) => setTableScrollTop(event.currentTarget.scrollTop)}>
              <table className="geoio-table">
                <thead>
                  <tr>
                    <th>Geometry</th>
                    <th>Seq</th>
                    {tableColumns.map((column) => (
                      <th key={`head-${column}`}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredTableRows.length === 0 && (
                    <tr>
                      <td colSpan={2 + tableColumns.length} className="geoio-table-empty">No matching features</td>
                    </tr>
                  )}
                  {tableWindowStart > 0 && (
                    <tr className="geoio-table-spacer" aria-hidden="true">
                      <td colSpan={2 + tableColumns.length} style={{ height: `${tableWindowStart * TABLE_ROW_HEIGHT}px` }} />
                    </tr>
                  )}
                  {virtualTableRows.map((row) => {
                    return (
                      <tr
                        key={`row-${row.index}`}
                        className={selectedFeatureIndex === row.index ? 'active' : ''}
                        onClick={() => selectFeature(row.index)}
                      >
                        <td>
                          <span className="geoio-dot" style={{ background: geometryColor(row.geometry) }} aria-hidden="true" />
                          {row.geometry}
                        </td>
                        <td>{row.index + 1}</td>
                        {tableColumns.map((column) => {
                          const value = row.properties[column]
                          const display =
                            value === null || value === undefined
                              ? '-'
                              : typeof value === 'object'
                                ? JSON.stringify(value)
                                : String(value)
                          return <td key={`cell-${row.index}-${column}`}>{display}</td>
                        })}
                      </tr>
                    )
                  })}
                  {tableWindowEnd < filteredTableRows.length && (
                    <tr className="geoio-table-spacer" aria-hidden="true">
                      <td colSpan={2 + tableColumns.length} style={{ height: `${(filteredTableRows.length - tableWindowEnd) * TABLE_ROW_HEIGHT}px` }} />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeFeature && (
            <div className="geoio-active-feature">
              <span className="geoio-dot" style={{ background: geometryColor(activeFeature?.geometry?.type) }} aria-hidden="true" />
              Selected #{selectedFeatureIndex + 1} · {activeFeature?.geometry?.type ?? 'Unknown'}
            </div>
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
