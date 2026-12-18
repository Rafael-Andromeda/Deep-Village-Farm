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

## Instalasi dan cara menjalankan game

### 1. Siapkan Node.js dan ekstrak proyek

Instal [Node.js 24 LTS](https://nodejs.org/en/download), yang sudah menyertakan npm.
Ekstrak `Deep-Village-Farm.zip`, lalu buka terminal di folder
`Deep-Village-Farm` yang berisi `package.json` dan `package-lock.json`.
Periksa apakah Node.js dan npm sudah bisa dipanggil:

```bash
node --version
npm --version
```

### 2. Instal dependensi

Jalankan perintah ini dari folder proyek. Koneksi internet diperlukan untuk
mengunduh dependensi saat instalasi pertama.

```bash
npm ci
```

### 3. Jalankan dan mainkan

1. Jalankan Vite dari folder proyek:

   ```bash
   npm run dev
   ```

2. Buka [http://localhost:5173](http://localhost:5173) di browser. Jika Vite
   memakai port lain, gunakan alamat **Local** yang tercetak di terminal.
3. Klik **START FARMING** atau tekan **Enter** untuk mulai bermain.
4. Biarkan terminal tetap terbuka selama bermain. Tekan **Ctrl+C** di terminal
   untuk menghentikan Vite.

Game berjalan di browser tanpa login atau server backend. Progres disimpan di
browser. Gunakan browser, profil, dan alamat yang sama untuk melanjutkan
simpanan. Aset yang diperlukan sudah tersedia di `public/assets`.

Jika PowerShell memblokir `npm.ps1`, gunakan `npm.cmd` sebagai pengganti
`npm`. Misalnya, jalankan `npm.cmd ci` dan `npm.cmd run dev`.

### Kontrol dasar

- **WASD** atau **tombol panah** untuk bergerak.
- **E** untuk berbicara dengan NPC, **F** untuk berinteraksi dengan area
  ladang, dan **1** atau **2** untuk memilih alat.
- **O** untuk menuju Hidden Oasis setelah mencapai level 10, dan **M** untuk
  kembali ke Meadow Windmill.

## Perintah pengembangan tambahan

Untuk membuat build dan meninjaunya secara lokal, jalankan kedua perintah berikut
secara berurutan. Buka alamat **Local** yang ditampilkan oleh Vite Preview.

```bash
npm run build
npm run preview
```

Saat mengubah sumber aset, gunakan perintah berikut. Konversi peta dan pengujian
memerlukan Python, sedangkan pembuatan manifest memerlukan Go 1.23 atau lebih baru.

```bash
npm run assets:convert:meadow
npm run assets:convert:oasis
npm run assets:build
npm test
```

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
