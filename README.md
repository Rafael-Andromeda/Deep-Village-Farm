# Deep Village Farm

2D farming RPG scaffold built with Phaser 3, TypeScript, and Vite. The official
Meadow Windmill and Hidden Oasis Tiled maps are integrated into the asset
pipeline. The minimum world scene supports map rendering, player movement,
Oasis spawn, tile-property collision, and switching between the two maps.

## Verified assets

- Meadow Windmill: 80x64 tiles, 16x16 px, six tile layers.
- Hidden Oasis: 80x64 tiles, 16x16 px, six tile layers and two preserved
  object layers, including the official `PlayerSpawn` marker.
- The asset manifest includes both maps, five sprite sheets, and 34 images.
- Oasis assets are sourced from
  `source-assets/ALL-ASSET-YANG-DIPAKAI.zip` ->
  `ALL ASSET YANG DIPAKAI/oasis map new.zip`.

## Commands

```bash
npm install
npm run assets:convert:meadow
npm run assets:convert:oasis
npm run assets:build
npm test
npm run build
npm run dev
```

In the world scene, use WASD or arrow keys to move, `O` to enter Hidden Oasis,
and `M` to return to Meadow Windmill. Meadow Windmill remains the default.

## Scope and verification

Hidden Oasis is an exploration-only map. It has no NPCs, quests, objectives,
rewards, dialogue, or gameplay interactions. Do not invent content without
official source data. Meadow Windmill quest content remains MQ-01..MQ-10.

The map conversion, asset dependencies, spawn object, domain tests, backend
tests, and asset pipeline have automated checks. Phaser/Vite build and browser
smoke tests must still be run after dependencies are available; scene rendering,
movement, and collision are not considered browser-verified until then.

`docs/GAME_LOGIC_SPEC.txt` is the authoritative gameplay specification.
`docs/VISUAL_ASSET_MAPPING.md` records the user-confirmed visual seed frame
indices only; those indices do not define gameplay IDs or crop/seed rules.
