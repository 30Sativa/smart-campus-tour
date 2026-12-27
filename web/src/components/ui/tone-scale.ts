import { createContext } from 'react'
import { toneClass, type StatusTone } from './status-tone'

export const ToneScale = createContext<Record<StatusTone, string>>(toneClass)
/** Lets one page draw its ToneBadges and Notes in a palette of its own; every other page keeps the shared scale. */
export const ToneScaleProvider = ToneScale.Provider

/** True inside a Technical page, whose ToneBadges draw as that console's quieter chip. */
export const TechChips = createContext(false)
