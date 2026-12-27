/**
 * The browser's storage, safe to use where it is blocked (private modes, strict settings, some embedded browsers):
 * reading `window.localStorage` itself can throw. Nothing here ever throws; when the browser keeps nothing, the values
 * live in memory until the page is closed, so the page still works, only without remembering across a refresh.
 */
export type SafeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const inMemory = new Map<string, string>()

const safeStore = (pick: () => Storage): SafeStore => ({
  getItem(key) {
    try {
      return pick().getItem(key)
    } catch {
      return inMemory.get(key) ?? null
    }
  },
  setItem(key, value) {
    try {
      pick().setItem(key, value)
    } catch {
      inMemory.set(key, value)
    }
  },
  removeItem(key) {
    try {
      pick().removeItem(key)
    } catch {
      // Nothing was kept there.
    }
    inMemory.delete(key)
  },
})

export const safeLocalStorage = safeStore(() => window.localStorage)
export const safeSessionStorage = safeStore(() => window.sessionStorage)
