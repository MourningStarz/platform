/**
 * Emits declarations for the SDK and the private packages it bundles into `.dts/`, then rewrites
 * imports of those packages to relative paths so the next step can bundle them into `dist/` with no
 * private `@homestuck/*` names left in the public types.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, '.dts')
const bundled: Record<string, string> = {
  '@homestuck/types': 'types/src/index',
  '@homestuck/ui/components/': 'ui/src/components/',
  '@homestuck/ui/hooks/': 'ui/src/hooks/',
  '@homestuck/utils/': 'utils/src/',
}

// The `typescript` dev dependency is aliased to `@typescript/typescript6` by the `typescript-compat`
// catalog in `pnpm-workspace.yaml`, and that package provides the `tsc6` binary.
const tsc = path.join(root, 'node_modules', '.bin', 'tsc6')
if (!existsSync(tsc)) {
  throw new Error(
    `${tsc} not found. The \`typescript\` dev dependency should resolve to @typescript/typescript6 (catalog:typescript-compat); run \`pnpm install\` and check the catalog.`,
  )
}
await rm(out, { force: true, recursive: true })
execFileSync(
  tsc,
  [
    '-p',
    'tsconfig.build.json',
    '--declaration',
    '--emitDeclarationOnly',
    '--outDir',
    out,
    '--incremental',
    'false',
  ],
  { cwd: root, stdio: 'inherit' },
)

const all = await readdir(out, { recursive: true })
const files = all.filter((file) => file.endsWith('.d.ts'))

for (const file of files) {
  const full = path.join(out, file)
  const source = await readFile(full, 'utf8')
  const rewritten = source.replaceAll(/from '(@homestuck\/[^']+)'/g, (match, specifier: string) => {
    const prefix = Object.keys(bundled).find(
      (key) => specifier === key || specifier.startsWith(key),
    )
    if (!prefix) return match
    const target = path.join(out, `${bundled[prefix] ?? ''}${specifier.slice(prefix.length)}`)
    let relative = path.relative(path.dirname(full), target)
    if (!relative.startsWith('.')) relative = `./${relative}`
    return `from '${relative}'`
  })
  if (rewritten !== source) await writeFile(full, rewritten)
}
