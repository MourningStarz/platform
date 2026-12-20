import type { GameClient } from '#client/index'
import type { Loopback } from '#harness/index'
import type { Host, HostAdapter } from './host'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { connect, MAX_RESULT_BYTES } from '#client/index'
import { createLoopback } from '#harness/index'
import { CHANNEL, SdkError } from '#protocol/index'
import { manifest } from '#test/fixtures'

import { createHost } from './host'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const hello = {
  channel: CHANNEL,
  client: '0.0.0-alpha.0',
  manifestId: manifest.id,
  protocol: { max: 1, min: 1 },
  type: 'hello',
}

const fullAdapter = (): Required<HostAdapter> => ({
  achievement: vi.fn<NonNullable<HostAdapter['achievement']>>(),
  audio: vi.fn<NonNullable<HostAdapter['audio']>>(),
  checkpoint: vi.fn<NonNullable<HostAdapter['checkpoint']>>(),
  complete: vi.fn<NonNullable<HostAdapter['complete']>>(),
  error: vi.fn<NonNullable<HostAdapter['error']>>(),
  exit: vi.fn<NonNullable<HostAdapter['exit']>>(),
  fullscreen: vi.fn<NonNullable<HostAdapter['fullscreen']>>(() => true),
  progress: vi.fn<NonNullable<HostAdapter['progress']>>(),
  ready: vi.fn<NonNullable<HostAdapter['ready']>>(),
})

const setupHost = (
  loopback: Loopback,
  options: Partial<Parameters<typeof createHost>[0]> = {},
): Host => {
  const host = createHost({ manifest, transport: loopback.hostTransport, ...options })
  cleanups.push(() => {
    host.close()
  })
  return host
}

const setup = async (
  options: Partial<Parameters<typeof createHost>[0]> = {},
): Promise<{ client: GameClient; host: Host; loopback: Loopback }> => {
  const loopback = createLoopback()
  const host = setupHost(loopback, options)
  const client = await connect({
    manifest,
    requestTimeoutMs: 300,
    timeoutMs: 500,
    transport: loopback.clientTransport,
  })
  cleanups.push(() => {
    client.close()
  })
  return { client, host, loopback }
}

/**
 * A game that skips the client library, so a test can send requests the client would refuse.
 */
const rawGame = async (loopback: Loopback, host: Host) => {
  const connectMessage = Promise.withResolvers<MessagePort>()
  const unsubscribe = loopback.clientTransport.subscribe((message) => {
    if (message.ports[0]) connectMessage.resolve(message.ports[0])
  })
  loopback.clientTransport.postToHost(hello)
  const port = await connectMessage.promise
  unsubscribe()
  await host.connected
  const events: unknown[] = []
  const waiting = new Map<number, (message: Record<string, unknown>) => void>()
  const initReceived = Promise.withResolvers<undefined>()
  port.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as Record<string, unknown>
    if (data.kind === 'response' && typeof data.id === 'number') {
      waiting.get(data.id)?.(data)
      return
    }
    events.push(data)
    if (data.type === 'init') initReceived.resolve(undefined)
  })
  port.start()
  await initReceived.promise
  cleanups.push(() => {
    port.close()
  })
  let nextId = 0
  const request = (type: string, payload: unknown = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const id = nextId++
      waiting.set(id, resolve)
      port.postMessage({ id, kind: 'request', payload, type })
    })
  return { events, port, request }
}

const errorCode = (response: Record<string, unknown>) =>
  (response.error as { code?: string } | undefined)?.code

