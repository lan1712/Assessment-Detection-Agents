// Files are immutable. Share the exact same decoding result between preview and upload.
const reads = new WeakMap<File, Promise<string>>()

export function readSource(file: File): Promise<string> {
  const existing = reads.get(file)
  if (existing) return existing
  const read = file.arrayBuffer().then(bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  reads.set(file, read)
  return read
}
