export type PageChoice = { path: string; label: string }
export type PageMatch = PageChoice & { score: number }

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

/** The closest pages to a missing address, best first; score 0..1 from edit distance. */
export function closestPages(pathname: string, pages: PageChoice[], limit = 3): PageMatch[] {
  const typed = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return pages
    .map(page => ({ ...page, score: 1 - distance(typed, page.path) / Math.max(typed.length, page.path.length) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}
