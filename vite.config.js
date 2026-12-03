import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react':    ['react', 'react-dom'],
          'vendor-maplibre': ['maplibre-gl'],
          'vendor-draw':     ['terra-draw', 'terra-draw-maplibre-gl-adapter'],
          'vendor-geo':      ['proj4', 'wellknown', 'shapefile'],
        },
      },
    },
  },
})
