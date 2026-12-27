import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Keep auth cookies and business requests on the same development origin.
const backend = process.env.TV5_DEV_BACKEND || 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'validate-cloudflare-v2',
    apply: 'build',
    configResolved({ env, mode }) {
      if (mode !== 'cloudflare' && mode !== 'cloudflare-production') return
      const errors = []
      if (env.VITE_AUTH_MODE !== 'api') errors.push('VITE_AUTH_MODE=api')
      if (env.VITE_API_BASE_URL !== '/') errors.push('VITE_API_BASE_URL=/')
      if (env.VITE_TV5_V2 !== '1') errors.push('VITE_TV5_V2=1')
      if (env.VITE_STAGE_AUTH !== undefined && env.VITE_STAGE_AUTH !== '0') errors.push('VITE_STAGE_AUTH=0')
      if (errors.length) throw new Error('Cloudflare v2 build requires ' + errors.join(', '))
    },
  }],
  server: { proxy: {
    '/api/v1/auth/': backend,
    '/api/v2/': backend,
    '/api/v1/assignments': backend,
  } },
})
