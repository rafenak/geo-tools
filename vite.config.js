import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react':    ['react', 'react-dom'],
          'vendor-leaflet':  ['leaflet', 'react-leaflet'],
          'vendor-maplibre': ['maplibre-gl'],
          'vendor-geo':      ['proj4', 'wellknown', 'shapefile'],
        },
      },
    },
  },
})
