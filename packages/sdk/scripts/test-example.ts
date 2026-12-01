/* eslint-disable no-console */
/**
 * Packs the built SDK and builds `example/` against the tarball, with and without Tailwind. This is
 * the closest check to a real install: no workspace links, only what is published. Run after
 * `build`.
 */
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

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
run('pnpm', ['install', '--ignore-workspace', '--config.minimum-release-age=0'], example)
run('pnpm', ['run', 'build'], example)

for (const name of ['plain', 'tailwind']) {
  const html = await readFile(path.join(example, 'dist', `${name}.html`), 'utf8')
  const css = /href="([^"]+\.css)"/.exec(html)?.[1]
  if (!css) throw new Error(`${name}: no stylesheet in the build`)
  const content = await readFile(path.join(example, 'dist', css), 'utf8')
  for (const needle of ['--color-john', '.inline-flex', '@layer reset']) {
    if (!content.includes(needle)) throw new Error(`${name}: ${needle} missing from ${css}`)
  }
}
console.log(`Example built with and without Tailwind in ${example}`)
