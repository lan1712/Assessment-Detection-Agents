import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())
const batch = '/src/features/lecturer/batch-upload/'
const { BatchUploadPage } = await vite.ssrLoadModule(batch + 'BatchUploadPage.tsx')
const { MapStudents } = await vite.ssrLoadModule(batch + 'components/MapStudents.tsx')
const { UploadResults } = await vite.ssrLoadModule(batch + 'components/UploadResults.tsx')

test('batch starts at file selection with no result or network action', () => {
  const html = renderToStaticMarkup(h(BatchUploadPage))
  assert.match(html, /Mock data/)
  assert.match(html, /30 files/)
  assert.match(html, /aria-current="step"/)
  assert.doesNotMatch(html, /Preview batch|Batch complete/)
})

test('mapping rejects blank and duplicate student codes including case and whitespace variants', () => {
  const files = ['one.py', 'two.cpp', 'three.py']
  const html = renderToStaticMarkup(h(MapStudents, { files, codes: ['SV01', ' sv01 ', ' '] }))
  assert.equal(html.match(/Duplicate/g)?.length, 2)
  assert.match(html, /Required/)
  assert.match(html, /disabled=""/)
})

test('mock results show the reviewed mapping without claiming a real upload', () => {
  const html = renderToStaticMarkup(h(UploadResults, { files: ['one.py'], codes: ['SV01'] }))
  assert.match(html, /one.py/)
  assert.match(html, /SV01/)
  assert.match(html, /No files were uploaded/)
})

test('batch accepts 30 sources and rejects overflow, duplicates and unsupported names', async () => {
  const { batchError } = await vite.ssrLoadModule(batch + 'components/SelectFiles.tsx')
  const names = Array.from({ length: 30 }, (_, i) => i + '.cpp')
  assert.equal(batchError(names), null)
  assert.match(batchError([...names, 'extra.py']), /30/)
  assert.match(batchError(['a.py', 'a.py']), /distinct/)
  assert.match(batchError(['a.txt']), /cpp/)
})

test('preview decodes UTF-8 and renders markup as text with line numbers', async () => {
  const { readSource } = await vite.ssrLoadModule('/src/features/student/submissions/readSource.ts')
  const { SourceText } = await vite.ssrLoadModule('/src/features/student/submissions/SourcePreview.tsx')
  const contents = '# thử nghiệm\r\n<b>sample</b>'
  const text = await readSource(new File([contents], 'sample.py'))
  assert.equal(text, contents)
  const html = renderToStaticMarkup(h(SourceText, { text }))
  assert.match(html, /1\n2/)
  assert.match(html, /&lt;b&gt;sample&lt;\/b&gt;/)
  await assert.rejects(readSource(new File([Uint8Array.of(255)], 'bad.py')), TypeError)
})
