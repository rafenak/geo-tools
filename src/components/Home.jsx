import { useMemo, useState } from 'react'

const FILTERS = ['All', 'Coordinates', 'Data tools', 'Help']

function Home({ tools, onSelect, initialFilter = 'All' }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(FILTERS.includes(initialFilter) ? initialFilter : 'All')

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return tools.filter((tool) => {
      if (filter !== 'All' && tool.group !== filter) return false
      if (!q) return true
      return [tool.label, tool.desc, tool.group, ...(tool.keywords || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [tools, query, filter])

  const onSearchKey = (e) => {
    if (e.key === 'Enter' && visible.length > 0) onSelect(visible[0].id)
  }

  return (
    <div className="home">
      <section className="home-hero">
        <h2 className="home-title">
          <span className="home-title-accent">Geo</span> Tools
        </h2>
        <p className="home-subtitle">
          Free GIS utilities for coordinates, geometry and map data. Everything runs in your browser.
        </p>
        <label className="home-search">
          <span className="sr-only">Search tools</span>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="9" cy="9" r="6" />
            <path d="m13.5 13.5 4 4" />
          </svg>
          <input
            type="search"
            placeholder="Search tools, e.g. bbox, UTM, GeoJSON…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            autoFocus
          />
        </label>
      </section>

      <div className="home-toolbar">
        <div className="home-filters" role="tablist" aria-label="Filter tools">
          {FILTERS.map((name) => (
            <button
              key={name}
              role="tab"
              aria-selected={filter === name}
              className={`home-filter ${filter === name ? 'active' : ''}`}
              onClick={() => setFilter(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <span className="home-count">
          {visible.length} {visible.length === 1 ? 'tool' : 'tools'}
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="home-empty">
          No tools match “{query}”.{' '}
          <button className="home-empty-reset" onClick={() => { setQuery(''); setFilter('All') }}>
            Show all tools
          </button>
        </div>
      ) : (
        <div className="home-grid">
          {visible.map((tool) => (
            <button key={tool.id} className="tool-card" onClick={() => onSelect(tool.id)}>
              <div className="tool-card-preview" aria-hidden="true">
                <span className="tool-card-preview-icon">{tool.icon}</span>
                {tool.sample && <code className="tool-card-sample">{tool.sample}</code>}
              </div>
              <div className="tool-card-body">
                <span className="tool-card-avatar" aria-hidden="true">{tool.icon}</span>
                <span className="tool-card-text">
                  <span className="tool-card-title">{tool.label}</span>
                  <span className="tool-card-meta">{tool.group} · {tool.desc}</span>
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default Home
