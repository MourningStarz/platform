/* eslint-disable unicorn/no-process-exit */
/* eslint-disable no-console */
/**
 * Checks the built `dist/` for problems the package checks (publint, attw) and the example build
 * don't catch. Run after `build`:
 *
 * - Every CSS variable that is read without a fallback is defined somewhere in the shipped CSS. A
 *   mismatch such as `--chart1` against `--chart-1` leaves components with no color.
 * - The published `peerDependencies` and `private` flag are the ones in the workspace manifest, not
 *   values resolved from whatever happens to be installed.
 * - The prebuilt CSS and the `/ui` bundle stay under a size budget.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'dist')
const problems: string[] = []

/**
 * Variables that are read but not defined in the shipped CSS. Each one needs a reason; a new entry
 * means a new gap, so add one only after reporting it to whoever owns the source.
 */
const KNOWN_UNDEFINED: Record<string, string> = {
  '--font-heading':
    '`@homestuck/styles` typeset.css reads it, no theme defines it. Reported to the styles owner.',
}

/**
 * Size budgets in kB. Raise them on purpose, in a reviewed change.
 */
const BUDGET_KB: Record<string, number> = {
  'ui.css': 60,
  'ui/index.js': 20,
}

const cssFiles = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) return cssFiles(file)
      return file.endsWith('.css') ? [file] : []
    }),
  )
  return nested.flat()
}

// 1. CSS variables. Each theme is checked on its own: the shared CSS plus one theme must define
// everything that is read, otherwise a mismatch in one theme hides behind the other.
const all = [...(await cssFiles(path.join(dist, 'styles'))), path.join(dist, 'ui.css')]
const isTheme = (file: string) => /styles[\\/]theme(?:-[\w-]+)?\.css$/.test(file)
const declared = async (file: string) => {
  const css = await readFile(file, 'utf8')
  return new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, name = '']) => name))
}
const shared = new Set<string>()
for (const file of all.filter((f) => !isTheme(f)))
  for (const name of await declared(file)) shared.add(name)
const used = new Map<string, string>()
for (const file of all) {
  const css = await readFile(file, 'utf8')
  for (const match of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
    const [, name = ''] = match
    if (!used.has(name)) used.set(name, path.relative(dist, file))
  }
}
const themes = all.filter((f) => isTheme(f))
if (themes.length === 0) problems.push('no theme files found in dist/styles')
const everDefined = new Set(shared)
for (const theme of themes) {
  const themeName = path.relative(dist, theme)
  const defined = new Set([...shared, ...(await declared(theme))])
  for (const name of defined) everDefined.add(name)
  for (const [name, file] of used) {
    // `--tw-*` are Tailwind's internal variables, set on the elements that use them.
    if (defined.has(name) || name.startsWith('--tw-') || name in KNOWN_UNDEFINED) continue
    problems.push(`${name} (read in ${file}) is not defined with ${themeName}`)
  }
}
for (const name of Object.keys(KNOWN_UNDEFINED)) {
  if (everDefined.has(name) || !used.has(name)) {
    problems.push(`${name} is listed as known-undefined but is now fixed or unused; remove it`)
  }
}

// 1b. Dark mode. Each theme needs a `.dark` block (nested as `&.dark`) that sets the core colors,
// otherwise `class="dark"` changes nothing for that theme.
const CORE_DARK = ['--background', '--foreground', '--primary', '--primary-foreground']
for (const theme of themes) {
  const css = await readFile(theme, 'utf8')
  const dark = /&\.dark\s*\{([^}]*)\}/.exec(css)?.[1]
  const themeName = path.relative(dist, theme)
  if (dark === undefined) {
    problems.push(`${themeName} has no &.dark block`)
    continue
  }
  for (const name of CORE_DARK) {
    if (!new RegExp(`${name}\\s*:`).test(dark))
      problems.push(`${themeName}: .dark does not set ${name}`)
  }
}

// 2. Published manifest
type Manifest = { peerDependencies?: Record<string, string>; private?: boolean }
const readManifest = async (file: string) => JSON.parse(await readFile(file, 'utf8')) as Manifest
const source = await readManifest(path.join(root, 'package.json'))
const published = await readManifest(path.join(dist, 'package.json'))
for (const [name, range] of Object.entries(source.peerDependencies ?? {})) {
  if (/^(?:catalog|workspace):/.test(range)) {
    problems.push(`peer ${name} is "${range}"; write a real range such as "^19.0.0"`)
  }
  if (published.peerDependencies?.[name] !== range) {
    problems.push(
      `peer ${name} is "${published.peerDependencies?.[name] ?? 'missing'}" in dist, "${range}" in package.json`,
    )
  }
}
if (published.private !== source.private) {
  problems.push(
    `private is ${String(published.private)} in dist/package.json, ${String(source.private)} in package.json`,
  )
}

// 3. Size budget
for (const [file, budget] of Object.entries(BUDGET_KB)) {
  const { size } = await stat(path.join(dist, file))
  const kb = size / 1024
  if (kb > budget)
    problems.push(`${file} is ${kb.toFixed(1)} kB, over the ${String(budget)} kB budget`)
}

if (problems.length > 0) {
  console.error(`dist checks failed:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  process.exit(1)
}
console.log(
  `dist checks passed: ${String(used.size)} variables read across ${String(themes.length)} themes, size budgets met`,
)
