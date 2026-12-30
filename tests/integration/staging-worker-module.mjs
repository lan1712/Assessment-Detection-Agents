import { build } from 'esbuild'

export async function stagingWorkerModule(define = {}) {
  const result = await build({
    entryPoints: ['apps/backend/staging/worker.mjs'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    define,
  })
  return { type: 'ESModule', path: 'qa-staging-bundle.mjs', contents: result.outputFiles[0].text }
}
