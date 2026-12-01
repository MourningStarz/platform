import type { GameManifestInput } from '#protocol/manifest'

/**
 * A valid manifest using original placeholder names.
 */
export const manifest = {
  achievements: [{ id: 'no-hit' }],
  aspect: '16:9',
  audio: 'own',
  checkpoints: [{ id: 'reached-garden' }, { id: 'beat-miniboss' }],
  engine: 'phaser',
  entry: 'index.html',
  id: 'sample-game',
  input: ['keyboard', 'mouse'],
  outcomes: [{ id: 'win' }, { id: 'lose' }],
  protocol: { max: 1, min: 1 },
  title: 'Sample Game',
  version: '1.0.0',
} satisfies GameManifestInput
