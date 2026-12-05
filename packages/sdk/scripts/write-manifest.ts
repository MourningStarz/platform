/**
 * Writes `dist/package.json`, the manifest that is published. The workspace manifest uses
 * `catalog:` and `workspace:` versions and lists private packages as dev dependencies; the
 * published one has real version ranges, no dev dependencies and paths relative to `dist/`. Publish
 * from `dist/` (`pnpm publish dist`) once `private` is `false` in the workspace manifest.
 */
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

type Exports = string | { [key: string]: Exports }
type Manifest = {
  dependencies?: Record<string, string>
  description: string
  exports: Exports
  license: string
  name: string
  peerDependencies?: Record<string, string>
  private?: boolean
  sideEffects: string[]
  type: string
  version: string
}

const root = path.resolve(import.meta.dirname, '..')
const readJson = async <T>(file: string) => JSON.parse(await readFile(file, 'utf8')) as T
const pkg = await readJson<Manifest>(path.join(root, 'package.json'))

const resolve = async (deps: Record<string, string> = {}) => {
  const entries = await Promise.all(
    Object.entries(deps).map(async ([name, range]) => {
      if (!range.startsWith('catalog:') && !range.startsWith('workspace:')) return [name, range]
      const installed = await readJson<{ version: string }>(
        path.join(root, 'node_modules', name, 'package.json'),
      )
      return [name, `^${installed.version}`]
    }),
  )
  return Object.fromEntries(entries) as Record<string, string>
}
const strip = (value: Exports): Exports =>
  typeof value === 'string'
    ? value.replace('./dist/', './')
    : Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, strip(inner)]))

const published = {
  dependencies: await resolve(pkg.dependencies),
  description: pkg.description,
  exports: strip(pkg.exports),
  license: pkg.license,
  name: pkg.name,
  // Peer ranges are written by hand in `package.json` and copied as they are. Resolving them from
  // the installed version would pin consumers to the newest React the workspace happens to use.
  peerDependencies: pkg.peerDependencies,
  // Copied from the workspace manifest so `pnpm publish dist` refuses while the package is private.
  // Publishing is enabled by setting `"private": false` in `package.json`.
  private: pkg.private,
  repository: {
    directory: 'packages/sdk',
    type: 'git',
    url: 'git+https://github.com/homestuck/platform.git',
  },
  sideEffects: pkg.sideEffects,
  type: pkg.type,
  version: pkg.version,
}

await writeFile(path.join(root, 'dist', 'package.json'), `${JSON.stringify(published, null, 2)}\n`)
for (const file of ['README.md', 'LICENSE']) {
  await copyFile(path.join(root, file), path.join(root, 'dist', file))
}
