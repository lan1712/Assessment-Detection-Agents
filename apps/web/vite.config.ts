import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: {
    '/api/v1/auth/': 'http://127.0.0.1:3000',
    '/api/v1/assignments': 'http://127.0.0.1:3000',
  } },
})
