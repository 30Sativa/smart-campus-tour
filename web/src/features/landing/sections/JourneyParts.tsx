import { useEffect, useRef, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { prefersReducedMotion } from '../landing-motion'

const AI_QUESTION = 'Thư viện có những không gian học tập nào?'
const AI_ANSWER = 'Thư viện có khu đọc yên tĩnh và phòng học nhóm. Bạn muốn xem khu nào trước?'

/**
 * The AI panel in the illustrated student view. Once it scrolls into view the
 * assistant "types" its answer, waits, and starts again. The animated text is
 * hidden from assistive technology; the finished answer is what it reads.
 */
export function AiPreview() {
  const ref = useRef<HTMLDivElement>(null)
  const [reduced] = useState(prefersReducedMotion)
  const [shown, setShown] = useState(reduced ? AI_ANSWER.length : 0)
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    if (reduced) return
    const node = ref.current
    if (!node) return
    let timer = 0
    const later = (fn: () => void, ms: number) => { timer = window.setTimeout(fn, ms) }
    const run = () => {
      setShown(0)
      setTyping(true)
      later(() => {
        setTyping(false)
        let count = 0
        const tick = () => {
          count += 1
          setShown(count)
          later(count < AI_ANSWER.length ? tick : run, count < AI_ANSWER.length ? 24 : 4200)
        }
        tick()
      }, 1300)
    }
    if (typeof IntersectionObserver === 'undefined') {
      later(run, 0)
      return () => window.clearTimeout(timer)
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      run()
    }, { threshold: 0.4 })
    observer.observe(node)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [reduced])

  return (
    <div className="lp3-ai-preview" ref={ref}>
      <div className="lp3-panel-title"><MessageCircle size={16} /> Trợ lý AI của bạn</div>
      <p>{AI_QUESTION}</p>
      <div className="lp3-ai-answer">
        <span className="sr-only">{AI_ANSWER}</span>
        <span aria-hidden="true">
          {typing ? <span className="lp3-ai-typing"><i /><i /><i /></span> : AI_ANSWER.slice(0, shown)}
        </span>
      </div>
      <span>Đặt câu hỏi về điểm dừng hiện tại...</span>
    </div>
  )
}

/** A small live-looking status that steps through example values. Decorative. */
export function CyclingStatus({ values, interval = 2800 }: { values: readonly string[]; interval?: number }) {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (values.length < 2 || prefersReducedMotion()) return
    const id = window.setInterval(() => setIndex((current) => (current + 1) % values.length), interval)
    return () => window.clearInterval(id)
  }, [values, interval])
  return (
    <span className="lp3-twin-status" aria-hidden="true">
      <i />
      <span key={index}>{values[index]}</span>
    </span>
  )
}
