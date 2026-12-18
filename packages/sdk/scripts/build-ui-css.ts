/* eslint-disable no-console */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Builds `dist/ui.css`: every Tailwind class the `/ui` components use, compiled ahead of time for
 * consumers without Tailwind. The output sits in `@layer components`, so page CSS in later layers
 * (the order declared in `layers.css`) wins. Tailwind's own layers (`theme, base, components,
 * utilities`) nest inside it.
 */
import { compile, optimize } from '@tailwindcss/node'
import { Scanner } from '@tailwindcss/oxide'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'dist')
const input = `@import 'tailwindcss/theme.css' layer(theme);
@import 'tailwindcss/utilities.css' layer(utilities);
@import './styles/tailwind.css';
@source './ui';
`

// Dependencies only matter for watch mode.
const ignoreDependency = (_file: string) => undefined
const compiler = await compile(input, { base: dist, onDependency: ignoreDependency })
const scanner = new Scanner({ sources: compiler.sources })
const candidates = scanner.scan()
const css = optimize(compiler.build(candidates), { minify: false }).code
const layerOrder = await readFile(path.join(dist, 'styles', 'layers.css'), 'utf8')

await writeFile(path.join(dist, 'ui.css'), `${layerOrder}@layer components {\n${css}\n}\n`)
console.log(`ui.css: ${String(candidates.length)} candidates, ${(css.length / 1024).toFixed(1)} kB`)

// styles/all.css: single-import convenience entry. Default theme, base defaults and prebuilt
// component CSS. No Tailwind required. Import this and nothing else to get a working page. The
// character palette is not included; import `palette.css` for it.
await writeFile(
  path.join(dist, 'styles', 'all.css'),
  `@import './theme.css';\n@import './base.css';\n@import '../ui.css';\n`,
)
console.log('styles/all.css written')
