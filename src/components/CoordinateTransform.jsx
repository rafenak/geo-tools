import { useState } from 'react'
import proj4 from 'proj4'

function CoordinateTransform() {
  const [inputX, setInputX] = useState('')
  const [inputY, setInputY] = useState('')
  const [fromCRS, setFromCRS] = useState('EPSG:4326')
  const [toCRS, setToCRS] = useState('EPSG:3857')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  // Common coordinate reference systems
  const commonCRS = [
    { code: 'EPSG:4326', name: 'WGS 84 (Lat/Long)', def: '+proj=longlat +datum=WGS84 +no_defs' },
    { code: 'EPSG:3857', name: 'Web Mercator', def: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +wktext +no_defs' },
    { code: 'EPSG:4269', name: 'NAD83 (Lat/Long)', def: '+proj=longlat +datum=NAD83 +no_defs' },
    { code: 'EPSG:3395', name: 'World Mercator', def: '+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs' },
    { code: 'EPSG:32633', name: 'WGS 84 / UTM zone 33N', def: '+proj=utm +zone=33 +datum=WGS84 +units=m +no_defs' },
    { code: 'AUTO:42004', name: 'AUTO Transverse Mercator', def: '+proj=tmerc +lat_0=0 +lon_0=0 +k=0.9996 +x_0=500000 +y_0=0 +datum=WGS84 +units=m +no_defs' },
    ...Array.from({ length: 60 }, (_, index) => ({ code: `EPSG:${32601 + index}`, name: `WGS 84 / UTM zone ${index + 1}N`, def: `+proj=utm +zone=${index + 1} +datum=WGS84 +units=m +no_defs` })),
    ...Array.from({ length: 60 }, (_, index) => ({ code: `EPSG:${32701 + index}`, name: `WGS 84 / UTM zone ${index + 1}S`, def: `+proj=utm +zone=${index + 1} +south +datum=WGS84 +units=m +no_defs` })),
  ]

  const transformCoordinates = () => {
    try {
      setError(null)
      const x = parseFloat(inputX)
      const y = parseFloat(inputY)

      if (isNaN(x) || isNaN(y)) {
        throw new Error('Please enter valid numbers')
      }

      const fromProj = commonCRS.find(c => c.code === fromCRS)?.def || fromCRS
      const toProj = commonCRS.find(c => c.code === toCRS)?.def || toCRS

      const transformed = proj4(fromProj, toProj, [x, y])

      setResult({
        original: { x, y },
        transformed: { x: transformed[0], y: transformed[1] },
        fromCRS,
        toCRS
      })
    } catch (e) {
      setError('Transformation error: ' + e.message)
      setResult(null)
    }
  }

  const loadExample = () => {
    setInputX('-74.0060')
    setInputY('40.7128')
    setFromCRS('EPSG:4326')
    setToCRS('EPSG:3857')
  }

  const swapCRS = () => {
    const temp = fromCRS
    setFromCRS(toCRS)
    setToCRS(temp)
    
    if (result) {
      setInputX(result.transformed.x.toString())
      setInputY(result.transformed.y.toString())
    }
  }

  return (
    <div className="tool-container">
      <h2>Transform Coordinates</h2>
      <p className="description">Convert coordinates between different coordinate reference systems</p>

      <div className="form-grid">
        <div className="form-group">
          <label>Input X / Longitude</label>
          <input
            type="number"
            step="any"
            value={inputX}
            onChange={(e) => setInputX(e.target.value)}
            placeholder="X coordinate"
          />
        </div>

        <div className="form-group">
          <label>Input Y / Latitude</label>
          <input
            type="number"
            step="any"
            value={inputY}
            onChange={(e) => setInputY(e.target.value)}
            placeholder="Y coordinate"
          />
        </div>

        <div className="form-group">
          <label>From CRS</label>
          <select value={fromCRS} onChange={(e) => setFromCRS(e.target.value)}>
            {commonCRS.map(crs => (
              <option key={crs.code} value={crs.code}>
                {crs.code} - {crs.name}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>To CRS</label>
          <select value={toCRS} onChange={(e) => setToCRS(e.target.value)}>
            {commonCRS.map(crs => (
              <option key={crs.code} value={crs.code}>
                {crs.code} - {crs.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="button-group">
        <button onClick={transformCoordinates} className="btn-primary">
          Transform
        </button>
        <button onClick={swapCRS} className="btn-secondary">
          Swap CRS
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

      {result && !error && (
        <div className="result-box">
          <h3>Transformation Results</h3>
          <div className="result-item">
            <strong>Original ({result.fromCRS}):</strong>
            <div className="coordinate-display">
              X: {result.original.x} <br />
              Y: {result.original.y}
            </div>
          </div>
          <div className="result-item">
            <strong>Transformed ({result.toCRS}):</strong>
            <div className="coordinate-display">
              X: {result.transformed.x.toFixed(6)} <br />
              Y: {result.transformed.y.toFixed(6)}
            </div>
          </div>
          <div className="result-item">
            <strong>As Array:</strong>
            <code>[{result.transformed.x.toFixed(6)}, {result.transformed.y.toFixed(6)}]</code>
          </div>
        </div>
      )}
    </div>
  )
}

export default CoordinateTransform
