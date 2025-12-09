import { useState, useEffect } from 'react'
import './App.css'
import BBoxToLatLong from './components/BBoxToLatLong'
import LatLongToBBox from './components/LatLongToBBox'
import GeoJSONViewer from './components/GeoJSONViewer'
import WKTViewer from './components/WKTViewer'
import CoordinateTransform from './components/CoordinateTransform'

function App() {
  const [activeTab, setActiveTab] = useState('bbox-to-latlong')
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'dark'
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark')
  }

  const tabs = [
    { id: 'bbox-to-latlong', label: 'BBox → Lat/Long' },
    { id: 'latlong-to-bbox', label: 'Lat/Long → BBox' },
    { id: 'geojson-viewer', label: 'GeoJSON Viewer' },
    { id: 'wkt-viewer', label: 'WKT Viewer' },
    { id: 'coordinate-transform', label: 'Transform Coordinates' },
  ]

  return (
    <div className="app">
      <header className="app-header">
        <button 
          className="theme-toggle" 
          onClick={toggleTheme}
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <h1>🌍 Geo Tools</h1>
        <p>Coordinate and Geometry Utilities</p>
        <p className="creator">Developed by Rafe Nakhuda</p>
      </header>

      <nav className="tab-nav">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main className="app-content">
        {activeTab === 'bbox-to-latlong' && <BBoxToLatLong />}
        {activeTab === 'latlong-to-bbox' && <LatLongToBBox />}
        {activeTab === 'geojson-viewer' && <GeoJSONViewer />}
        {activeTab === 'wkt-viewer' && <WKTViewer />}
        {activeTab === 'coordinate-transform' && <CoordinateTransform />}
      </main>
    </div>
  )
}

export default App
