const toolGuides = [
  {
    title: 'BBox → Lat/Long',
    icon: '▣',
    purpose: 'Find the center point of a geographic bounding box.',
    steps: ['Enter west, south, east, and north values in the quick input, or use the four coordinate fields.', 'Select Convert to Center Point.', 'Review the center latitude and longitude and the map preview.'],
    input: 'Four decimal-degree values in the order west, south, east, north. Example: -74.05, 40.68, -73.90, 40.88.',
    output: 'The center coordinate and a map showing the bounding box.'
  },
  {
    title: 'Lat/Long → BBox',
    icon: '⌖',
    purpose: 'Create a bounding box around a center coordinate using a distance.',
    steps: ['Enter the center longitude and latitude.', 'Enter the desired width and height or distance values.', 'Select Generate BBox.', 'Copy the west, south, east, and north values from the result.'],
    input: 'WGS84 decimal degrees plus a distance in the displayed unit.',
    output: 'A bounding box, its four corners, and a map preview.'
  },
  {
    title: 'Map Plotter',
    icon: '⊙',
    purpose: 'Read a coordinate from the map or plot a point and bounding box.',
    steps: ['Choose Point or BBox.', 'For a point, click anywhere on the map or enter latitude and longitude.', 'For a BBox, drag across the map or enter west, south, east, and north.', 'Use Copy decimal or Copy DMS when a point is selected.'],
    input: 'Map clicks or decimal-degree coordinates.',
    output: 'A marker or rectangle, decimal coordinates, and DMS coordinates for points.'
  },
  {
    title: 'Measure & Convert',
    icon: '⌁',
    purpose: 'Measure locations and convert between decimal degrees and degrees/minutes/seconds.',
    steps: ['Open Measure and choose Distance & Bearing or Area & Perimeter.', 'For distance, click two points to calculate distance, bearing, and midpoint.', 'For area, use the polygon draw tool to create a shape, then use its edit or delete controls to refine it.', 'Open DMS Converter for coordinate conversion.', 'Enter values such as 40° 42\' 46.08" N or decimal values, then select Convert.'],
    input: 'Map clicks, or latitude and longitude in decimal/DMS notation.',
    output: 'Distance, bearing, midpoint, area, perimeter, and converted coordinates.'
  },
  {
    title: 'Transform Coords',
    icon: '↔',
    purpose: 'Transform a coordinate between supported coordinate reference systems.',
    steps: ['Enter X and Y. For EPSG:4326, X is longitude and Y is latitude.', 'Choose the source CRS and destination CRS, including any WGS84 UTM zone from 1N through 60N or 1S through 60S.', 'Select Transform.', 'Use Swap CRS to reverse the conversion.'],
    input: 'A numeric X/Y coordinate and EPSG or supported projection selections.',
    output: 'The transformed X/Y coordinate and array representation.'
  },
  {
    title: 'Advanced GIS',
    icon: '◇',
    purpose: 'Run geometry operations, inspect routes, and convert common geospatial files.',
    steps: ['Choose Geometry, Routes, or Converters.', 'Paste the requested input format into the Input box.', 'For Routes, set the gap threshold, run the analysis, and inspect the map: disconnected segments are highlighted in red.', 'Choose the operation and enter any distance or tolerance value.', 'Run the operation and inspect the generated output.', 'Use Download output to save the result.'],
    input: 'GeoJSON for geometry and route operations; KML, WKT, CSV, or SHP/DBF files for conversions.',
    output: 'GeoJSON, KML, WKT, CSV, route diagnostics, a highlighted route map, bounds, buffers, simplified geometry, or split segments. KML conversion supports Point, LineString, Polygon, and their multi-geometry equivalents.'
  },
  {
    title: 'GeoJSON Viewer',
    icon: '◫',
    purpose: 'View, inspect, edit, and style GeoJSON features on a map.',
    steps: ['Paste GeoJSON or load a .json/.geojson file.', 'Select a feature in the feature list to inspect its properties.', 'Edit geometry or properties in the editor when needed.', 'Use the available export or save action to keep your changes.'],
    input: 'A GeoJSON geometry, Feature, or FeatureCollection.',
    output: 'An interactive map, feature list, properties, geometry details, and edited GeoJSON.'
  },
  {
    title: 'WKT Viewer',
    icon: '◇',
    purpose: 'Parse Well-Known Text geometry and display it on a map.',
    steps: ['Paste a WKT value such as POINT, LINESTRING, or POLYGON.', 'Select the parse or view action.', 'Inspect the geometry on the map and review its parsed structure.', 'Use GeoJSON conversion when you need a portable feature format.'],
    input: 'Valid WKT geometry text.',
    output: 'A map visualization and parsed geometry representation.'
  },
  {
    title: 'Shapefile Viewer',
    icon: '▤',
    purpose: 'Inspect shapefile data directly in the browser.',
    steps: ['Choose the .shp file and its matching .dbf file when attributes are available.', 'Wait for the features to load.', 'Select features to inspect their geometry and properties.', 'Use the conversion action in Advanced GIS when you need GeoJSON output.'],
    input: 'A matching Shapefile set, commonly .shp and .dbf, with optional supporting files.',
    output: 'A map, feature count, geometry display, and attribute properties.'
  }
]

function HowToUse() {
  return (
    <div className="tool-container how-to-use">
      <div className="tool-heading-row">
        <div>
          <span className="guide-kicker">Documentation</span>
          <h2>How to use Geo Tools</h2>
          <p className="description">A practical guide to choosing the right utility, entering data, and understanding the result.</p>
        </div>
      </div>

      <div className="guide-start"><strong>Quick start</strong><span>Use decimal degrees unless a tool explicitly asks for another format.</span><span>Longitude comes first in GeoJSON, WKT, and CSV output: [longitude, latitude].</span><span>All processing happens in your browser; files are not uploaded by this app.</span></div>

      <div className="guide-grid">
        {toolGuides.map((guide, index) => (
          <article className="guide-card" key={guide.title}>
            <div className="guide-card-heading"><span className="guide-icon" aria-hidden="true">{guide.icon}</span><div><span className="guide-number">{String(index + 1).padStart(2, '0')}</span><h3>{guide.title}</h3></div></div>
            <p className="guide-purpose">{guide.purpose}</p>
            <h4>Steps</h4>
            <ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            <div className="guide-detail"><strong>Input</strong><span>{guide.input}</span><strong>Result</strong><span>{guide.output}</span></div>
          </article>
        ))}
      </div>

      <section className="guide-reference">
        <h3>Coordinate reference</h3>
        <div className="guide-reference-grid"><div><strong>Latitude</strong><span>-90 to 90. North is positive; south is negative.</span></div><div><strong>Longitude</strong><span>-180 to 180. East is positive; west is negative.</span></div><div><strong>GeoJSON order</strong><span>Coordinates are [longitude, latitude], not [latitude, longitude].</span></div><div><strong>EPSG:4326</strong><span>WGS84 geographic coordinates, normally entered as X longitude and Y latitude.</span></div></div>
      </section>
    </div>
  )
}

export default HowToUse
