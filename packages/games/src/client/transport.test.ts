import type { WindowMessage } from './transport'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { CHANNEL } from '#protocol/messages'
import { manifest } from '#test/fixtures'

import { browserTransport, connect } from './index'

type Posted = { message: unknown; targetOrigin: string }

/**
 * Stubs the globals an iframe sees: `location`, `parent` and window message listeners. Node has
 * none of them, so this also proves the transport only touches what it declares.
 */
const stubIframe = (href: string) => {
  const posted: Posted[] = []
  const listeners = new Set<(event: MessageEvent) => void>()
  const parent = {
    postMessage: (message: unknown, targetOrigin: string) => {
      posted.push({ message, targetOrigin })
    },
  }
  vi.stubGlobal('location', { href })
  vi.stubGlobal('parent', parent)
  vi.stubGlobal('addEventListener', (type: string, listener: (event: MessageEvent) => void) => {
    if (type === 'message') listeners.add(listener)
  })
  vi.stubGlobal('removeEventListener', (type: string, listener: (event: MessageEvent) => void) => {
    if (type === 'message') listeners.delete(listener)
  })
  const dispatch = (message: WindowMessage) => {
    for (const listener of listeners) listener(message as unknown as MessageEvent)
  }
  return { dispatch, listeners, parent, posted }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const GAME_URL = 'https://game.test/index.html'

describe('browserTransport', () => {
  it('accepts an allowlisted host origin and targets it when posting', () => {
    const iframe = stubIframe(`${GAME_URL}?host=https://host.test`)
    const transport = browserTransport({ allowedHostOrigins: ['https://host.test'] })
    expect(transport.hostOrigin).toBe('https://host.test')
    transport.postToHost({ hello: true })
    expect(iframe.posted).toEqual([{ message: { hello: true }, targetOrigin: 'https://host.test' }])
    expect(transport.isHostWindow(iframe.parent)).toBe(true)
    expect(transport.isHostWindow({})).toBe(false)
  })

  it('normalizes origins on both sides of the comparison', () => {
    stubIframe(`${GAME_URL}?host=${encodeURIComponent('https://HOST.test/some/path')}`)
    const transport = browserTransport({ allowedHostOrigins: ['https://host.test/'] })
    expect(transport.hostOrigin).toBe('https://host.test')
  })

  it.each([
    ['a missing host parameter', GAME_URL],
    ['a host that is not allowlisted', `${GAME_URL}?host=https://evil.test`],
    ['a lookalike subdomain', `${GAME_URL}?host=https://host.test.evil.test`],
    ['a different port', `${GAME_URL}?host=https://host.test:8443`],
    ['a different scheme', `${GAME_URL}?host=http://host.test`],
    ['a javascript: URL', `${GAME_URL}?host=javascript:alert(1)`],
  ])('rejects %s', (_, href) => {
    stubIframe(href)
    expect(() => browserTransport({ allowedHostOrigins: ['https://host.test'] })).toThrow(
      expect.objectContaining({ code: 'NOT_ALLOWED' }),
    )
  })

  it('rejects a page that is not inside an iframe', () => {
    stubIframe(`${GAME_URL}?host=https://host.test`)
    vi.stubGlobal('parent', globalThis)
    expect(() => browserTransport({ allowedHostOrigins: ['https://host.test'] })).toThrow(
      expect.objectContaining({ code: 'NOT_ALLOWED' }),
    )
  })

  it('reads a custom query parameter', () => {
    stubIframe(`${GAME_URL}?embedder=https://host.test`)
    const transport = browserTransport({
      allowedHostOrigins: ['https://host.test'],
      hostParam: 'embedder',
    })
    expect(transport.hostOrigin).toBe('https://host.test')
  })

  it('forwards window messages and stops after unsubscribing', () => {
    const iframe = stubIframe(`${GAME_URL}?host=https://host.test`)
    const transport = browserTransport({ allowedHostOrigins: ['https://host.test'] })
    const received: unknown[] = []
    const unsubscribe = transport.subscribe((message) => {
      received.push(message.data)
    })
    iframe.dispatch({ data: 1, origin: 'https://host.test', ports: [], source: iframe.parent })
    unsubscribe()
    iframe.dispatch({ data: 2, origin: 'https://host.test', ports: [], source: iframe.parent })
    expect(received).toEqual([1])
    expect(iframe.listeners.size).toBe(0)
  })

  it('connects end to end through the default transport', async () => {
    const iframe = stubIframe(`${GAME_URL}?host=https://host.test`)
    const channel = new MessageChannel()
    const pending = connect({ allowedHostOrigins: ['https://host.test'], manifest, timeoutMs: 500 })

    await vi.waitFor(() => {
      expect(iframe.posted).toHaveLength(1)
    })
    expect(iframe.posted[0]).toMatchObject({
      message: { channel: CHANNEL, manifestId: manifest.id, type: 'hello' },
      targetOrigin: 'https://host.test',
    })

    iframe.dispatch({
      data: { channel: CHANNEL, protocol: 1, type: 'connect' },
      origin: 'https://host.test',
      ports: [channel.port2],
      source: iframe.parent,
    })
    channel.port1.postMessage({
      kind: 'event',
      payload: {
        assetBase: 'https://game.test/',
        capabilities: [],
        checkpoints: [],
        guest: false,
        locale: 'en-US',
        muted: false,
        params: {},
        protocol: 1,
        reducedMotion: true,
        volume: 0.5,
      },
      type: 'init',
    })

    const client = await pending
    expect(client.context).toMatchObject({ reducedMotion: true, volume: 0.5 })
    expect(iframe.listeners.size).toBe(0)
    client.close()
    channel.port1.close()
  })
})
