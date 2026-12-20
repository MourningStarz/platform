import type { TestHost, TestHostOptions } from '#harness/index'
import type { GameClient } from './index'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createTestHost } from '#harness/index'
import { CHANNEL, SdkError } from '#protocol/index'
import { manifest } from '#test/fixtures'

import { browserTransport, connect, MAX_RESULT_BYTES, toOrigin } from './index'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const track = (host: TestHost) => {
  cleanups.push(() => {
    host.close()
  })
  return host
}

const setup = async (
  options?: TestHostOptions,
): Promise<{ client: GameClient; host: TestHost }> => {
  const host = track(createTestHost(options))
  const client = await connect({
    manifest,
    requestTimeoutMs: 200,
    timeoutMs: 500,
    transport: host.transport,
  })
  cleanups.push(() => {
    client.close()
  })
  return { client, host }
}

const expectCode = async (promise: Promise<unknown>, code: SdkError['code']) => {
  const error: unknown = await promise.then(
    () => null,
    (error_: unknown) => error_,
  )
  expect(error).toBeInstanceOf(SdkError)
  expect((error as SdkError).code).toBe(code)
}

describe('connect', () => {
  it('completes the handshake and receives the launch context', async () => {
    const { client, host } = await setup({ context: { locale: 'fr-FR', params: { level: 2 } } })
    expect(host.protocol).toBe(1)
    expect(client.context).toMatchObject({ locale: 'fr-FR', params: { level: 2 }, protocol: 1 })
  })

  it('rejects an invalid manifest before contacting the host', async () => {
    const host = track(createTestHost())
    await expectCode(
      connect({ manifest: { ...manifest, id: 'Bad Id' }, transport: host.transport }),
      'INVALID',
    )
    expect(host.protocol).toBeNull()
  })

  it('times out when the host never connects', async () => {
    const host = createTestHost({ respondToHello: false })
    await expectCode(connect({ manifest, timeoutMs: 50, transport: host.transport }), 'TIMEOUT')
  })

  it('times out when the host connects but sends no context', async () => {
    const host = track(createTestHost({ sendInit: false }))
    await expectCode(connect({ manifest, timeoutMs: 50, transport: host.transport }), 'TIMEOUT')
  })

  it('does not connect when protocol ranges do not overlap', async () => {
    const host = createTestHost({ protocol: { max: 3, min: 2 } })
    await expectCode(connect({ manifest, timeoutMs: 50, transport: host.transport }), 'TIMEOUT')
    expect(host.protocol).toBeNull()
  })

  it('ignores connect messages from the wrong origin or window', async () => {
    const host = createTestHost({ respondToHello: false })
    const pending = connect({ manifest, timeoutMs: 80, transport: host.transport })
    const channel = new MessageChannel()
    cleanups.push(() => {
      channel.port1.close()
    })
    const data = { channel: CHANNEL, protocol: 1, type: 'connect' }
    host.deliver({ data, origin: 'https://evil.test', ports: [channel.port2], source: undefined })
    host.deliver({ data, origin: 'https://host.test', ports: [channel.port2], source: {} })
    await expectCode(pending, 'TIMEOUT')
  })
})

describe('browserTransport', () => {
  it('refuses to run outside an iframe', () => {
    expect(() => browserTransport({ allowedHostOrigins: ['https://host.test'] })).toThrow(SdkError)
  })

  it('normalizes origins and rejects non-http schemes', () => {
    expect(toOrigin('https://host.test/path?x=1')).toBe('https://host.test')
    expect(toOrigin('javascript:alert(1)')).toBeNull()
    expect(toOrigin('not a url')).toBeNull()
  })
})