describe('handshake', () => {
  it('connects a real client and sends the launch context', async () => {
    const { client, host } = await setup({
      adapter: fullAdapter(),
      context: { checkpoints: ['reached-garden'], params: { level: 2 } },
    })
    await host.connected
    expect(host.state).toBe('connected')
    expect(host.protocol).toBe(1)
    expect(client.context).toMatchObject({
      checkpoints: ['reached-garden'],
      guest: true,
      locale: 'en-US',
      params: { level: 2 },
      protocol: 1,
    })
  })

  it('offers only the capabilities the adapter supports', async () => {
    const { client } = await setup({ adapter: { fullscreen: () => true } })
    expect(client.has('fullscreen')).toBe(true)
    expect(client.has('audio-duck')).toBe(false)
    expect(client.has('progress')).toBe(false)
  })

  it('lets the caller override the capabilities', async () => {
    const { client } = await setup({
      adapter: fullAdapter(),
      context: { capabilities: ['progress'] },
    })
    expect(client.has('progress')).toBe(true)
    expect(client.has('fullscreen')).toBe(false)
  })

  it('ignores a hello from the wrong origin', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { handshakeTimeoutMs: 50 })
    loopback.deliverToHost({ data: hello, origin: 'https://evil.test' })
    await expect(host.connected).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('ignores a hello that does not come from the game window', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { handshakeTimeoutMs: 50 })
    loopback.deliverToHost({ data: hello, source: {} })
    await expect(host.connected).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('ignores a hello for another manifest id', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { handshakeTimeoutMs: 50 })
    loopback.deliverToHost({ data: { ...hello, manifestId: 'other-game' } })
    await expect(host.connected).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('ignores a hello when the protocol ranges do not overlap', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { handshakeTimeoutMs: 50 })
    loopback.deliverToHost({ data: { ...hello, protocol: { max: 3, min: 2 } } })
    await expect(host.connected).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('negotiates the highest common protocol version', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { protocol: { max: 3, min: 1 } })
    const game = await rawGame(loopback, host)
    expect(host.protocol).toBe(1)
    expect(game.events[0]).toMatchObject({ kind: 'event', payload: { protocol: 1 }, type: 'init' })
  })

  it('ignores malformed hello messages', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { handshakeTimeoutMs: 50 })
    loopback.deliverToHost({ data: { ...hello, extra: true } })
    loopback.deliverToHost({ data: 'hello' })
    loopback.deliverToHost({ data: null })
    await expect(host.connected).rejects.toMatchObject({ code: 'TIMEOUT' })
    expect(host.state).toBe('closed')
  })

  it('serves one connection and ignores a second hello', async () => {
    const { host, loopback } = await setup()
    const second = vi.fn()
    const unsubscribe = loopback.clientTransport.subscribe(second)
    loopback.clientTransport.postToHost(hello)
    await new Promise((resolve) => setTimeout(resolve, 20))
    unsubscribe()
    expect(second).not.toHaveBeenCalled()
    expect(host.state).toBe('connected')
  })

  it('rejects connected when the frame cannot be reached', async () => {
    const loopback = createLoopback()
    const host = createHost({
      manifest,
      transport: {
        ...loopback.hostTransport,
        postToGame: () => {
          throw new SdkError('NOT_ALLOWED', 'The game frame is not attached')
        },
      },
    })
    loopback.clientTransport.postToHost(hello)
    await expect(host.connected).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
    expect(host.state).toBe('closed')
  })

  it('rejects an invalid manifest or launch context when created', () => {
    const { hostTransport } = createLoopback()
    expect(() =>
      createHost({ manifest: { ...manifest, id: 'Bad Id' }, transport: hostTransport }),
    ).toThrow(expect.objectContaining({ code: 'INVALID' }))
    expect(() =>
      createHost({ context: { volume: 2 }, manifest, transport: hostTransport }),
    ).toThrow(expect.objectContaining({ code: 'INVALID' }))
  })
})

