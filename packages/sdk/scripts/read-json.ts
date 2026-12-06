import { readFileSync } from 'node:fs'

/**
 * Reads and parses a JSON file. The type parameter names the expected shape; nothing is validated,
 * so use it only for files this repo writes or controls. Kept in one place so the one unchecked
 * assertion lives here, not in every script.
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
