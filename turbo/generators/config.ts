import type { PlopTypes } from '@turbo/gen'

const templates = 'templates/package'

const add = (path: string, templateFile: string): PlopTypes.ActionType => ({
  path,
  templateFile: `${templates}/${templateFile}`,
  type: 'add',
})

export default function generator(plop: PlopTypes.NodePlopAPI): void {
  plop.setGenerator('package', {
    actions: [
      add('packages/{{name}}/package.json', 'package.json.tpl'),
      add('packages/{{name}}/tsconfig.json', 'tsconfig.json.tpl'),
      add('packages/{{name}}/vite.config.ts', 'vite.config.ts.tpl'),
      add('packages/{{name}}/README.md', 'README.md.tpl'),
      add('packages/{{name}}/src/index.ts', 'index.ts.tpl'),
      add('packages/{{name}}/src/index.test.ts', 'index.test.ts.tpl'),
      add('.changeset/{{name}}-init.md', 'changeset.md.tpl'),
    ],
    description: 'Create a private library package with tests, a README and a changeset',
    prompts: [
      {
        message: 'Package name, without the @homestuck/ scope (for example "safe-css"):',
        name: 'name',
        type: 'input',
        validate: (input: string) =>
          /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(input) ||
          'Use lowercase letters, numbers and dashes.',
      },
      {
        message: 'One-line description:',
        name: 'description',
        type: 'input',
        validate: (input: string) => input.trim().length > 0 || 'A description is required.',
      },
    ],
  })
}
