import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import './App.css'

const BBoxToLatLong      = lazy(() => import('./components/BBoxToLatLong'))
const LatLongToBBox      = lazy(() => import('./components/LatLongToBBox'))
const MapPlotter         = lazy(() => import('./components/MapPlotter'))
const GeoAnalysis        = lazy(() => import('./components/GeoAnalysis'))
const AdvancedTools      = lazy(() => import('./components/AdvancedTools'))
const GeoJSONViewer      = lazy(() => import('./components/GeoJSONViewer'))
const WKTViewer          = lazy(() => import('./components/WKTViewer'))
const CoordinateTransform = lazy(() => import('./components/CoordinateTransform'))
const ShapefileViewer    = lazy(() => import('./components/ShapefileViewer'))
const HowToUse           = lazy(() => import('./components/HowToUse'))

const tabs = [
  { id: 'bbox-to-latlong',      icon: '▣', label: 'BBox → Lat/Long',       desc: 'Bounding box to center point', group: 'Coordinates' },
  { id: 'latlong-to-bbox',      icon: '⌖', label: 'Lat/Long → BBox',       desc: 'Coordinates to bounding box', group: 'Coordinates' },
  { id: 'map-plotter',           icon: '⊙', label: 'Map Plotter',            desc: 'Pick points and plot bounding boxes', group: 'Coordinates' },
  { id: 'geo-analysis',          icon: '⌁', label: 'Measure & Convert',       desc: 'Measure and prepare geospatial data', group: 'Coordinates' },
  { id: 'coordinate-transform', icon: '↔', label: 'Transform Coords',      desc: 'Convert between projections', group: 'Coordinates' },
  { id: 'advanced-tools',        icon: '◇', label: 'Advanced GIS',            desc: 'Geometry, routes, and file conversion', group: 'Data tools' },
  { id: 'geojson-viewer',       icon: '◫', label: 'GeoJSON Viewer',        desc: 'Visualize and edit GeoJSON', group: 'Data tools' },
  { id: 'wkt-viewer',           icon: '◇', label: 'WKT Viewer',            desc: 'Well-known text geometry', group: 'Data tools' },
  { id: 'shapefile-viewer',     icon: '▤', label: 'Shapefile Viewer',      desc: 'Visualize .shp + .dbf files', group: 'Data tools' },
  { id: 'how-to-use',           icon: '?',  label: 'How to Use',            desc: 'Guidance for every utility', group: 'Help' },
]

