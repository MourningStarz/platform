import { describe, expect, it } from 'vite-plus/test'

import pkg from '../../package.json' with { type: 'json' }
import { CLIENT_VERSION } from './index'

describe('CLIENT_VERSION', () => {
  it('matches the version in package.json', () => {
    expect(CLIENT_VERSION).toBe(pkg.version)
  })
})
