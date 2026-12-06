/* eslint-disable unicorn/no-process-exit */
/* eslint-disable no-console */
import { execFileSync } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * Checks the packed SDK the way consumers receive it: publint for `package.json` and file layout,
 * and "Are the types wrong?" for type resolution under Node and bundlers. Run after `build`.
 */
import { checkPackage, createPackageFromTarballData } from '@arethetypeswrong/core'
import { problemKindInfo } from '@arethetypeswrong/core/problems'
import { publint } from 'publint'
import { formatMessage } from 'publint/utils'

import { readJson } from './read-json'

const root = path.resolve(import.meta.dirname, '..')
const pkg = readJson<Record<string, unknown>>(path.join(root, 'dist', 'package.json'))
let failed = false

const dist = path.join(root, 'dist')
const lint = await publint({ level: 'warning', pack: 'pnpm', pkgDir: dist, strict: true })
for (const message of lint.messages) {
  failed = true
  console.error(`publint ${message.type}: ${formatMessage(message, pkg) ?? message.code}`)
}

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
const tarball = pack(dist, tmpdir())
const analysis = await checkPackage(
  createPackageFromTarballData(new Uint8Array(await readFile(tarball))),
  {
    // CSS, JSON and config entries have no types to check.
    excludeEntrypoints: [/\.css$/, /\.json$/, /^\.\/config\//],
  },
)
await rm(tarball)

if (analysis.types) {
  // The SDK is ESM-only: skip `node10` (can't read `exports`) and CommonJS `require`, which
  // matches attw's `esm-only` profile.
  const problems = analysis.problems.filter(
    (problem) =>
      !('resolutionKind' in problem) ||
      (problem.resolutionKind !== 'node10' && problem.resolutionKind !== 'node16-cjs'),
  )
  for (const problem of problems) {
    failed = true
    const where =
      'entrypoint' in problem ? ` (${problem.entrypoint}, ${problem.resolutionKind})` : ''
    console.error(`attw: ${problemKindInfo[problem.kind].description}${where}`)
  }
} else {
  failed = true
  console.error('attw: the package has no types')
}

if (failed) process.exit(1)
console.log('publint and attw: no problems')