describe('requests from a real client', () => {
  it('calls the adapter for ready, progress, audio and fullscreen', async () => {
    const adapter = fullAdapter()
    const { client, host } = await setup({ adapter })
    await client.ready()
    await host.ready
    await client.progress(0.5)
    await client.audio.request('duck')
    expect(await client.fullscreen.request()).toBe(true)
    expect(adapter.ready).toHaveBeenCalledOnce()
    expect(adapter.progress).toHaveBeenCalledWith(0.5)
    expect(adapter.audio).toHaveBeenCalledWith('duck')
    expect(adapter.fullscreen).toHaveBeenCalledOnce()
  })

  it('records a checkpoint once and answers repeats without the adapter', async () => {
    const adapter = fullAdapter()
    const { client } = await setup({ adapter, context: { checkpoints: ['beat-miniboss'] } })
    await client.checkpoint('reached-garden')
    await client.checkpoint('reached-garden')
    await client.checkpoint('beat-miniboss')
    expect(adapter.checkpoint).toHaveBeenCalledTimes(1)
    expect(adapter.checkpoint).toHaveBeenCalledWith('reached-garden')
  })

  it('records a checkpoint again after the adapter failed', async () => {
    const adapter = fullAdapter()
    vi.mocked(adapter.checkpoint).mockRejectedValueOnce(new Error('database down'))
    const { client } = await setup({ adapter })
    await expect(client.checkpoint('reached-garden')).rejects.toMatchObject({ code: 'HOST_ERROR' })
    await client.checkpoint('reached-garden')
    expect(adapter.checkpoint).toHaveBeenCalledTimes(2)
  })

  it('records an achievement and the outcome with its result', async () => {
    const adapter = fullAdapter()
    const { client } = await setup({ adapter })
    await client.achievements.unlock('no-hit')
    await client.complete('win', { score: 10 })
    expect(adapter.achievement).toHaveBeenCalledWith('no-hit')
    expect(adapter.complete).toHaveBeenCalledWith('win', { score: 10 })
  })

  it('lets the game report an error and exit', async () => {
    const adapter = fullAdapter()
    const { client } = await setup({ adapter })
    await client.reportError(new Error('boom'))
    await client.exit()
    expect(adapter.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }))
    expect(adapter.exit).toHaveBeenCalledOnce()
  })

  it('answers UNSUPPORTED for requests the adapter does not handle', async () => {
    const { client } = await setup({ adapter: {} })
    await expect(client.audio.request('duck')).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    await expect(client.fullscreen.request()).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    await expect(client.exit()).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    await expect(client.complete('win')).rejects.toMatchObject({ code: 'UNSUPPORTED' })
  })

  it('passes an SdkError from the adapter through with its code', async () => {
    const adapter = fullAdapter()
    vi.mocked(adapter.complete).mockRejectedValueOnce(new SdkError('CONFLICT', 'already done'))
    const { client } = await setup({ adapter })
    await expect(client.complete('win')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'already done',
    })
  })

  it('does not leak the message of an unexpected adapter error', async () => {
    const adapter = fullAdapter()
    vi.mocked(adapter.checkpoint).mockRejectedValueOnce(new Error('mongodb://admin:secret@db'))
    const { client } = await setup({ adapter })
    const error: unknown = await client
      .checkpoint('reached-garden')
      .catch((error_: unknown) => error_)
    expect(error).toMatchObject({ code: 'HOST_ERROR' })
    expect((error as Error).message).not.toContain('secret')
  })

  it('allows complete() only once, but again after a failed report', async () => {
    const adapter = fullAdapter()
    vi.mocked(adapter.complete).mockRejectedValueOnce(new Error('network'))
    const { client } = await setup({ adapter })
    await expect(client.complete('win')).rejects.toMatchObject({ code: 'HOST_ERROR' })
    await client.complete('lose')
    await expect(client.complete('win')).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
    expect(adapter.complete).toHaveBeenCalledTimes(2)
  })
})

