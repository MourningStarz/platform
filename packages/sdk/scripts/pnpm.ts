import type { ExecFileSyncOptions } from 'node:child_process'

import { execFileSync } from 'node:child_process'

/**
 * Runs pnpm without a shell. On Windows the `pnpm` on `PATH` is a `.cmd` shim, which `execFileSync`
 * can't start, so use the pnpm that is running this script (`npm_execpath`). That path is a
 * standalone binary or a JS file; a JS file runs with the current Node.
 */
export const pnpm = (args: string[], options: ExecFileSyncOptions = {}) => {
  const execPath = process.env.npm_execpath
  if (!execPath) return execFileSync('pnpm', args, options)
  if (/\.[cm]?js$/.test(execPath))
    return execFileSync(process.execPath, [execPath, ...args], options)
  return execFileSync(execPath, args, options)
}
