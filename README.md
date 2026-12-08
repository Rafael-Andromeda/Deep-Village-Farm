# Deep Village Farm

2D farming RPG client scaffold built with Phaser 3, TypeScript, and Vite.
The Meadow Windmill map has been converted and structurally validated, but
has not yet been wired into Phaser or browser-tested as a playable scene.

## Current verified work

- Farming/progression domain modules and automated tests.
- TMX-to-TMJ converter with external TSX embedding and image copying.
- Meadow Windmill TMJ: 80x64 tiles, 16x16 tile size, six map layers.
- Go asset manifest generator (`public/assets/manifest.json`).
- Original art bundle preserved in `source-assets/`.

## Requirements

- Node.js 20+
- npm
- Python 3.10+ (asset converter/tests)
- Go 1.23+ (asset manifest pipeline)

## Commands

```bash
npm install
npm run test
npm run assets:convert:meadow
npm run assets:build
npm run build
npm run dev
```

The full build is currently blocked until dependencies are installed and the
Phaser scene placeholders are implemented. A successful domain test or asset
conversion does not mean the game is already playable.

## Source of truth

[`docs/GAME_LOGIC_SPEC.txt`](./docs/GAME_LOGIC_SPEC.txt) is the authoritative
gameplay specification. In case of conflict, follow it and update the handoff
files with verified outcomes.
