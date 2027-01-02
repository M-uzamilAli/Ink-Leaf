import { useEffect, useRef } from 'react'

/** How long an open diary may lie untouched before it locks itself. */
export const LEFT_ALONE_MS = 5 * 60 * 1000
const SIGNS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'] as const

/** Calls back once the diary has been left alone for a while, also when the laptop was asleep for that time. */
export function useLeftAlone(watching: boolean, onAlone: () => void) {
  const alone = useRef(onAlone)
  alone.current = onAlone
  useEffect(() => {
    if (!watching) return
    let last = Date.now()
    const check = () => {
      if (Date.now() - last < LEFT_ALONE_MS) return false
      alone.current()
      return true
    }
    // The first touch after a long time must not pass for having been there all along.
    const here = () => void (check() || (last = Date.now()))
    const timer = setInterval(check, 10_000)
    for (const s of SIGNS) addEventListener(s, here, { capture: true, passive: true })
    for (const s of ['focus', 'pageshow'] as const) addEventListener(s, check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      for (const s of SIGNS) removeEventListener(s, here, { capture: true })
      for (const s of ['focus', 'pageshow'] as const) removeEventListener(s, check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [watching])
}
