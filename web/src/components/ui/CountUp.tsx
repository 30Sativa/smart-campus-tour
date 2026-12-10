import { useCountUp } from './console-motion'

/** A whole figure that counts up to its value when it appears or changes (console-motion `useCountUp`). */
export function CountUp({ value }: { value: number }) {
  return <>{useCountUp(value)}</>
}
