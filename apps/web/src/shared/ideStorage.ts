export const idePrefix = 'codentity.ide.v1:'

export function clearIdeStorage(prefix = idePrefix) {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key)
    }
  } catch { /* A browser may disable tab storage. */ }
}

export function hasIdeDrafts() {
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(idePrefix) && !key.endsWith(':active')) return true
    }
  } catch { /* In-memory drafts have their own warning. */ }
  return false
}
