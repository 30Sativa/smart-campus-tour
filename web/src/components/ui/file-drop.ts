// Lucian UX/UI Prompt #032 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#032
import { useRef, useState, type DragEvent } from 'react'

/**
 * A drop target for files, as in Lucian #032: while a file is held over it the
 * dashed outline starts marching and the target swells a little. Each field
 * keeps its own picker button, so a drop is the second way in, never the only
 * one. The element's per-file progress list is left out: every field here says
 * what it is doing with the file it took, in its own words.
 *
 * The outline itself is `DropOutline.tsx`, since a module that exports a
 * component exports nothing else (fast refresh).
 */
export function useFileDrop({ disabled = false, onFiles }: {
  disabled?: boolean
  /** What was dropped, in the order the browser reports it. */
  onFiles: (files: File[]) => void
}) {
  const [over, setOver] = useState(false)
  // `dragenter` and `dragleave` fire again for every child under the pointer,
  // so the target only lets go once the last of them has been left.
  const depth = useRef(0)
  const letGo = () => { depth.current = 0; setOver(false) }

  const dropProps = {
    onDragEnter: (event: DragEvent) => {
      event.preventDefault()
      if (disabled) return
      depth.current += 1
      setOver(true)
    },
    onDragOver: (event: DragEvent) => { event.preventDefault() },
    onDragLeave: () => { depth.current -= 1; if (depth.current <= 0) letGo() },
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      letGo()
      if (disabled) return
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (files.length > 0) onFiles(files)
    },
  }

  return { over: over && !disabled, dropProps }
}

/** What a drop target does while a file is over it: swell a little, and tint. */
export const dropOverClass = (over: boolean) =>
  `transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${over ? 'scale-[1.02] bg-[#f1f8fe]' : ''}`
