import { useState } from 'react'

/**
 * The previous value while `key` is unchanged, so a memoised child (the 3D scene) keeps the same props between equal
 * updates: the hub re-broadcasts the same pose every second.
 */
export function useStable<T>(value: T, key: string): T {
  const [held, setHeld] = useState({ key, value })
  if (held.key !== key) {
    setHeld({ key, value })
    return value
  }
  return held.value
}
