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
const Home               = lazy(() => import('./components/Home'))

const tabs = [
  { id: 'bbox-to-latlong',      icon: '▣', label: 'BBox → Lat/Long',   desc: 'Bounding box to center point', group: 'Coordinates', sample: '-74.04, 40.67, -73.90, 40.88', keywords: ['center', 'extent'] },
  { id: 'latlong-to-bbox',      icon: '⌖', label: 'Lat/Long → BBox',   desc: 'Coordinates to bounding box', group: 'Coordinates', sample: '40.7128, -74.0060 ± 5 km', keywords: ['buffer', 'extent'] },
  { id: 'map-plotter',          icon: '⊙', label: 'Map Plotter',       desc: 'Pick points and plot bounding boxes', group: 'Coordinates', sample: 'Click map → lat, lon', keywords: ['pick', 'click', 'point'] },
  { id: 'geo-analysis',         icon: '⌁', label: 'Measure & Convert', desc: 'Distance, area, DMS conversion', group: 'Coordinates', sample: '40°42′46″N 74°0′22″W', keywords: ['distance', 'area', 'dms', 'measure'] },
  { id: 'coordinate-transform', icon: '↔', label: 'Transform Coords',  desc: 'Convert between projections', group: 'Coordinates', sample: 'EPSG:4326 → EPSG:3857', keywords: ['utm', 'epsg', 'projection', 'proj4'] },
  { id: 'advanced-tools',       icon: '⬡', label: 'Advanced GIS',      desc: 'Geometry, routes, file conversion', group: 'Data tools', sample: 'buffer · union · KML → GeoJSON', keywords: ['kml', 'csv', 'buffer', 'route', 'turf'] },
  { id: 'geojson-viewer',       icon: '◫', label: 'GeoJSON Viewer',    desc: 'Visualize and edit GeoJSON', group: 'Data tools', sample: '{ "type": "FeatureCollection" }', keywords: ['json', 'draw', 'edit'] },
  { id: 'wkt-viewer',           icon: '◇', label: 'WKT Viewer',        desc: 'Well-known text geometry', group: 'Data tools', sample: 'POLYGON((30 10, 40 40, …))', keywords: ['wkt', 'geometry'] },
  { id: 'shapefile-viewer',     icon: '▤', label: 'Shapefile Viewer',  desc: 'Visualize .shp + .dbf files', group: 'Data tools', sample: 'roads.shp + roads.dbf', keywords: ['shp', 'dbf', 'esri'] },
  { id: 'how-to-use',           icon: '?', label: 'How to Use',        desc: 'Guidance for every utility', group: 'Help', sample: 'Step-by-step guides', keywords: ['help', 'docs', 'guide'] },
]

function App() {
  const [activeTab, setActiveTab] = useState(() => localStorage.getItem('activeTab') || 'home')
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light')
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

  // The GeoJSON workspace needs the full width, so hide the tool sidebar there (the ☰ button still opens it)
  useEffect(() => { setSidebarCollapsed(activeTab === 'geojson-viewer') }, [activeTab])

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

  const isHome = activeTab === 'home'
  const activeTool = tabs.find((t) => t.id === activeTab)

  // Filter the home grid opens with; set by breadcrumb group links
  const [homeFilter, setHomeFilter] = useState('All')

  const selectTab = (tabId) => {
    if (tabId === 'home') setHomeFilter('All')
    setActiveTab(tabId)
    closeDrawer()
  }

  const selectGroup = (group) => {
    setHomeFilter(group)
    setActiveTab('home')
    closeDrawer()
  }

  return (
    <div className={`app ${sidebarCollapsed || isHome ? 'sidebar-collapsed' : ''} ${isHome ? 'is-home' : ''} ${activeTab === 'geojson-viewer' ? 'is-geo' : ''}`}>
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
          {!isHome && <button
            className="sidebar-toggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
            title={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
          >
            <span aria-hidden="true">☰</span>
          </button>}
          <button className="topbar-brand-link" onClick={() => selectTab('home')} aria-label="Geo Tools home">
            <span className="topbar-brand-icon" aria-hidden="true">
              <span className="brand-compass" />
            </span>
            <span className="topbar-brand-name">Geo Tools</span>
          </button>
        </div>
        <nav className="topbar-nav" aria-label="Primary">
          <button className={`topbar-nav-link ${isHome ? 'active' : ''}`} onClick={() => selectTab('home')}>All tools</button>
          <button className={`topbar-nav-link ${activeTab === 'geojson-viewer' ? 'active' : ''}`} onClick={() => selectTab('geojson-viewer')}>GeoJSON</button>
          <button className={`topbar-nav-link ${activeTab === 'coordinate-transform' ? 'active' : ''}`} onClick={() => selectTab('coordinate-transform')}>Transform</button>
          <button className={`topbar-nav-link ${activeTab === 'how-to-use' ? 'active' : ''}`} onClick={() => selectTab('how-to-use')}>How to use</button>
        </nav>
        <div className="topbar-right">
          <button
            className="theme-toggle"
            onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
            <span className="theme-toggle-text">{theme === 'dark' ? 'Light' : 'Dark'}</span>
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
          <button
            className={`drawer-tab ${isHome ? 'active' : ''}`}
            onClick={() => selectTab('home')}
            aria-current={isHome ? 'page' : undefined}
          >
            <span className="drawer-tab-icon" aria-hidden="true">⌂</span>
            <div className="drawer-tab-text">
              <span className="drawer-tab-label">All tools</span>
              <span className="drawer-tab-desc">Search and browse every utility</span>
            </div>
          </button>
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
          {activeTool && activeTab !== 'geojson-viewer' && (
            <nav className="breadcrumb" aria-label="Breadcrumb">
              <button onClick={() => selectTab('home')}>All tools</button>
              <span aria-hidden="true">/</span>
              <button onClick={() => selectGroup(activeTool.group)}>{activeTool.group}</button>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{activeTool.label}</span>
            </nav>
          )}
          <Suspense fallback={<div className="lazy-loading">Loading…</div>}>
            {isHome                               && <Home tools={tabs} onSelect={selectTab} initialFilter={homeFilter} />}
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
          <span>© {new Date().getFullYear()} <strong>Geo Tools</strong> · Built by Rafe Nakhuda</span>
          <span className="footer-note">Runs in your browser · No account needed</span>
          <span className="footer-version">v1.0</span>
        </div>
      </footer>
    </div>
  )
}

export default App