describe('progress reporting', () => {
  it('sends ready, checkpoints and the outcome', async () => {
    const { client, host } = await setup()
    await client.ready()
    await client.checkpoint('reached-garden')
    await client.complete('win', { score: 10 })
    expect(host.requests.map((request) => [request.type, request.payload])).toEqual([
      ['ready', {}],
      ['checkpoint', { id: 'reached-garden' }],
      ['complete', { outcome: 'win', result: { score: 10 } }],
    ])
  })

  it('reports each checkpoint once', async () => {
    const { client, host } = await setup()
    await Promise.all([client.checkpoint('beat-miniboss'), client.checkpoint('beat-miniboss')])
    await client.checkpoint('beat-miniboss')
    expect(host.requests.filter((request) => request.type === 'checkpoint')).toHaveLength(1)
  })

  it('does not resend checkpoints already reached this run', async () => {
    const { client, host } = await setup({ context: { checkpoints: ['reached-garden'] } })
    await client.checkpoint('reached-garden')
    expect(host.requests).toHaveLength(0)
  })

  it('allows a failed checkpoint to be retried', async () => {
    let calls = 0
    const { client, host } = await setup({
      handlers: {
        checkpoint: () => {
          calls += 1
          if (calls === 1) throw new SdkError('RATE_LIMITED', 'slow down')
          return null
        },
      },
    })
    await expectCode(client.checkpoint('reached-garden'), 'RATE_LIMITED')
    await client.checkpoint('reached-garden')
    expect(host.requests.filter((request) => request.type === 'checkpoint')).toHaveLength(2)
  })

  it('rejects ids that are not declared in the manifest', async () => {
    const { client, host } = await setup()
    await expectCode(client.checkpoint('secret-room'), 'INVALID')
    await expectCode(client.complete('draw'), 'INVALID')
    await expectCode(client.achievements.unlock('speedrun'), 'INVALID')
    expect(host.requests).toHaveLength(0)
  })

  it('allows complete() only once', async () => {
    const { client } = await setup()
    await client.complete('lose')
    await expectCode(client.complete('win'), 'NOT_ALLOWED')
  })

  it('rejects oversized results', async () => {
    const { client } = await setup()
    await expectCode(client.complete('win', { blob: 'x'.repeat(5000) }), 'TOO_LARGE')
  })

  it('accepts a result of exactly 4096 bytes and rejects one byte more', async () => {
    // `{"a":""}` is 8 bytes, so 4088 ASCII characters fill the limit.
    const exact = { a: 'x'.repeat(MAX_RESULT_BYTES - 8) }
    expect(new TextEncoder().encode(JSON.stringify(exact))).toHaveLength(MAX_RESULT_BYTES)
    const first = await setup()
    await first.client.complete('win', exact)
    const second = await setup()
    await expectCode(
      second.client.complete('win', { a: 'x'.repeat(MAX_RESULT_BYTES - 7) }),
      'TOO_LARGE',
    )
  })

  it('counts bytes, not characters, against the result limit', async () => {
    // Each euro sign is one character and three bytes, so this is under 4096 characters but over 4096 bytes.
    const { client } = await setup()
    const result = { a: '\u20AC'.repeat(1363) }
    expect(JSON.stringify(result).length).toBeLessThan(MAX_RESULT_BYTES)
    await expectCode(client.complete('win', result), 'TOO_LARGE')
  })

  it('rejects a result that cannot be serialized as JSON', async () => {
    const { client } = await setup()
    await expectCode(client.complete('win', { count: 1n }), 'INVALID')
    const circular: Record<string, unknown> = {}
    circular.self = circular
    await expectCode(client.complete('win', circular), 'INVALID')
  })

  it('surfaces host errors with their code', async () => {
    const { client } = await setup({
      handlers: {
        complete: () => {
          throw new SdkError('CONFLICT', 'already completed elsewhere')
        },
      },
    })
    await expectCode(client.complete('win'), 'CONFLICT')
  })

  it('times out when the host does not answer a request', async () => {
    const { client } = await setup({
      handlers: { ready: () => new Promise<null>(() => undefined) },
    })
    await expectCode(client.ready(), 'TIMEOUT')
  })

  it('rejects an invalid result from the host', async () => {
    const { client } = await setup({
      handlers: { fullscreen: () => ({ granted: 'yes' }) as never },
    })
    await expectCode(client.fullscreen.request(), 'HOST_ERROR')
  })
})

