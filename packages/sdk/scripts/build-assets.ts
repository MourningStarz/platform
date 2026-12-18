import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { readJson } from './read-json'

/**
 * Resolves a package specifier to a file path (handles spaces and Windows drive letters).
 */
const resolveFile = (specifier: string) => fileURLToPath(import.meta.resolve(specifier))

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'dist')
const stylesSrc = path.dirname(path.dirname(resolveFile('@homestuck/styles/colors.css')))
const read = (file: string) => readFileSync(file, 'utf8')
const write = (file: string, content: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

const out = (...parts: string[]) => path.join(dist, ...parts)
const layerOrder = '@layer reset, tokens, base, theme, components, effects, page, overrides;'

// styles/layers.css: the cascade layer order shared by every entry.
write(out('styles', 'layers.css'), `${layerOrder}\n`)

// styles/palette.css: the generated character color and gradient variables, inside the `tokens`
// layer. Opt-in: `all.css` does not import it, and the default theme does not read these variables.
const colors = read(path.join(stylesSrc, 'styles', 'colors.css'))
const gradients = read(path.join(stylesSrc, 'styles', 'gradients.css'))
write(
  out('styles', 'palette.css'),
  `@import './layers.css';\n@layer tokens {\n${colors}\n${gradients}\n}\n`,
)

// styles/base.css: small framework-free defaults, inside the `base` layer.
write(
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
  const source = read(path.join(themesSrc, `${name}.css`))
  // The theme files define `--chart1` to `--chart5`, but the Tailwind mapping in `tailwind.css` reads
  // `--chart-1` to `--chart-5`, so chart colors would not resolve. Rename them in the copy only: the
  // sources belong to apps/design-system and are left unchanged. Report the mismatch to its owners.
  const css = source.replaceAll(/--chart(\d)\b/g, '--chart-$1')
  write(out('styles', file), `@import './layers.css';\n@layer theme {\n${css}\n}\n`)
}

// styles/tailwind.css: Tailwind v4 theme mapping, variants and animations. Consumers import
// `tailwindcss` themselves and add an `@source` line for the SDK's `dist/`.
cpSync(path.join(stylesSrc, 'styles', 'tailwind'), out('styles', 'tailwind'), { recursive: true })
const globals = read(path.join(stylesSrc, 'styles', 'tailwind', 'globals.css'))
write(
  out('styles', 'tailwind.css'),
  globals.replace("@import 'tailwindcss';\n", '').replaceAll("'./", "'./tailwind/"),
)

// config: TypeScript base configs that consumers can extend.
const tsconfigDir = path.dirname(resolveFile('@homestuck/tsconfig/base.json'))

type TsConfig = { compilerOptions?: Record<string, unknown>; extends?: string } & Record<
  string,
  unknown
>

/**
 * Makes a workspace tsconfig usable from `node_modules`. Options that only make sense for the
 * workspace's own packages are removed, because TypeScript resolves them against the preset's
 * folder, which is inside the consumer's `node_modules`:
 *
 * - `include` and `exclude` would point at the preset's own folder, leaving the consumer with no
 *   input files.
 * - `tsBuildInfoFile` and `incremental` would write build info into `node_modules`.
 * - `types` would require `@types/node`, `@types/react` and `@types/react-dom` in every consumer.
 *
 * Consumers set `include`, `exclude` and `types` in their own tsconfig.
 */
const toConsumerConfig = (config: TsConfig, parent?: string): TsConfig => {
  const { exclude: _exclude, include: _include, ...rest } = config
  const {
    incremental: _incremental,
    tsBuildInfoFile: _tsBuildInfoFile,
    types: _types,
    ...compilerOptions
  } = config.compilerOptions ?? {}
  return { ...rest, ...(parent ? { extends: parent } : {}), compilerOptions }
}
const readConfig = (file: string) => readJson<TsConfig>(file)
const writeConfig = (file: string, config: TsConfig) => {
  write(file, `${JSON.stringify(config, null, 2)}\n`)
}
writeConfig(
  out('config', 'tsconfig.base.json'),
  toConsumerConfig(readConfig(path.join(tsconfigDir, 'base.json'))),
)
writeConfig(
  out('config', 'tsconfig.react.json'),
  toConsumerConfig(readConfig(path.join(tsconfigDir, 'react.json')), './tsconfig.base.json'),
)

// tokens: the DTCG source files, for tools that read design tokens directly.
const tokensDir = path.dirname(resolveFile('@homestuck/tokens/color.tokens.json'))
for (const file of ['color.tokens.json', 'gradient.tokens.json', 'resolver.json']) {
  cpSync(path.join(tokensDir, file), out('tokens', file))
}
