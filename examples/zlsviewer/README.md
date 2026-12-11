# zlsviewer

A browser viewer for z-weave `.zls` files. It is the reference implementation of the
[ZLS file format specification](../../spec/1.x/README.md).

![zlsviewer showing a draped garment, its 2D pattern pieces and the draping item list](screenshot01.png)

[Live demo](https://zlsviewer.z-emotion.com/)

## Features

- **3D view**: the draped garment on the posed avatar, with fabric textures and avatar materials.
- **2D view**: the flat pattern pieces on the pattern board, with a 50 cm scale bar.
- **Draping items**: every draping item in the file with its thumbnail and save time. Click one to load it.

Files are read in the browser only; nothing is uploaded.

## Usage

```sh
npm install
npm run dev
```

Open <http://localhost:5173>, then drag and drop a `.zls` file onto the page or use **File → Open** (`Ctrl+O`).

| Control | 3D view | 2D view |
|---|---|---|
| Drag | Rotate | Pan |
| Wheel | Zoom | Zoom |

Sample files are listed in the [specification](../../spec/1.x/README.md#samples). More are on the
[z-emotion asset library](https://z-emotion.com/asset-library) (**Help → Asset Library**).

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server. |
| `npm run build` | Type-check and build into `dist/`. |
| `npm run preview` | Serve the built `dist/`. |
| `npm run lint` | Run oxlint. |
| `npm run smoke -- <file.zls>` | Parse every draping item in a file from Node and print a summary. |
| `npm run check-textures -- <file.zls> [item name]` | Check that every material's textures resolve to a fabric bundle. |
| `python3 scripts/generate_assets.py` | Regenerate `public/environments/studio.hdr` and `public/textures/floor.png` (needs numpy). |

## Source layout

| Path | Description |
|---|---|
| `src/format/` | The `.zls` reader. No UI or Babylon.js code, so parsing also runs in Node (texture decoding needs a browser). |
| `src/components/` | UI: 3D view (Babylon.js), 2D pattern view (Konva), draping item panel, menus. |
| `src/state/` | Loading state for the open file and the selected draping item. |
| `scripts/` | Node scripts for checking real files without a browser, and the Python script that draws the 3D view's environment map and floor. |

## License

Copyright (c) 2026 z-emotion. zlsviewer is licensed under the [Apache License 2.0](LICENSE.md); see also the [NOTICE](NOTICE).
"z-emotion" and "z-weave" are trademarks of z-emotion and are not covered by this license.

The ZLS specification it implements is licensed separately, under [CC BY-ND 4.0](../../spec/LICENSE.md). See the repository [LICENSE.md](../../LICENSE.md) for how the licenses fit together.
