# Geo Tools 🌍

A modern web application built with React and Vite for working with geospatial data and coordinates.

## Features

1. **BBox to Lat/Long** - Convert bounding boxes to center coordinates
2. **Lat/Long to BBox** - Generate bounding boxes from center points and distance
3. **GeoJSON Viewer** - Visualize GeoJSON data on an interactive map
4. **WKT Viewer** - Parse and display Well-Known Text geometries
5. **Transform Coordinates** - Convert coordinates between different coordinate reference systems

## Getting Started

### Installation

```bash
npm install
```

### Development

```bash
npm run dev
```

Open your browser and navigate to `http://localhost:5173`

### Build

```bash
npm run build
```

### Preview Production Build

```bash
npm run preview
```

## Technologies Used

- **React 18** - UI framework
- **Vite** - Build tool and dev server
- **Leaflet** - Interactive maps
- **React Leaflet** - React components for Leaflet
- **Proj4js** - Coordinate transformations
- **Wellknown** - WKT parsing

## Usage Examples

### BBox to Lat/Long
Convert a bounding box (min/max longitude and latitude) to its center point.

### Lat/Long to BBox
Enter coordinates and a distance to generate a bounding box around that point.

### GeoJSON Viewer
Paste GeoJSON data to visualize it on an OpenStreetMap base map.

### WKT Viewer
Input WKT formatted geometries (POINT, LINESTRING, POLYGON, etc.) to parse and display.

### Transform Coordinates
Convert between coordinate systems like WGS84, Web Mercator, UTM zones, etc.

## License

MIT
