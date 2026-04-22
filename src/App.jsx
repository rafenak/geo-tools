import { useState, useEffect } from 'react'
import './App.css'
import BBoxToLatLong from './components/BBoxToLatLong'
import LatLongToBBox from './components/LatLongToBBox'
import GeoJSONViewer from './components/GeoJSONViewer'
import WKTViewer from './components/WKTViewer'
import CoordinateTransform from './components/CoordinateTransform'
import ShapefileViewer from './components/ShapefileViewer'

const tabs = [
  { id: 'bbox-to-latlong',      icon: '⬛', label: 'BBox → Lat/Long',       desc: 'Bounding box to center point' },
  { id: 'latlong-to-bbox',      icon: '📍', label: 'Lat/Long → BBox',       desc: 'Coordinates to bounding box' },
  { id: 'geojson-viewer',       icon: '🗺️',  label: 'GeoJSON Viewer',        desc: 'Visualize GeoJSON on a map' },
  { id: 'wkt-viewer',           icon: '📐', label: 'WKT Viewer',            desc: 'Well-known text geometry' },
  { id: 'coordinate-transform', icon: '🔄', label: 'Transform Coords',      desc: 'Convert between projections' },
  { id: 'shapefile-viewer',     icon: '📂', label: 'Shapefile Viewer',      desc: 'Visualize .shp + .dbf files' },
]

function App() {
  const [activeTab, setActiveTab] = useState('bbox-to-latlong')
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  return (
    <div className="app">
      {/* ── Header ── */}
      <header className="topbar">
        <div className="topbar-brand">
          <span className="topbar-brand-icon">🌍</span>
          <span className="topbar-brand-name">Geo Tools</span>
          <span className="topbar-brand-tag">v1.0</span>
        </div>
        <div className="topbar-center">
          <span className="topbar-subtitle">Coordinate &amp; Geometry Utilities</span>
        </div>
        <div className="topbar-right">
          <span className="theme-label">{theme === 'dark' ? 'Dark' : 'Light'}</span>
          <button
            className="theme-toggle"
            onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>
      </header>

      {/* ── Body ── */}
      <div className="app-body">
        {/* ── Sidebar ── */}
        <nav className="sidebar" aria-label="Navigation">
          <span className="sidebar-section-label">Tools</span>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              title={tab.desc}
            >
              <span className="tab-icon" aria-hidden="true">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </nav>

        {/* ── Main content ── */}
        <main className="app-content" id="main-content">
          {activeTab === 'bbox-to-latlong'      && <BBoxToLatLong />}
          {activeTab === 'latlong-to-bbox'      && <LatLongToBBox />}
          {activeTab === 'geojson-viewer'       && <GeoJSONViewer />}
          {activeTab === 'wkt-viewer'           && <WKTViewer />}
          {activeTab === 'coordinate-transform' && <CoordinateTransform />}
          {activeTab === 'shapefile-viewer'     && <ShapefileViewer />}
        </main>
      </div>

      {/* ── Footer ── */}
      <footer className="app-footer">
        <span className="footer-copy">© {new Date().getFullYear()} Geo Tools</span>
        <span className="footer-divider">·</span>
        <span className="footer-credit">Developed by <strong>Rafe Nakhuda</strong></span>
        <span className="footer-divider">·</span>
        <span className="footer-version">v1.0</span>
      </footer>
    </div>
  )
}

export default App
