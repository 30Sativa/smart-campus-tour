import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { buttonClass } from '../../../components/ui/ui-classes'
import { estimatedNarrationSeconds, narrationCharacters } from '../../technical/narration-estimate'
import { canPreviewNarration, previewNarration } from '../../student/use-narration-voice'

/**
 * ADR-0076 (FR-29): how long the text takes to read at the map version's pace, and what that asks of a stop's dwell.
 * Null when the pace is not known yet.
 */
export function narrationEstimateText(text: string, pace: number | null | undefined) {
  const seconds = estimatedNarrationSeconds(narrationCharacters(text), pace)
  return seconds == null ? null : `Thời lượng ước lượng khoảng ${seconds} giây. Mỗi điểm dừng dùng thuyết minh này cần dừng ít nhất chừng ấy.`
}

/** "Nghe thử" buttons that share one voice: starting one stops any other, and leaving the page stops it. */
export function useNarrationPreview() {
  const [previewing, setPreviewing] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  return (text: string, key: string): ReactNode => {
    if (!canPreviewNarration()) return null
    const playing = previewing === key
    return <button type="button" className={buttonClass('secondary', 'sm')} disabled={!text.trim()} aria-label={playing ? 'Dừng đọc thuyết minh' : 'Nghe thử thuyết minh'}
      onClick={() => {
        if (previewing) { stop.current?.(); if (playing) return }
        setPreviewing(key)
        stop.current = previewNarration(text, () => { stop.current = null; setPreviewing(null) })
      }}>
      {playing ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}{playing ? 'Dừng đọc' : 'Nghe thử'}
    </button>
  }
}
