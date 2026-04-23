import { useState, useEffect, lazy, Suspense } from 'react'
import './App.css'

const BBoxToLatLong      = lazy(() => import('./components/BBoxToLatLong'))
const LatLongToBBox      = lazy(() => import('./components/LatLongToBBox'))
const GeoJSONViewer      = lazy(() => import('./components/GeoJSONViewer'))
const WKTViewer          = lazy(() => import('./components/WKTViewer'))
const CoordinateTransform = lazy(() => import('./components/CoordinateTransform'))
const ShapefileViewer    = lazy(() => import('./components/ShapefileViewer'))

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
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  // Close drawer on route change or Escape key
  useEffect(() => { setDrawerOpen(false) }, [activeTab])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Prevent body scroll while drawer is open
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [drawerOpen])

  const activeTabObj = tabs.find(t => t.id === activeTab)

  return (
    <div className="app">
      {/* ── Header ── */}
      <header className="topbar">
        {/* Hamburger — mobile only */}
        <button
          className="hamburger"
          onClick={() => setDrawerOpen(o => !o)}
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="mobile-drawer"
        >
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
        </button>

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

      {/* ── Mobile drawer overlay ── */}
      {drawerOpen && (
        <div
          className="drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── Mobile drawer ── */}
      <div
        id="mobile-drawer"
        className={`mobile-drawer ${drawerOpen ? 'open' : ''}`}
        aria-hidden={!drawerOpen}
      >
        <div className="drawer-header">
          <span className="drawer-title">Tools</span>
          <button
            className="drawer-close"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
          >
            ✕
          </button>
        </div>
        <nav className="drawer-nav">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              className={`drawer-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <span className="drawer-tab-icon" aria-hidden="true">{tab.icon}</span>
              <div className="drawer-tab-text">
                <span className="drawer-tab-label">{tab.label}</span>
                <span className="drawer-tab-desc">{tab.desc}</span>
              </div>
              {activeTab === tab.id && <span className="drawer-tab-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </nav>
      </div>

      {/* ── Body ── */}
      <div className="app-body">
        {/* ── Sidebar (desktop only) ── */}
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
              <span className="tab-label">{tab.label}</span>
            </button>
          ))}
        </nav>

        {/* ── Main content ── */}
        <main className="app-content" id="main-content">
          {/* Mobile breadcrumb showing active tool */}
          <div className="mobile-active-tool" aria-hidden="true">
            <span>{activeTabObj?.icon}</span>
            <span>{activeTabObj?.label}</span>
          </div>
          <Suspense fallback={<div className="lazy-loading">Loading…</div>}>
            {activeTab === 'bbox-to-latlong'      && <BBoxToLatLong />}
            {activeTab === 'latlong-to-bbox'      && <LatLongToBBox />}
            {activeTab === 'geojson-viewer'       && <GeoJSONViewer />}
            {activeTab === 'wkt-viewer'           && <WKTViewer />}
            {activeTab === 'coordinate-transform' && <CoordinateTransform />}
            {activeTab === 'shapefile-viewer'     && <ShapefileViewer />}
          </Suspense>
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
