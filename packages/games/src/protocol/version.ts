/**
 * Integer protocol version, separate from the package's semver. Additive changes keep it; breaking
 * changes bump it, and hosts keep supporting older versions so pinned game builds keep running.
 */
export const GAME_PROTOCOL_VERSION = 1

/**
 * Version of this SDK, reported to the host in the `hello` message.
 */
export const CLIENT_VERSION = '0.0.0-alpha.0'

/**
 * An inclusive range of protocol versions.
 */
export type ProtocolRange = { max: number; min: number }

/**
 * Picks the highest protocol version both sides support.
 *
 * @param game The range the game supports.
 * @param host The range the host supports.
 * @returns The negotiated version, or `null` when the ranges do not overlap.
 */
export const negotiateProtocol = (game: ProtocolRange, host: ProtocolRange): null | number => {
  const version = Math.min(game.max, host.max)
  return version >= Math.max(game.min, host.min) ? version : null
}
