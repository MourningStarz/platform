# @homestuck/games

Contract between a host page and a game running in a sandboxed iframe on a separate origin.
Engine-agnostic, with no dependency on React, Payload or the CMS.

> Status: alpha, private. Games track, parked. Not part of `@homestuck/sdk`.
> Covers the protocol, the game client and the test harness. Saves,
> analytics, the Phaser plugin (`./phaser`) and the host component (`./host`) are not built yet.

## Entry points

| Entry                          | Runs in     | Contents                                                                   |
| ------------------------------ | ----------- | -------------------------------------------------------------------------- |
| `@homestuck/games/protocol` | Everywhere  | `game.json` manifest schema, message schemas, protocol version, `SdkError` |
| `@homestuck/games/client`   | Game iframe | `connect()` and the game-side API                                          |
| `@homestuck/games/harness`  | Tests       | `createTestHost()`, an in-memory host using a real `MessageChannel`        |

## Handshake

1. The host loads the game with `?host=<host origin>`. The game only proceeds if that origin is on
   its `allowedHostOrigins` list.
2. The game posts `hello` (manifest id, supported protocol range, SDK version) to `window.parent`,
   targeted at the host origin.
3. The host checks the message origin and source, picks the highest common protocol version and
   posts `connect` with one transferred `MessagePort`. The game ignores `connect` from any other
   origin or window.
4. All further traffic uses the private port. The host sends `init` with the launch context, and the
   game calls `ready()` once its first scene has loaded.

Every message is validated with Zod on receipt. Unknown or malformed messages are dropped, and
unknown requests are answered with `UNSUPPORTED`.

## Game usage

```ts
import { connect } from '@homestuck/games/client'

import manifest from '../game.json'

const sdk = await connect({ allowedHostOrigins: ['https://example.com'], manifest })

await sdk.ready()
sdk.on('pause', () => game.pause())

await sdk.checkpoint('reached-garden') // declared in game.json; reported once per run
await sdk.complete('win') // once per session
```

| Member                         | Behavior                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context`                      | Launch context: `params`, `locale`, `reducedMotion`, `volume`, `muted`, `guest`, `assetBase`, checkpoints already reached, host capabilities. Kept current on volume, mute and reduced-motion events |
| `ready()`                      | Signals the first scene has loaded                                                                                                                                                                   |
| `checkpoint(id)`               | Idempotent. Resolves immediately for checkpoints in `context.checkpoints`. A failed report can be retried                                                                                            |
| `complete(outcome, result?)`   | Once per session. `result` is limited to 4 KB of JSON                                                                                                                                                |
| `achievements.unlock(id)`      | Id must be declared in the manifest                                                                                                                                                                  |
| `progress(value)`              | Host UI hint, clamped to 0 to 1                                                                                                                                                                      |
| `audio.request(action)`        | `duck`, `stop` or `restore`                                                                                                                                                                          |
| `fullscreen.request()`         | Throws `UNSUPPORTED` if the host lacks the capability                                                                                                                                                |
| `exit()`, `reportError(error)` | Leave the game; report an error (never throws)                                                                                                                                                       |
| `on(event, listener)`          | `pause`, `resume`, `volume`, `mute`, `reducedMotion`, `visibility`                                                                                                                                   |
| `has(capability)`, `close()`   | Capability check; disconnect                                                                                                                                                                         |

Ids that are not declared in the manifest are rejected with `INVALID` before anything is sent.
Requests time out with `TIMEOUT`, and host failures keep their error code.

## Testing a game

```ts
import { connect } from '@homestuck/games/client'
import { createTestHost } from '@homestuck/games/harness'

const host = createTestHost({ context: { params: { level: 2 } } })
const sdk = await connect({ manifest, transport: host.transport })

await sdk.complete('win')
expect(host.requests.at(-1)).toMatchObject({ payload: { outcome: 'win' }, type: 'complete' })

sdk.close()
host.close()
```

`createTestHost` options simulate failures: `handlers` to return results or throw an `SdkError` per
request type, `respondToHello: false` or `sendInit: false` for handshake timeouts, and `protocol`
for version mismatches. `deliver()` and `postRaw()` send untrusted input to the game.

## Versioning

`GAME_PROTOCOL_VERSION` is an integer, separate from the package version. Additive changes keep it;
breaking changes bump it, and hosts keep supporting older versions so pinned game builds keep
running.

## Scripts

```sh
pnpm --filter @homestuck/games test
pnpm --filter @homestuck/games typecheck
```
