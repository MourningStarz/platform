import { describe, expect, it } from 'vite-plus/test'

import { name } from './index'

describe('@homestuck/{{name}}', () => {
  it('exports its name', () => {
    expect(name).toBe('@homestuck/{{name}}')
  })
})
