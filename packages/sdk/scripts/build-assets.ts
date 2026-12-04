import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'dist')
const stylesSrc = path.dirname(
  path.dirname(import.meta.resolve('@homestuck/styles/colors.css').replace('file://', '')),
)
const read = (file: string) => readFile(file, 'utf8')
const write = async (file: string, content: string) => {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
}

const out = (...parts: string[]) => path.join(dist, ...parts)
const layerOrder = '@layer reset, tokens, base, theme, components, effects, page, overrides;'

// styles/layers.css: the cascade layer order shared by every entry.
await write(out('styles', 'layers.css'), `${layerOrder}\n`)

// styles/tokens.css: generated color and gradient variables, inside the `tokens` layer.
const colors = await read(path.join(stylesSrc, 'styles', 'colors.css'))
const gradients = await read(path.join(stylesSrc, 'styles', 'gradients.css'))
await write(
  out('styles', 'tokens.css'),
  `@import './layers.css';\n@layer tokens {\n${colors}\n${gradients}\n}\n`,
)

// styles/base.css: small framework-free defaults, inside the `base` layer.
await write(
  out('styles', 'base.css'),
  `@import './layers.css';\n@layer base {\n  html {\n    interpolate-size: allow-keywords;\n  }\n}\n`,
)

// styles/theme.css and styles/theme-shadcn.css: the semantic variables (`--primary`, `--background`,
// `--radius`, ...) that the components and `tailwind.css` read. `theme.css` is the default (mspa:
// applies to `:root` and `[data-theme='mspa']`); `theme-shadcn.css` is opt-in via
// `data-theme="shadcn"` and must be imported after `theme.css`. Both sit in the `theme` layer.
// TODO: the sources live in apps/design-system; move them into @homestuck/styles.
const themesSrc = path.resolve(root, '..', '..', 'apps', 'design-system', 'src', 'styles', 'themes')
for (const [name, file] of [
  ['mspa', 'theme.css'],
  ['shadcn', 'theme-shadcn.css'],
] as const) {
  const css = await read(path.join(themesSrc, `${name}.css`))
  await write(out('styles', file), `@import './layers.css';\n@layer theme {\n${css}\n}\n`)
}

// styles/tailwind.css: Tailwind v4 theme mapping, variants and animations. Consumers import
// `tailwindcss` themselves and add an `@source` line for the SDK's `dist/`.
await cp(path.join(stylesSrc, 'styles', 'tailwind'), out('styles', 'tailwind'), { recursive: true })
const globals = await read(path.join(stylesSrc, 'styles', 'tailwind', 'globals.css'))
await write(
  out('styles', 'tailwind.css'),
  globals.replace("@import 'tailwindcss';\n", '').replaceAll("'./", "'./tailwind/"),
)

// config: TypeScript base configs that consumers can extend.
const tsconfigDir = path.dirname(
  import.meta.resolve('@homestuck/tsconfig/base.json').replace('file://', ''),
)
await cp(path.join(tsconfigDir, 'base.json'), out('config', 'tsconfig.base.json'))
const react = await read(path.join(tsconfigDir, 'react.json'))
await write(
  out('config', 'tsconfig.react.json'),
  react.replace('@homestuck/tsconfig/base.json', './tsconfig.base.json'),
)

// tokens: the DTCG source files, for tools that read design tokens directly.
const tokensDir = path.dirname(
  import.meta.resolve('@homestuck/tokens/color.tokens.json').replace('file://', ''),
)
for (const file of ['color.tokens.json', 'gradient.tokens.json', 'resolver.json']) {
  await cp(path.join(tokensDir, file), out('tokens', file))
}