describe('host coordination', () => {
  it('updates context and notifies listeners on host events', async () => {
    const { client, host } = await setup()
    const volumes: number[] = []
    const unsubscribe = client.on('volume', ({ volume }) => {
      volumes.push(volume)
    })
    host.emit('volume', { volume: 0.5 })
    host.emit('mute', { muted: true })
    await host.ping()
    unsubscribe()
    host.emit('volume', { volume: 0.2 })
    await host.ping()
    expect(volumes).toEqual([0.5])
    expect(client.context).toMatchObject({ muted: true, volume: 0.2 })
  })

  it('answers pings and drops malformed messages', async () => {
    const { client, host } = await setup()
    host.postRaw({ kind: 'event', payload: { volume: 7 }, type: 'volume' })
    host.postRaw('not an object')
    await expect(host.ping()).resolves.toBeUndefined()
    expect(client.context.volume).toBe(1)
  })

  it('refuses fullscreen when the host lacks the capability', async () => {
    const { client, host } = await setup({ context: { capabilities: [] } })
    expect(client.has('fullscreen')).toBe(false)
    await expectCode(client.fullscreen.request(), 'UNSUPPORTED')
    expect(host.requests).toHaveLength(0)
  })

  it('reports errors without throwing', async () => {
    const { client, host } = await setup()
    await client.reportError(new Error('boom'))
    const request = await host.waitFor('error')
    expect(request.payload.message).toBe('boom')
  })

  it('rejects requests after close()', async () => {
    const { client } = await setup()
    client.close()
    await expectCode(client.ready(), 'NOT_ALLOWED')
  })

  it('rejects requests still pending when close() is called', async () => {
    const { client, host } = await setup({
      handlers: { exit: () => new Promise<null>(() => undefined) },
    })
    const pending = client.exit()
    await host.waitFor('exit')
    client.close()
    await expectCode(pending, 'NOT_ALLOWED')
  })

  it('sends audio, progress, achievement and exit requests', async () => {
    const { client, host } = await setup()
    await client.audio.request('duck')
    await client.progress(1.5)
    await client.progress(-1)
    await client.achievements.unlock('no-hit')
    await expect(client.fullscreen.request()).resolves.toBe(true)
    await client.exit()
    expect(host.requests.map((request) => [request.type, request.payload])).toEqual([
      ['audio', { action: 'duck' }],
      ['progress', { value: 1 }],
      ['progress', { value: 0 }],
      ['achievement', { id: 'no-hit' }],
      ['fullscreen', {}],
      ['exit', {}],
    ])
  })

  it('reports a listener that throws and keeps notifying the others', async () => {
    const { client, host } = await setup()
    let calls = 0
    client.on('pause', () => {
      throw new Error('listener failed')
    })
    client.on('pause', () => {
      calls += 1
    })
    host.emit('pause', {})
    const request = await host.waitFor('error')
    expect(request.payload.message).toBe('listener failed')
    expect(calls).toBe(1)
  })

  it('answers unknown host requests with UNSUPPORTED', async () => {
    const { host } = await setup()
    host.postRaw({ id: 99, kind: 'request', payload: {}, type: 'eval' })
    // A request without an integer id cannot be answered, so it is dropped.
    host.postRaw({ id: 'x', kind: 'request', payload: {}, type: 'eval' })
    await host.ping()
    expect(host.responses.filter((response) => response.id === 99)).toEqual([
      {
        error: { code: 'UNSUPPORTED', message: 'Unknown request' },
        id: 99,
        kind: 'response',
        ok: false,
      },
    ])
    expect(host.responses).toHaveLength(2)
  })

  it('ignores unsolicited responses and events before or after init', async () => {
    const { client, host } = await setup()
    host.postRaw({ id: 12_345, kind: 'response', ok: true, result: null })
    host.postRaw({
      kind: 'event',
      payload: { ...client.context, locale: 'de-DE' },
      type: 'init',
    })
    await host.ping()
    expect(client.context.locale).toBe('en-US')
  })
})

describe('completion retries', () => {
  it('allows complete() again after a failed report', async () => {
    let calls = 0
    const { client, host } = await setup({
      handlers: {
        complete: () => {
          calls += 1
          if (calls === 1) throw new SdkError('HOST_ERROR', 'server unavailable')
          return null
        },
      },
    })
    await expectCode(client.complete('win'), 'HOST_ERROR')
    await client.complete('win')
    await expectCode(client.complete('win'), 'NOT_ALLOWED')
    expect(host.requests.filter((request) => request.type === 'complete')).toHaveLength(2)
  })

  it('blocks a second complete() while the first is in flight', async () => {
    const gate = Promise.withResolvers<null>()
    const { client } = await setup({ handlers: { complete: () => gate.promise } })
    const first = client.complete('win')
    await expectCode(client.complete('lose'), 'NOT_ALLOWED')
    gate.resolve(null)
    await expect(first).resolves.toBeUndefined()
  })
})

describe('test host', () => {
  it('connects only once when a game sends hello twice', async () => {
    const host = track(createTestHost())
    const posted = {
      channel: CHANNEL,
      client: 'x',
      manifestId: 'sample-game',
      protocol: { max: 1, min: 1 },
      type: 'hello',
    }
    const seen: unknown[] = []
    host.transport.subscribe((message) => {
      seen.push(message.data)
    })
    host.transport.postToHost(posted)
    host.transport.postToHost(posted)
    await host.connected
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toHaveLength(1)
    for (const message of seen) expect(message).toMatchObject({ type: 'connect' })
  })

  it('rejects ping before a game connects', async () => {
    const host = createTestHost()
    await expectCode(host.ping(), 'NOT_ALLOWED')
  })
})