describe('requests the client library would not send', () => {
  it('rejects ids the manifest does not declare', async () => {
    const adapter = fullAdapter()
    const loopback = createLoopback()
    const host = setupHost(loopback, { adapter })
    const game = await rawGame(loopback, host)
    expect(errorCode(await game.request('checkpoint', { id: 'made-up' }))).toBe('INVALID')
    expect(errorCode(await game.request('achievement', { id: 'made-up' }))).toBe('INVALID')
    expect(errorCode(await game.request('complete', { outcome: 'draw' }))).toBe('INVALID')
    expect(adapter.checkpoint).not.toHaveBeenCalled()
    expect(adapter.achievement).not.toHaveBeenCalled()
    expect(adapter.complete).not.toHaveBeenCalled()
  })

  it('enforces the result size limit in bytes', async () => {
    const adapter = fullAdapter()
    const loopback = createLoopback()
    const host = setupHost(loopback, { adapter })
    const game = await rawGame(loopback, host)
    // Each euro sign is one character and three bytes: under the limit in characters, over in bytes.
    const result = { a: '\u20AC'.repeat(1363) }
    expect(JSON.stringify(result).length).toBeLessThan(MAX_RESULT_BYTES)
    expect(errorCode(await game.request('complete', { outcome: 'win', result }))).toBe('TOO_LARGE')
    expect(adapter.complete).not.toHaveBeenCalled()
    const exact = { a: 'x'.repeat(MAX_RESULT_BYTES - 8) }
    const accepted = await game.request('complete', { outcome: 'win', result: exact })
    expect(accepted.ok).toBe(true)
  })

  it('answers an unknown request with UNSUPPORTED and drops other junk', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback, { adapter: fullAdapter() })
    const game = await rawGame(loopback, host)
    expect(errorCode(await game.request('teleport'))).toBe('UNSUPPORTED')
    expect(errorCode(await game.request('progress', { value: 5 }))).toBe('UNSUPPORTED')
    game.port.postMessage('junk')
    game.port.postMessage({ kind: 'request' })
    const ready = await game.request('ready')
    expect(ready.ok).toBe(true)
  })

  it('answers RATE_LIMITED when too many requests are in progress', async () => {
    const release = Promise.withResolvers<undefined>()
    const adapter = fullAdapter()
    vi.mocked(adapter.progress).mockImplementation(() => release.promise)
    const loopback = createLoopback()
    const host = setupHost(loopback, { adapter, maxConcurrentRequests: 2 })
    const game = await rawGame(loopback, host)
    const first = game.request('progress', { value: 0.1 })
    const second = game.request('progress', { value: 0.2 })
    const third = await game.request('progress', { value: 0.3 })
    expect(errorCode(third)).toBe('RATE_LIMITED')
    release.resolve(undefined)
    const firstResponse = await first
    const secondResponse = await second
    expect(firstResponse.ok).toBe(true)
    expect(secondResponse.ok).toBe(true)
  })
})

describe('events and lifecycle', () => {
  it('sends events to the game', async () => {
    const { client, host } = await setup()
    const listener = vi.fn()
    client.on('volume', listener)
    host.emit('volume', { volume: 0.25 })
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledWith({ volume: 0.25 })
    })
    expect(client.context.volume).toBe(0.25)
  })

  it('refuses to send an invalid event or send before connecting', () => {
    const loopback = createLoopback()
    const host = setupHost(loopback)
    expect(() => {
      host.emit('pause', {})
    }).toThrow(expect.objectContaining({ code: 'NOT_ALLOWED' }))
  })

  it('rejects an invalid event payload', async () => {
    const { host } = await setup()
    expect(() => {
      host.emit('volume', { volume: 3 })
    }).toThrow(expect.objectContaining({ code: 'INVALID' }))
  })

  it('pings the game and times out when it does not answer', async () => {
    const { host } = await setup()
    await host.ping()
    const loopback = createLoopback()
    const quiet = setupHost(loopback, { requestTimeoutMs: 30 })
    const game = await rawGame(loopback, quiet)
    expect(game.events[0]).toMatchObject({ type: 'init' })
    await expect(quiet.ping()).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('closes cleanly and rejects what is pending', async () => {
    const { host } = await setup()
    const pending = host.ping()
    host.close()
    await expect(pending).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
    expect(host.state).toBe('closed')
    host.close()
    await expect(host.ping()).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
  })

  it('rejects connected when closed before the game connects', async () => {
    const loopback = createLoopback()
    const host = setupHost(loopback)
    host.close()
    await expect(host.connected).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
  })
})
