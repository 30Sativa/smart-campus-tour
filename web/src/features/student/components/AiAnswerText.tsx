import type { ReactNode } from 'react'

/** A figure a student scans for: an amount, a percentage, a score, a duration or a year (not "K22"). */
const FIGURE = /(?<![\p{L}\d])\d+(?:[.,]\d+)*(?:\s?(?:%|triệu đồng|triệu|tỷ|nghìn|đồng|VNĐ|VND|điểm|tín chỉ|học kỳ|năm|tháng|tuần|ngày|giờ|phút)(?!\p{L}))?/gu
const BULLET = /^[•\-*]\s+/

function emphasize(line: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of line.matchAll(FIGURE)) {
    const at = match.index ?? 0
    if (match[0].length < 2) continue // a lone digit ("Khu vực 1") is not a figure
    if (at > last) out.push(line.slice(last, at))
    out.push(<strong key={at}>{match[0]}</strong>)
    last = at + match[0].length
  }
  if (last < line.length) out.push(line.slice(last))
  return out
}

/**
 * Renders an assistant answer, which is plain text (docs/architecture.md §7.1): blank lines separate paragraphs,
 * lines starting with "• " form a list, and figures are bolded. Built from text nodes only, never as HTML.
 */
export function AiAnswerText({ text }: { text: string }) {
  const parts: ReactNode[] = []
  text.split(/\n\s*\n/).forEach((block, b) => {
    let para: string[] = []
    let items: string[] = []
    // Only one of para/items is open at a time: a line of the other kind closes it.
    const flush = () => {
      if (para.length) parts.push(<p key={`${b}-${parts.length}`}>{emphasize(para.join('\n'))}</p>)
      if (items.length) parts.push(<ul key={`${b}-${parts.length}`}>{items.map((item, i) => <li key={i}>{emphasize(item)}</li>)}</ul>)
      para = []
      items = []
    }
    for (const raw of block.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      const bullet = BULLET.test(line)
      if (bullet ? para.length : items.length) flush()
      if (bullet) items.push(line.replace(BULLET, ''))
      else para.push(line)
    }
    flush()
  })
  return <div className="st-answer">{parts}</div>
}