function App() {
  const [activeTab, setActiveTab] = useState(() => localStorage.getItem('activeTab') || 'bbox-to-latlong')
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const hamburgerRef = useRef(null)

  const closeDrawer = () => {
    hamburgerRef.current?.focus()
    setDrawerOpen(false)
  }

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('activeTab', activeTab)
  }, [activeTab])

  // Close drawer on route change or Escape key
  useEffect(() => { setDrawerOpen(false) }, [activeTab])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeDrawer() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Prevent body scroll while drawer is open
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [drawerOpen])

  const activeTabObj = tabs.find(t => t.id === activeTab)
  const selectTab = (tabId) => {
    setActiveTab(tabId)
    closeDrawer()
  }

  return (
    <div className={`app ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      {/* ── Header ── */}
      <header className="topbar">
        {/* Hamburger — mobile only */}
        <button
          className="hamburger"
          onClick={() => drawerOpen ? closeDrawer() : setDrawerOpen(true)}
          ref={hamburgerRef}
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="mobile-drawer"
        >
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
          <span className={`hamburger-bar ${drawerOpen ? 'open' : ''}`} />
        </button>

        <div className="topbar-brand">
          <button
            className="sidebar-toggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
            title={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
          >
            <span aria-hidden="true">☰</span>
          </button>
          <span className="topbar-brand-icon" aria-hidden="true">
            <span className="brand-compass" />
          </span>
          <span className="topbar-brand-wordmark">
            <span className="topbar-brand-name">Geo Tools</span>
            <span className="topbar-brand-kicker">Precise spatial utilities</span>
          </span>
        </div>
        <div className="topbar-center">
          <span className="topbar-subtitle">Coordinates <b /> Geometry <b /> Data</span>
        </div>
        <div className="topbar-right">
          <span className="theme-label">{theme === 'dark' ? 'Night mode' : 'Day mode'}</span>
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
          onClick={closeDrawer}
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
          <span className="drawer-title">Navigation</span>
          <button
            className="drawer-close"
            onClick={closeDrawer}
            aria-label="Close menu"
          >
            ✕
          </button>
        </div>
        <nav className="drawer-nav">
          {tabs.map((tab, index) => (
            <div key={tab.id} className="drawer-tab-wrap">
              {(index === 0 || tabs[index - 1].group !== tab.group) && <span className="drawer-group-label">{tab.group}</span>}
            <button
              className={`drawer-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => selectTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <span className="drawer-tab-icon" aria-hidden="true">{tab.icon}</span>
              <div className="drawer-tab-text">
                <span className="drawer-tab-label">{tab.label}</span>
                <span className="drawer-tab-desc">{tab.desc}</span>
              </div>
              {activeTab === tab.id && <span className="drawer-tab-check" aria-hidden="true">✓</span>}
            </button>
            </div>
          ))}
        </nav>
      </div>

      {/* ── Body ── */}
      <div className="app-body">
        {/* ── Sidebar (desktop only) ── */}
        <nav className="sidebar" aria-label="Navigation">
          <div className="sidebar-brand-note">
            <span className="sidebar-brand-kicker">A browser-native toolkit</span>
            <span className="sidebar-brand-title">Spatial work, made direct.</span>
            <span className="sidebar-brand-meta">10 utilities / no account</span>
          </div>
          {tabs.map((tab, index) => (
            <div key={tab.id} className="sidebar-tab-wrap">
              {(index === 0 || tabs[index - 1].group !== tab.group) && <span className="sidebar-section-label">{tab.group}</span>}
            <button
              className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => selectTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              title={tab.desc}
            >
              <span className="tab-icon" aria-hidden="true">{tab.icon}</span>
              <span className="tab-label">{tab.label}</span>
            </button>
            </div>
          ))}
        </nav>

        {/* ── Main content ── */}
        <main className={`app-content ${activeTab === 'geojson-viewer' ? 'geoio-page' : ''}`} id="main-content">
          <h1 className="sr-only">Geo Tools: Free GIS and Coordinate Utilities</h1>
          <div className="workspace-context">
            <div>
              <span className="workspace-eyebrow">Current instrument</span>
              <div className="workspace-title-row">
                <span className="workspace-tool-icon" aria-hidden="true">{activeTabObj?.icon}</span>
                <div>
                  <span className="workspace-tool-name">{activeTabObj?.label}</span>
                  <span className="workspace-tool-detail">Spatial calculation workspace</span>
                </div>
              </div>
            </div>
            <span className="workspace-status"><i /> System ready</span>
          </div>
          <Suspense fallback={<div className="lazy-loading">Loading…</div>}>
            {activeTab === 'bbox-to-latlong'      && <BBoxToLatLong />}
            {activeTab === 'latlong-to-bbox'      && <LatLongToBBox />}
            {activeTab === 'map-plotter'           && <MapPlotter />}
            {activeTab === 'geo-analysis'          && <GeoAnalysis />}
            {activeTab === 'advanced-tools'        && <AdvancedTools />}
            {activeTab === 'geojson-viewer'       && <GeoJSONViewer />}
            {activeTab === 'wkt-viewer'           && <WKTViewer />}
            {activeTab === 'coordinate-transform' && <CoordinateTransform />}
            {activeTab === 'shapefile-viewer'     && <ShapefileViewer />}
            {activeTab === 'how-to-use'           && <HowToUse />}
          </Suspense>
        </main>
      </div>

      {/* ── Footer ── */}
      <footer className="app-footer">
        <div className="footer-inner">
          <span className="footer-brand"><span className="footer-brand-mark" aria-hidden="true">+</span><strong>Geo Tools</strong></span>
          <span className="footer-copy">© {new Date().getFullYear()}</span>
          <span className="footer-divider" aria-hidden="true">/</span>
          <span className="footer-credit">Built by <strong>Rafe Nakhuda</strong></span>
          <span className="footer-note">A field suite for the open web</span>
          <span className="footer-status"><i aria-hidden="true" /> Ready</span>
          <span className="footer-version">v1.1</span>
        </div>
      </footer>
    </div>
  )
}

export default App
