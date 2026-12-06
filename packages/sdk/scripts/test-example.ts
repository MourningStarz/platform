/* eslint-disable no-console */
/**
 * Packs the built SDK and builds `example/` against the tarball, with and without Tailwind. This is
 * the closest check to a real install: no workspace links, only what is published. Run after
 * `build`.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { cp, mkdtemp, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readJson } from './read-json'

const root = path.resolve(import.meta.dirname, '..')
const work = await mkdtemp(path.join(tmpdir(), 'homestuck-sdk-example-'))
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: 'inherit' })

/**
 * Runs `pnpm pack` in `cwd` and returns the tarball path it prints last.
 */
const pack = (cwd: string, destination: string) => {
  const lines = execFileSync('pnpm', ['pack', '--pack-destination', destination], { cwd })
    .toString()
    .trim()
    .split('\n')
  const tarball = lines.at(-1)
  if (!tarball) throw new Error('pnpm pack printed no tarball path')
  return tarball
}
const packed = pack(path.join(root, 'dist'), work)
await rename(packed, path.join(work, 'sdk.tgz'))
await cp(path.join(root, 'example'), path.join(work, 'example'), {
  filter: (source) => !/node_modules|dist/.test(path.relative(root, source)),
  recursive: true,
})

const example = path.join(work, 'example')
// No `minimum-release-age` override: the example install follows pnpm's default supply-chain
// policy, like a consumer's. If a direct dependency in `example/package.json` is too new, pin an
// older version there.
run('pnpm', ['install', '--ignore-workspace'], example)

// The shipped tsconfig presets must not carry settings that only work inside the workspace:
// `include` and `exclude` resolve against the preset's folder in `node_modules`, build-info
// settings write there, and `types` demands packages the consumer may not have.
const forbidden = {
  compilerOptions: ['incremental', 'tsBuildInfoFile', 'types'],
  root: ['exclude', 'include'],
}
for (const name of ['tsconfig.base.json', 'tsconfig.react.json']) {
  const file = path.join(example, 'node_modules', '@homestuck', 'sdk', 'config', name)
  const config = readJson<{ compilerOptions?: Record<string, unknown> } & Record<string, unknown>>(
    file,
  )
  const leaked = [
    ...forbidden.root.filter((key) => key in config),
    ...forbidden.compilerOptions.filter((key) => key in (config.compilerOptions ?? {})),
  ]
  if (leaked.length > 0)
    throw new Error(`${name}: the shipped preset must not set ${leaked.join(', ')}`)
}
// A consumer config that extends the preset and sets no `include` type-checks its own files.
run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.preset-check.json', '--noEmit'], example)

run('pnpm', ['run', 'build'], example)

for (const name of ['plain', 'tailwind']) {
  const html = readFileSync(path.join(example, 'dist', `${name}.html`), 'utf8')
  const css = /href="([^"]+\.css)"/.exec(html)?.[1]
  if (!css) throw new Error(`${name}: no stylesheet in the build`)
  const content = readFileSync(path.join(example, 'dist', css), 'utf8')
  for (const needle of ['--color-john', '.inline-flex', '@layer reset']) {
    if (!content.includes(needle)) throw new Error(`${name}: ${needle} missing from ${css}`)
  }
}
console.log(`Example built with and without Tailwind in ${example}`)

// The starter is what people copy. Build it the way a new project would, with its SDK dependency
// pointed at the tarball instead of the registry (the package is not published yet).
await cp(path.join(root, 'starter'), path.join(work, 'starter'), {
  filter: (source) => !/node_modules|dist/.test(path.relative(root, source)),
  recursive: true,
})
const starter = path.join(work, 'starter')
const manifestFile = path.join(starter, 'package.json')
const manifest = readJson<{ dependencies: Record<string, string> }>(manifestFile)
manifest.dependencies['@homestuck/sdk'] = 'file:../sdk.tgz'
await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
run('pnpm', ['install', '--ignore-workspace'], starter)
run('pnpm', ['run', 'build'], starter)

const starterHtml = readFileSync(path.join(starter, 'dist', 'index.html'), 'utf8')
const starterCss = /href="([^"]+\.css)"/.exec(starterHtml)?.[1]
if (!starterCss) throw new Error('starter: no stylesheet in the build')
const starterContent = readFileSync(path.join(starter, 'dist', starterCss), 'utf8')
for (const needle of ['@layer reset', '--primary:', '.dark', '@layer page']) {
  if (!starterContent.includes(needle))
    throw new Error(`starter: ${needle} missing from ${starterCss}`)
}
console.log(`Starter built in ${starter}`)
