{
  "name": "@homestuck/{{name}}",
  "private": true,
  "description": "{{description}}",
  "type": "module",
  "imports": {
    "#*": "./src/*.ts"
  },
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "clean": "rm -rf .turbo node_modules",
    "format": "vp fmt",
    "lint": "vp lint",
    "test": "vp test run",
    "typecheck": "tsc --noEmit --emitDeclarationOnly false"
  },
  "devDependencies": {
    "@homestuck/tsconfig": "workspace:^",
    "@homestuck/vitest-config": "workspace:^"
  }
}
