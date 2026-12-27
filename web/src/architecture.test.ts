import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Who may import whom in `src/`. `web/AGENTS.md` section 2 shows the same picture in words; this file is the rule.
 *
 *   api, auth, components, stores  <-  domains  <-  role areas  <-  routes/<area>  <-  app
 *
 * Type imports count: a type used from another area is a dependency on it as much as a component is. Test files are
 * left out, because a test may render several areas together.
 */

/** Used everywhere, and knows nothing of the business: it imports no feature, page or router. */
const SHARED = ['api', 'auth', 'components', 'stores']

/** Business domains several areas work with. Each may import only the ones before it, so they can never form a cycle. */
const DOMAINS = ['robots', 'maps', 'narration', 'pois', 'quest-stream', 'tour-vote', 'tour-talk', 'digital-twin', 'tour-routes', 'tours',
  'registrations', 'account']

/** One area per kind of user, with its page folder. An area never imports another area: what two of them need is a domain. */
const AREAS: Record<string, string> = {
  administration: 'admin', landing: 'public', representative: 'representative', staff: 'staff', student: 'student', technical: 'technical',
}

/** Deliberate crossings, each with its reason. One that is no longer needed fails the test, so the list cannot rot. */
const EXCEPTIONS: Record<string, string> = {
  'routes/admin/RolesPage.tsx -> features/staff/staff-nav.ts': 'the role matrix lists the real menu of every area',
  'routes/admin/RolesPage.tsx -> features/representative/rep-nav.ts': 'the role matrix lists the real menu of every area',
  'routes/admin/RolesPage.tsx -> features/technical/technical-nav.ts': 'the role matrix lists the real menu of every area',
  'routes/staff/manage/StaffNarrationRehearsalPage.tsx -> features/student/components/StudentLiveView.tsx': 'Staff rehearse on the very screen a Student sees',
  'routes/staff/manage/StaffNarrationRehearsalPage.tsx -> features/student/invitation/student-tour-view.ts': 'Staff rehearse on the very screen a Student sees',
}

/** Requests that cannot go through `apiClient`: another host, no JSON envelope, or a request that must outlive the page. */
const DIRECT_FETCH: Record<string, string> = {
  'api/client.ts': 'the client itself',
  'features/quest-stream/whep.ts': 'WHEP signalling with the media server',
  'features/quest-stream/audio-peer.ts': 'WHIP/WHEP audio signalling with the media server',
  'features/quest-stream/quest-device.ts': 'the headset answers on its own address',
  'features/staff/operations/live/camera-recording.ts': 'reads a narration audio file, not an API reply',
  'features/tours/api/cover-image.ts': 'uploads the picture straight to Cloudinary with a signed ticket',
}

const SRC = join(process.cwd(), 'src')
const isTest = (file: string) => /\.test\.tsx?$|test-support\.tsx?$/.test(file) || file.startsWith('test/')

type Edge = { from: string; to: string }
type Source = { files: string[]; edges: Edge[]; fetchers: string[] }

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sourceFiles(join(dir, entry.name))
    : /\.tsx?$/.test(entry.name) ? [relative(SRC, join(dir, entry.name)).replaceAll('\\', '/')] : [])
}

/** `../maps/hooks` seen from a file, as a path under `src/`; null for a package, a stylesheet or a data file. */
function resolveImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const base = posix.join(posix.dirname(from), specifier)
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(end => base + end).find(path => /\.tsx?$/.test(path) && existsSync(join(SRC, path))) ?? null
}

function readSource(): Source {
  const files = sourceFiles(SRC).filter(file => !isTest(file))
  const edges: Edge[] = [], fetchers: string[] = []
  for (const from of files) {
    const add = (specifier: ts.Node | undefined) => {
      const to = specifier && ts.isStringLiteral(specifier) ? resolveImport(from, specifier.text) : null
      if (to && to !== from) edges.push({ from, to })
    }
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier)
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal)
      else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0])
        const called = node.expression
        if (ts.isIdentifier(called) ? called.text === 'fetch'
          : ts.isPropertyAccessExpression(called) && called.name.text === 'fetch' && /^(window|globalThis|self)$/.test(called.expression.getText())) fetchers.push(from)
      }
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(from, readFileSync(join(SRC, from), 'utf8'), ts.ScriptTarget.Latest, true, from.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  }
  return { files, edges, fetchers: [...new Set(fetchers)] }
}

const [top, second] = [(file: string) => file.split('/')[0], (file: string) => file.split('/')[1]]
const isFeature = (file: string) => top(file) === 'features'

