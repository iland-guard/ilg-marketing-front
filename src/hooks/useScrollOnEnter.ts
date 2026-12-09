import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** Lands at the top on navigation, or on the requested section for deep links. */
export function useScrollOnEnter(ready: boolean) {
  const { pathname } = useLocation()

  useEffect(() => {
    if (!ready) return
    const { hash } = window.location
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
    if (target) {
      target.scrollIntoView()
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    // Only on entering the page (or switching language) once the texts are
    // rendered; in-page anchor clicks change the hash and scroll natively.
  }, [pathname, ready])
}
