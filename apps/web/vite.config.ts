import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Keep auth cookies and business requests on the same development origin.
const backend = process.env.TV5_DEV_BACKEND || 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: {
    '/api/v1/auth/': backend,
    '/api/v2/': backend,
    '/api/v1/assignments': backend,
  } },
})
