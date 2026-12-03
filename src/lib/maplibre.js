// Shared MapLibre GL helpers used by every map in the app
import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

export { maplibregl }

export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

export const OSM_BASEMAP = {
  tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  attribution: OSM_ATTRIBUTION,
  maxzoom: 19,
}

export const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] }

const BASEMAP_ID = 'basemap'

function basemapSource(basemap) {
  return {
    type: 'raster',
    tiles: basemap.tiles,
    tileSize: 256,
    attribution: basemap.attribution,
    maxzoom: basemap.maxzoom ?? 19,
  }
}

export function rasterStyle(basemap = OSM_BASEMAP) {
  return {
    version: 8,
    sources: { [BASEMAP_ID]: basemapSource(basemap) },
    layers: [{ id: BASEMAP_ID, type: 'raster', source: BASEMAP_ID }],
  }
}

// Swaps the raster base map without touching the data layers drawn on top of it
export function setBasemap(map, basemap) {
  if (map.getLayer(BASEMAP_ID)) map.removeLayer(BASEMAP_ID)
  if (map.getSource(BASEMAP_ID)) map.removeSource(BASEMAP_ID)
  map.addSource(BASEMAP_ID, basemapSource(basemap))
  map.addLayer({ id: BASEMAP_ID, type: 'raster', source: BASEMAP_ID }, map.getStyle().layers[0]?.id)
}

// Creates a north-up MapLibre map inside containerRef. Returns the map once its style has
// loaded (null before that), so callers can add sources and layers straight away.
export function useMapLibre(containerRef, { center = [0, 20], zoom = 1, basemap = OSM_BASEMAP } = {}) {
  const [map, setMap] = useState(null)

  useEffect(() => {
    const instance = new maplibregl.Map({
      container: containerRef.current,
      style: rasterStyle(basemap),
      center,
      zoom,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    })
    instance.touchZoomRotate.disableRotation()
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
    instance.on('load', () => setMap(instance))
    return () => {
      setMap(null)
      instance.remove()
    }
    // The map is created once; later option changes are applied by the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return map
}

// Bounds are [[west, south], [east, north]]. Resizing first keeps the fit correct when the
// container was just made visible.
export function fitToBounds(map, bounds, options = {}) {
  if (!map || !bounds) return
  map.resize()
  try {
    // maxDuration stops long fly animations when jumping from world view to street level
    map.fitBounds(bounds, { padding: 30, maxZoom: 14, maxDuration: 1000, ...options })
  } catch (_) { /* out-of-range coordinates: leave the view alone */ }
}

export function setGeoJSON(map, id, data) {
  const source = map.getSource(id)
  if (source) source.setData(data)
  else map.addSource(id, { type: 'geojson', data })
}

const POLYGONS = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]
const LINES_AND_OUTLINES = ['match', ['geometry-type'], ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'], true, false]
const POINTS = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]

// Adds a GeoJSON source with fill, line and circle layers named `${id}-fill`, `${id}-line`, `${id}-point`.
// `color` may be a plain color or a MapLibre expression.
export function addShapeLayers(map, id, { color, fillOpacity = 0.15, width = 2, data = EMPTY_COLLECTION } = {}) {
  setGeoJSON(map, id, data)
  map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, filter: POLYGONS, paint: { 'fill-color': color, 'fill-opacity': fillOpacity } })
  map.addLayer({
    id: `${id}-line`,
    type: 'line',
    source: id,
    filter: LINES_AND_OUTLINES,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': color, 'line-width': width },
  })
  map.addLayer({
    id: `${id}-point`,
    type: 'circle',
    source: id,
    filter: POINTS,
    paint: { 'circle-radius': 6, 'circle-color': color, 'circle-opacity': 0.8, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 },
  })
}

export function bboxFeature(west, south, east, north) {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
    },
  }
}

export function collectionOf(features) {
  return { type: 'FeatureCollection', features }
}

// [[west, south], [east, north]] for any GeoJSON object, walking coordinates in a loop so
// very large files don't overflow the stack. Returns null when there are no coordinates.
export function geojsonBounds(geojson) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity
  const visit = (coordinate) => {
    const [lng, lat] = coordinate
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
    if (lng < west) west = lng
    if (lng > east) east = lng
    if (lat < south) south = lat
    if (lat > north) north = lat
  }
  const walk = (value) => {
    if (!Array.isArray(value)) return
    if (typeof value[0] === 'number') visit(value)
    else value.forEach(walk)
  }
  const walkGeometry = (geometry) => {
    if (!geometry) return
    if (geometry.type === 'GeometryCollection') geometry.geometries?.forEach(walkGeometry)
    else walk(geometry.coordinates)
  }
  if (geojson?.type === 'FeatureCollection') geojson.features?.forEach((feature) => walkGeometry(feature?.geometry))
  else if (geojson?.type === 'Feature') walkGeometry(geojson.geometry)
  else walkGeometry(geojson)
  return Number.isFinite(west) ? [[west, south], [east, north]] : null
}

function createPinElement() {
  const wrapper = document.createElement('div')
  wrapper.className = 'map-pin'
  const pin = document.createElement('div')
  pin.className = 'coordinate-map-pin'
  pin.appendChild(document.createElement('span'))
  wrapper.appendChild(pin)
  return wrapper
}

// Shows a teardrop pin at each [lng, lat] position. The pin is rotated so its tip sits
// about 17px below its center, hence the offset.
export function useMapPins(map, positions) {
  const key = JSON.stringify(positions ?? [])
  const markersRef = useRef([])

  useEffect(() => {
    if (!map) return undefined
    markersRef.current = JSON.parse(key).map((position) =>
      new maplibregl.Marker({ element: createPinElement(), offset: [0, -17] }).setLngLat(position).addTo(map),
    )
    return () => {
      markersRef.current.forEach((marker) => marker.remove())
      markersRef.current = []
    }
  }, [map, key])
}

// Subscribes to a map event with the latest handler, without re-registering on every render
export function useMapEvent(map, type, handler) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!map) return undefined
    const listener = (event) => handlerRef.current?.(event)
    map.on(type, listener)
    return () => map.off(type, listener)
  }, [map, type])
}