/** Why this import is not allowed, or null. */
function violation({ from, to }: Edge): string | null {
  const composition = ['app', 'main.tsx'].includes(top(from))
  if (composition) return null
  if (['app', 'main.tsx'].includes(top(to))) return 'only main.tsx and app/ compose the app'
  if (SHARED.includes(top(from))) return SHARED.includes(top(to)) ? null : `${top(from)}/ is shared by every area, so it cannot know a feature or a page`
  if (top(to) === 'routes') return top(from) === 'routes' && second(from) === second(to) ? null : 'a page is an entry point; move what is shared into the feature that owns it'
  if (!isFeature(to)) return null
  const target = second(to)
  if (isFeature(from)) {
    const source = second(from)
    if (source === target) return null
    if (target in AREAS) return source in AREAS ? `area "${source}" cannot use area "${target}"; what both need belongs to a domain`
      : `domain "${source}" cannot use area "${target}"; a domain serves several areas`
    if (source in AREAS) return null
    return DOMAINS.indexOf(target) < DOMAINS.indexOf(source) ? null : `domain "${source}" comes before "${target}" in DOMAINS, so it cannot use it`
  }
  return target in AREAS && AREAS[target] !== second(from) ? `a page of "${second(from)}" cannot use area "${target}"` : null
}

/** One import cycle, or null. Depth-first, so the path printed is a real loop of files. */
function findCycle(edges: Edge[]): string[] | null {
  const next = new Map<string, string[]>()
  for (const { from, to } of edges) next.set(from, [...next.get(from) ?? [], to])
  const done = new Set<string>(), path: string[] = []
  const walk = (node: string): string[] | null => {
    if (path.includes(node)) return [...path.slice(path.indexOf(node)), node]
    if (done.has(node)) return null
    path.push(node)
    for (const child of next.get(node) ?? []) { const cycle = walk(child); if (cycle) return cycle }
    path.pop()
    done.add(node)
    return null
  }
  for (const node of next.keys()) { const cycle = walk(node); if (cycle) return cycle }
  return null
}

const key = ({ from, to }: Edge) => `${from} -> ${to}`
const source = readSource()

describe('architecture', () => {
  it('knows every folder: a new feature is registered as a domain or an area, and a removed one is dropped', () => {
    const folders = (dir: string) => readdirSync(join(SRC, dir), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    expect(folders('features')).toEqual([...DOMAINS, ...Object.keys(AREAS)].sort())
    expect(folders('routes')).toEqual(Object.values(AREAS).sort())
    expect(folders('.')).toEqual([...SHARED, 'app', 'features', 'routes', 'test'].sort())
  })

  it('imports only in the allowed direction', () => {
    expect(source.edges.length).toBeGreaterThan(1000)
    expect(source.edges.filter(edge => !(key(edge) in EXCEPTIONS)).flatMap(edge => { const why = violation(edge); return why ? [`${key(edge)}: ${why}`] : [] })).toEqual([])
  })

  it('has no exception that nothing needs any more', () => {
    const crossing = new Set(source.edges.filter(edge => violation(edge)).map(key))
    expect(Object.keys(EXCEPTIONS).filter(exception => !crossing.has(exception))).toEqual([])
  })

  it('has no import cycle between files, type imports included', () => {
    expect(findCycle(source.edges)).toBeNull()
  })

  it('sends every request through src/api/client.ts, except the listed ones', () => {
    expect(source.fetchers.sort()).toEqual(Object.keys(DIRECT_FETCH).sort())
  })
})

// The rules themselves: without these, a mistake in this file would look like a clean architecture.
describe('architecture rules', () => {
  it.each([
    ['features/staff/a.ts', 'features/technical/b.ts'],
    ['features/pois/a.ts', 'features/staff/b.ts'],
    ['features/robots/a.ts', 'features/tours/b.ts'],
    ['components/ui/a.tsx', 'features/maps/b.ts'],
    ['api/a.ts', 'features/tours/b.ts'],
    ['features/staff/a.ts', 'routes/staff/B.tsx'],
    ['features/tours/a.ts', 'app/router/index.tsx'],
    ['routes/admin/A.tsx', 'features/staff/b.ts'],
    ['routes/staff/A.tsx', 'routes/technical/B.tsx'],
  ])('refuse %s -> %s', (from, to) => expect(violation({ from, to })).not.toBeNull())

  it.each([
    ['features/staff/a.ts', 'features/tours/b.ts'],
    ['features/tours/a.ts', 'features/robots/b.ts'],
    ['features/tours/a.ts', 'components/ui/b.tsx'],
    ['routes/admin/A.tsx', 'features/administration/b.ts'],
    ['routes/staff/manage/A.tsx', 'routes/staff/B.tsx'],
    ['app/router/index.tsx', 'routes/staff/A.tsx'],
  ])('allow %s -> %s', (from, to) => expect(violation({ from, to })).toBeNull())

  it('find a cycle and print its files', () => {
    expect(findCycle([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'b' }])).toEqual(['b', 'c', 'b'])
    expect(findCycle([{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'c' }])).toBeNull()
  })
})
