# ZLS File Format Specification

The `.zls` file format written by z-weave.

- **File version:** 1.99.46.
- **Status:** Living document.

## Contents

- [Introduction](#introduction)
  - [Scope](#scope)
  - [Status markers](#status-markers)
  - [Conformance language](#conformance)
  - [Data types](#data-types)
  - [Sample files](#samples)
- [1. Container](#s1)
- [2. UUID encoding](#s2)
- [3. history.json](#s3)
- [4. drapingBoardHeader](#s4)
- [5. drapingItemHeader](#s5)
- [6. scene.zls](#s6)
  - [6.1 clothPatterns](#s6.1)
  - [6.2 materials](#s6.2)
  - [6.3 mannequins](#s6.3)
  - [6.4 2D pattern geometry](#s6.4)
  - [6.5 Design objects](#s6.5)
- [7. simWorldData](#s7)
  - [7.1 Fixed descriptors](#s7.1)
  - [7.2 Cloth array](#s7.2)
  - [7.3 Draped positions](#s7.3)
  - [7.4 Object classification](#s7.4)
  - [7.5 uvs are not texcoords](#s7.5)
  - [7.6 Quantizer](#s7.6)
- [8. Fabric asset bundles](#s8)
  - [8.1 Accessory bundles](#s8.1)
- [9. Avatar asset bundles](#s9)
  - [9.1 Rigid avatar parts](#s9.1)
  - [9.2 Pose bundles](#s9.2)
  - [9.3 Body preset bundles](#s9.3)
- [10. mesh.zmesh](#s10)
- [11. Fabric Placer UV transform](#s11)
- [12. Normals and tangents](#s12)
  - [12.1 Normals](#s12.1)
  - [12.2 Crease angle](#s12.2)
  - [12.3 Tangents](#s12.3)
  - [12.4 Units and axes](#s12.4)
- [13. Materials](#s13)
  - [13.1 Fabric transparency](#s13.1)
  - [13.2 Avatar materials](#s13.2)
- [A. Magic numbers](#appendix-a)
- [B. Not covered](#appendix-b)

[sample]: https://d3iunbgdtjpgwl.cloudfront.net/v1/20250404T051655_7VB4vbUxrq/garment/asset/M_Long%20sleeve%20t-shirt.zls

<a id="introduction"></a>
## Introduction

<a id="scope"></a>
### Scope

This document describes the on-disk layout of `.zls` files, so that a reader can be written from this document alone. It covers only the fields this project actually reads. Fields that nothing needs yet are listed in [Appendix B](#appendix-b) but not described.

Sections [11](#s11)–[13](#s13) are not about bytes in the file. They describe how z-weave turns the stored data into its glTF export (texture coordinates, normals, tangents, materials). A reader that only wants the raw data can skip them; a reader that wants to match z-weave's own glTF output needs them.

<a id="status-markers"></a>
### Status markers

| Marker | Meaning |
|---|---|
| *confirmed* | Checked against real sample files (`samples/*.zls`) and/or z-weave's own glTF exports. |
| *traced* | Believed correct, but not checked against sample bytes (for example, a version branch that no sample uses). |
| *approximate* | The real value is not stored in the file; this project computes a close substitute. |
| *unknown* | Known to exist, layout not worked out. |

A marker on a section heading applies to the whole section unless a field says otherwise.

<a id="conformance"></a>
### Conformance language

The key words **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT** and **MAY** are used as described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119). They apply to readers; this document does not describe how to write `.zls` files.

Text marked *informative* or placed in a note box explains the rules but adds none.

<a id="data-types"></a>
### Data types

All binary values are **little-endian** unless stated otherwise. The only exception is the file signature ([section 1](#s1)).

Unless stated otherwise, binary records are written field by field with **no padding** and no index or seek table. A reader is a single cursor that moves from start to end. The one exception is `mesh.zmesh` ([section 10](#s10)), which is a raw C struct dump and contains padding.

| Type | Size | Description |
|---|---|---|
| `uint8` / `int8` | 1 | Unsigned / signed 8-bit integer |
| `uint16` | 2 | Unsigned 16-bit integer |
| `int32` / `uint32` | 4 | Signed / unsigned 32-bit integer |
| `int64` / `uint64` | 8 | Signed / unsigned 64-bit integer |
| `float` | 4 | IEEE 754 binary32 |
| `bool` | 1 | `0` = false, `1` = true |
| `char[N]` | N | Raw bytes, not null-terminated unless stated |
| `vec2` | 8 | `float x, y` |
| `vec3` | 12 | `float x, y, z` |
| `Version` | 12 | `int32 major, minor, build` |
| `Uuid` | 16 | `int64 a, b` — see [section 2](#s2) |

Layouts are written in a C-like pseudo-syntax. `T name[count]` is `count` consecutive values of type `T`. A comment such as `// if simVersion >= 1.59` means the field is present only when the condition is true.

<a id="samples"></a>
### Sample files

Real `.zls` files saved by z-weave. Every *confirmed* statement in this document was checked against some of them. The figures use [M_Long sleeve t-shirt.zls][sample]. `just samples` downloads all of them into `samples/`.

| File | Size |
|---|--:|
| [W_Pants.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250404T045012_E9AtvuHXke/garment/asset/W_Pants.zls) | 101 MB |
| [W_Acordian Skirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250404T045451_osXPLjLlw1/garment/asset/W_Acordian+Skirt.zls) | 105 MB |
| [W_T-shirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250404T050759_GVEFmeA3oA/garment/asset/W_T-shirt.zls) | 99 MB |
| [M_Long sleeve t-shirt.zls][sample] | 86 MB |
| [M_Raglan Sleeve Vasity Jacket.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250416T092555_x-GI_MqEht/garment/asset/M_Raglan+Sleeve+Vasity+Jacket.zls) | 361 MB |
| [M_Mesh Knitted Short Sleeve Shirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T045928_PVt9joAn2W/garment/asset/M_Mesh+Knitted+Short+Sleeve+Shirt.zls) | 186 MB |
| [M_Polo Shirt & Pants.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T050018_Y9s2UjKvvh/garment/asset/M_Polo%20Shirt%20&%20Pants.zls) | 208 MB |
| [M_Vasity jacket.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T050546_7hgz22mwht/garment/asset/M_Vasity%20jacket.zls) | 399 MB |
| [W_Black Long Sleeve Dress.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T050717_-ZMsWnqg6J/garment/asset/W_Black%20Long%20Sleeve%20Dress.zls) | 320 MB |
| [W_Bra top & Leggings.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T050738_AsjBJg4VXs/garment/asset/W_Bra%20top%20&%20Leggings.zls) | 145 MB |
| [W_High School Uniform.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T050942_hBTAuSsDkr/garment/asset/W_High%20School%20Uniform.zls) | 191 MB |
| [W_Long sleeve top & Wrap skirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051147_h939-botYd/garment/asset/W_Long%20sleeve%20top%20&%20Wrap%20skirt.zls) | 218 MB |
| [W_Mesh Jumper.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051210_qDZpcil8a3/garment/asset/W_Mesh%20Jumper.zls) | 156 MB |
| [W_Navy Swimsuit.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051232_EXu1VL423k/garment/asset/W_Navy%20Swimsuit.zls) | 351 MB |
| [W_PK shirt & Long skirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051413_BEaQyW-_W7/garment/asset/W_PK%20shirt%20&%20Long%20skirt.zls) | 227 MB |
| [W_Puffed Sleeve Midi dress.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051641_YqoFCZf_RN/garment/asset/W_Puffed%20Sleeve%20Midi%20dress.zls) | 146 MB |
| [W_Waffle Knit Hoodie.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T051958_IQjwS0fyX0/garment/asset/W_Waffle%20Knit%20Hoodie.zls) | 155 MB |
| [M_Guardsuit.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T052321_0jHi6fQzfI/garment/asset/M_Guardsuit.zls) | 120 MB |
| [M_Tracksuit.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250418T053524_HsEFZHlyO_/garment/asset/M_Tracksuit.zls) | 227 MB |
| [W_Pleated_Skirt.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250723T054517_db4-LlqIDD/garment/asset/W_Pleated_Skirt.zls) | 102 MB |
| [W_Flared_Skirt_ce99e2.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20250723T054628_fER-Cw5WcA/garment/asset/W_Flared_Skirt_ce99e2.zls) | 111 MB |
| [m_pants-suit-set-up.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260311T083038_VK1NTuVA6B/garment/asset/m_pants-suit-set-up.zls) | 119 MB |
| [w_cropped-leather-biker.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260324T042606_1A3bnas2Wp/garment/asset/w_cropped-leather-biker.zls) | 135 MB |
| [w_anorak-coat.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260324T045129_3C3B6AMVad/garment/asset/w_anorak-coat.zls) | 128 MB |
| [w_cargo-pants.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260324T053027_czZR6kLbXF/garment/asset/w_cargo-pants.zls) | 128 MB |
| [w_pique-sleeveless-top.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260402T045531_J36-IP6acR/garment/asset/w_pique-sleeveless-top.zls) | 112 MB |
| [w_blue-sheering-sleeve-dress.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260403T030355_2a1z2diUph/garment/asset/w_blue-sheering-sleeve-dress.zls) | 301 MB |
| [w_belt_ops.zls](https://d3iunbgdtjpgwl.cloudfront.net/v1/20260730T100513_xE0yr7xak0/garment/asset/w_belt_ops.zls) | 139 MB |

<a id="s1"></a>
## 1. Container (*confirmed*)

A `.zls` file is an 8-byte signature followed by a ZIP archive:

| Offset | Type | Name | Description |
|---|---|---|---|
| 0 | `uint64` | `signature` | **Big-endian.** One of the values below. |
| 8 | — | archive | A standard ZIP archive, to the end of the file. |

| Signature | Status | Notes |
|---|---|---|
| `0xCD5C5E20B69F7CE7` | *confirmed* | Written by z-weave. Every sample uses it. |
| `0x5AF447EAB46E9852` | *traced* | Also valid. No sample uses it. |

A reader **MUST** reject a file whose signature is neither value. A reader **MUST** treat both values the same; nothing later in the file depends on which one was used.

z-weave writes the archive with the Store method (no compression), but a reader **MUST NOT** rely on this and **SHOULD** support any standard ZIP compression method.

<a id="s1-entries"></a>
### Archive entries

| Entry path | Section | Notes |
|---|---|---|
| `scene.zls` | [6](#s6) | Main scene: design data (JSON) as it was open when saved |
| `history.json` | [3](#s3) | Save history |
| `drapingBoard/drapingBoardHeader` | [4](#s4) | List of draping items |
| `drapingBoard/<a>_<b>/drapingItemHeader` | [5](#s5) | Per item: name, date, thumbnail |
| `drapingBoard/<a>_<b>/scene.zls` | [6](#s6) | Per item: design data (JSON) |
| `drapingBoard/<a>_<b>/simWorldData` | [7](#s7) | Per item: simulated geometry |
| `drapingBoard/<a>_<b>/initState` | — | *unknown* |
| `drapingBoard/<a>_<b>/grading.json` | — | *unknown* |
| `fabric_custom/<name>`<br>`fabric_preset/<name>` | [8](#s8) | Nested ZIP. Present only if a material references it. |
| `advance_avatar_custom/<a>_<b>` | [9](#s9) | Nested ZIP. Present only if a Zeta avatar is referenced. |
| `pose/<a>_<b>` | [9.2](#s9.2) | Nested ZIP: avatar pose. |
| `body_preset/<a>_<b>` | [9.3](#s9.3) | Nested ZIP: avatar body preset. |
| `avatar_textures/<a>_<b>` | — | *unknown*. Nested ZIP: custom avatar textures. |
| `accessories/…`<br>`accessories_custom/…`<br>`accessories_infile/…` | [8.1](#s8.1) | Nested ZIP. Buttons, zipper parts, logos, stitches. |
| `grading.json` | — | *unknown* |
| `colorway.json`, `colorway/…` | — | *unknown* |
| `preview.png` | — | *unknown*. Not in every file. |

`<a>_<b>` is a UUID in path form ([section 2](#s2)). One `drapingBoard/<a>_<b>/` folder exists per draping item.

![Container layout](images/container.svg)

*Figure 1. Container layout. Dashed boxes are entries that are themselves ZIP archives. Gray names are not described in this document.*

<a id="s2"></a>
## 2. UUID encoding (*confirmed*)

A `Uuid` is a pair of signed 64-bit integers `{int64 a; int64 b;}`. In binary data it is 16 bytes: `a` then `b`. In text it has two forms:

| Context | Form | Example |
|---|---|---|
| ZIP entry paths | `<a>_<b>` | `drapingBoard/123_-456/scene.zls` |
| JSON values | `<a>/<b>` | `"frontMaterial": "123/-456"` |

`a` and `b` are written in decimal and may be negative. A reader **SHOULD** accept both forms in either context.

The value `{0, 0}` means null / unset. It is used instead of a separate "has value" flag. A reader **MUST** treat a null UUID as an absent reference.

> [!NOTE]
> UUID components can exceed the safe integer range of a JavaScript `number`. Readers in such languages should keep them as strings or `BigInt` and compare them for equality only.

<a id="s3"></a>
## 3. `history.json` (*confirmed*)

UTF-8 JSON:

```
{
  "history": [
    { "time": <number>, "username": "<base64>", "versions": { "<component>": "<version>" } | null }
  ]
}
```

| Field | Type | Description |
|---|---|---|
| `time` | number | Unix time in seconds. `0` is a placeholder; a reader **SHOULD** skip such entries. |
| `username` | string | Base64-encoded user name. |
| `versions` | object or `null` | Component name → version string of the software that saved the file, e.g. `{"App": "4.7.4-4c6041172", ...}`. |

<a id="s4"></a>
## 4. `drapingBoard/drapingBoardHeader` (*confirmed*)

Board-level binary record. Fixed layout, no version field.

| Type | Name | Description |
|---|---|---|
| `Uuid` | `activeItemUuid` | The draping item that was active when saved. |
| `int32` | `itemCount` | Number of draping items. |
| `Uuid[itemCount]` | `itemUuids` | Each item's UUID, in board order. Each has a matching `drapingBoard/<a>_<b>/` folder. |

*Informative.* Example: a 52-byte entry is 16 + 4 + 2 × 16, i.e. two items.

<a id="s5"></a>
## 5. `drapingBoard/<a>_<b>/drapingItemHeader`

Per-item binary record. A primitive is written as its raw bytes; a variable-length array is prefixed by an `int64` element count.

| Type | Name | Status | Description |
|---|---|---|---|
| `int64` | `nameLength` | *confirmed* | |
| `char[nameLength]` | `name` | *confirmed* | Item name. Not null-terminated. |
| `int64` | `dateTime` | *confirmed* | Milliseconds since 0001-01-01. Unix ms = `dateTime − 62135596800000`. |
| `int32` | `sceneMode` | *confirmed* | **File version 1.95 and later only.** See warning below. |
| `int32` | `frameNo` | *confirmed* | Simulation frame number. |
| `float` | `avatarTick` | *traced* | |
| `float` | `avatarCurAniTime` | *traced* | |
| `bool` | `isAvatarAnimationStartPose` | *confirmed* | **File version 1.84 and later only.** |
| `float` | `poseAdjustParam` | *traced* | Only if `isAvatarAnimationStartPose`. Where the draping animation stands between the start and end pose, 0.0–1.0 ([section 6.3](#s6.3)). |
| `JointAxis[55][3]` | `avatarAnimationStartPose` | *traced* | Only if `isAvatarAnimationStartPose`. 1,980 bytes: the 54 joints of a pose plus the root joint ([section 9.2](#s9.2)). No sample has it. |
| `int32` × 4 | `imageWidth`, `imageHeight`, `imageBytesPerChannel`, `imageNumChannels` | *traced* | Thumbnail dimensions. |
| `bool` | `imageIsCompressed` | *confirmed* | `true`: `imageData` is a complete JPEG or PNG file. |
| `int32` | `imageDataSize` | *confirmed* | |
| `uint8[imageDataSize]` | `imageData` | *confirmed* | Thumbnail. Detect the format by magic: `FF D8` = JPEG, `89 50 4E 47` = PNG. |
| `int64` | `tempSewingIdxSetCount` | *traced* | |
| `int32[tempSewingIdxSetCount]` | `tempSewingIdxSet` | *traced* | |

<img src="images/thumbnail.png" alt="Draping item thumbnail: an avatar wearing a white long-sleeve T-shirt" width="256" height="256">

*Figure 2. `imageData` of a real draping item (512 × 512 PNG). Sample: [M_Long sleeve t-shirt.zls][sample], first draping item.*

> [!WARNING]
> **Older files.** The record has no version field, but its layout depends on the file version, the `version` of the same item's `scene.zls` ([section 6](#s6)). Items in one file can have different versions. In the samples:
>
> | File version | `sceneMode` | `isAvatarAnimationStartPose` and the fields that depend on it |
> |---|---|---|
> | 1.66 – 1.74 | absent | absent |
> | 1.84 – 1.85 | absent | present |
> | 1.95 – 1.99 | present | present |
>
> Versions between these ranges are untested.

A reader:

- **SHOULD** decide which fields are present from the file version, as in the table above;
- **SHOULD NOT** parse fields between `frameNo` and the thumbnail at fixed offsets;
- **SHOULD** find the thumbnail by scanning forward for `FF D8 FF` or `89 50 4E 47`. The 5 bytes before the match are `[bool imageIsCompressed][int32 imageDataSize]` in every known sample, with or without `sceneMode`.

<a id="s6"></a>
## 6. `scene.zls` and `drapingBoard/<a>_<b>/scene.zls` (*confirmed*)

UTF-8 JSON. Despite the name, this is **not** the outer `.zls` container; it is an entry inside it. It holds parametric design data only, and no 3D vertex data. Draped geometry lives in `simWorldData` ([section 7](#s7)).

A file holds one copy per draping item, plus a top-level one:

| Entry | Content |
|---|---|
| `scene.zls` | The **main scene**: the design as it was open in z-weave when the file was saved. |
| `drapingBoard/<a>_<b>/scene.zls` | The design of one draping item, stored when that item was last saved. Pairs with the same folder's `simWorldData`. |

The main scene usually equals the active item's copy byte for byte (34 of 38 samples), but not always: in 3 samples the item's copy has extra `materials`, and in 1 sample only `version` differs (`1.85.72` vs `1.85.43`). A reader:

- **MUST** read the main scene if the file has no draping board, and **SHOULD** ignore the draping board when the main scene's `version` is below 1.14 (*traced*): such boards use an incompatible layout;
- **SHOULD** use an item's own `scene.zls` together with that item's `simWorldData`, not the main scene: UUIDs, materials and the file version that decides the `drapingItemHeader` layout ([section 5](#s5)) all come from the item's copy.

```
{
  "version": "1.99.46",
  "product": { "type": "zweave" },
  "objects": {
    "clothPatterns":  { "<uuid>": { ... } },
    "materials":      { "<uuid>": { ... } },
    "mannequins":     { "<uuid>": { ... } },
    "surfaces":       { "<uuid>": { ... } },
    "boundaryCurves": { "<uuid>": { ... } },
    "bezierCurves":   { "<uuid>": { ... } },
    "vertices":       { "<uuid>": { ... } },
    ...
  }
}
```

`version` is a `"major.minor.patch"` string. This document uses it as the file version. `product.type` is `"zweave"` in every sample.

Every map is keyed by UUID in JSON form (`<a>/<b>`). Design objects (seams, buttons, zippers, …) are described in [section 6.5](#s6.5). Other keys are not described here. A reader **MUST** use the default given below when a field is absent.

Objects refer to each other by UUID. Figure 3 shows the references this document describes.

![References between scene.zls objects](images/scene-references.svg)

*Figure 3. References between `scene.zls` objects (solid boxes) and other entries (dashed boxes). Arrow labels are the fields that hold the UUID.*

> [!NOTE]
> This JSON can be several megabytes. Implementations should parse it once per draping item and share the result.

<a id="s6.1"></a>
### 6.1 `objects.clothPatterns.<uuid>`

One garment pattern piece. The key matches a cloth's `uuid` in `simWorldData` ([section 7.2](#s7.2)).

| Field | Type | Default | Description |
|---|---|---|---|
| `joinInSimulation` | bool | `true` | If `false`, the pattern is not part of the garment. A reader **SHOULD** skip it (z-weave's exporter does). |
| `enableCreaseAngle` | bool | `false` | See [section 12.2](#s12.2). |
| `frontMaterial` | UUID string | — | Key into `objects.materials`. |
| `surface` | UUID string | — | Key into `objects.surfaces` ([section 6.4](#s6.4)). |
| `patternUV_angle` | float | `0.0` | Fabric Placer rotation, degrees. |
| `patternUV_scaleX` | float | `1.0` | Fabric Placer X scale. |
| `patternUV_scaleY` | float | `1.0` | Fabric Placer Y scale. |
| `patternUV_pos` | `[float, float]` | `[0, 0]` | Fabric Placer translation. |

`patternUV_localPos` also appears in real files but is not used by the UV formula ([section 11](#s11)).

<a id="s6.2"></a>
### 6.2 `objects.materials.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `basecolor` | `[r, g, b, a]` | `[1, 1, 1, 1]` | Flat base color. Only `r, g, b` are used; opacity comes from `alpha`. |
| `alpha` | float | `1.0` | Designer opacity slider. **Independent of `basecolor[3]`.** A value below `1.0` makes the material translucent ([section 13.1](#s13.1)). |
| `width` | float | `10.0` | Physical texture tile width, cm. |
| `height` | float | `10.0` | Physical texture tile height, cm. |
| `textures.assetUuid` | UUID string | — | The fabric bundle holding this material's textures ([section 8](#s8)). |
| `textures.basecolor` | string | — | Path of the base color image inside the fabric bundle. |
| `textures.normal` | string | — | Path of the normal map inside the fabric bundle. |
| `textures.alpha` | string | — | Path of a **separate** opacity map inside the fabric bundle ([section 13.1](#s13.1)). |

*Informative.* `width`/`height` are a copy, made at save time, of the fabric's `.u3m` `material.front.basecolor.texture.image.{width,height}`. The live z-weave app re-reads the `.u3m`, but for a saved file the two values were found to be identical.

<a id="s6.3"></a>
### 6.3 `objects.mannequins.<uuid>`

One avatar. The key matches the avatar body's `uuid` in `simWorldData` ([section 7.4](#s7.4)).

| Field | Type | Default | Description |
|---|---|---|---|
| `joinInSimulation` | bool | `true` | If `false`, a reader **SHOULD** skip this avatar. |
| `assetUuid` | UUID string | — | The avatar asset bundle ([section 9](#s9)). |
| `meterialColor` | `[r, g, b, a]` | `[1, 1, 1, 1]` | Flat base color (Zeta avatars only). Misspelled; see warning below. |
| `roughness` | float | `0.5` | PBR roughness. |
| `metallic` | bool | `false` | PBR metallic (0.0 / 1.0). |
| `subType` | int | — | `0` = legacy Mannequin, `1` = Zeta. In practice only Zeta avatars have an asset bundle. |

> [!WARNING]
> **Misspelled key.** The key is `meterialColor`, not `materialColor`. The typo is part of the format: readers **MUST** look up `meterialColor`, and writers **MUST** write it with this spelling.

**Zeta avatar pose and body shape.** Zeta avatars (`subType == 1`) also have:

| Field | Type | Description |
|---|---|---|
| `initialPoseUuid` | UUID string | Start pose: the pose the avatar has before draping, a pose bundle ([section 9.2](#s9.2)). |
| `endPoseUuid` | UUID string | End pose: the pose the avatar moves to while the garment drapes. Null in 18 of 120 Zeta mannequins in the samples. |
| `bodyPresetUuid` | UUID string | The body preset bundle the shape started from ([section 9.3](#s9.3)). Missing or null in 35 of 120. |
| `bodyParams` | float[30] | A count (`29`), then the [body parameters](#s9.3-params) in order. |
| `measurementRealValues` | float[26] | A count (`25`), then the [measurements](#s9.3-measures) of the current body, cm. |
| `measurementExpectedValues` | float[26] | A count (`25`), then the measurements the user asked for, cm. |
| `measurementLockValues` | float[26] | A count (`25`), then `1.0` where the matching measurement is locked, else `0.0`. |

When a pose UUID is null, z-weave uses the built-in pose of that body type whose name contains `pose_A` (start) or `pose_I` (end). Such poses ship with z-weave and with the avatar bundle (`default_pose/`, [section 9](#s9)).

**Draping animation.** While the garment drapes, each bone's rotation moves from the start pose to the end pose by quaternion spherical interpolation (slerp), with a factor that grows from 0 to 1 and then stays at 1. The draped avatar in `simWorldData` is the result, so a reader that only draws the file does not need to repeat this. A draping item may replace the start pose with its own ([section 5](#s5), `avatarAnimationStartPose`).

Files older than version 1.34 name poses by `initialPoseName` and `endPoseName` (the pose's `displayName`) instead of UUIDs.

<a id="s6.4"></a>
### 6.4 2D pattern geometry (*traced*)

The flat 2D pattern pieces shown in z-weave's pattern editor are stored in four maps, separate from the draped 3D mesh in `simWorldData`. Checked visually against samples.

The reference chain is:

```
clothPatterns.<uuid>.surface ──▶ surfaces.<uuid>.boundaryCurves[] ──▶ boundaryCurves.<uuid>.curves[]
    ──▶ bezierCurves.<uuid>.controlVertices[4] ──▶ vertices.<uuid>.position
```

Because a cloth pattern's UUID is also its cloth UUID in `simWorldData`, a 2D piece and its draped 3D mesh are linked through `clothPatterns`.

![Four flat pattern pieces: front, back and two sleeves](images/pattern-2d.svg)

*Figure 4. The four pattern pieces of a T-shirt, drawn from `surfaces`, `boundaryCurves`, `bezierCurves` and `vertices` with each surface's transform applied. Board Y points up. Labels are `surfaces.<uuid>.name`. Colors match Figure 7. Sample: [M_Long sleeve t-shirt.zls][sample], first draping item.*

<a id="s6.4-surfaces"></a>
#### `objects.surfaces.<uuid>`

| Field | Type | Description |
|---|---|---|
| `name` | string | Piece name. |
| `boundaryCurves` | UUID string[] | Keys into `objects.boundaryCurves`. |
| `transform.translateX`, `translateY` | float | Translation, cm. |
| `transform.rotation` | float | Degrees, around `rotationCenter`. |
| `transform.rotationCenter` | `[float, float]` | Pivot, in local coordinates. |
| `transform.scaleX`, `scaleY`, `scaleFactor` | float | Effective scale is `scaleX × scaleFactor`, `scaleY × scaleFactor`. |

A local point `p` maps to pattern-board coordinates as:

```
c, s  = cos(rotation°), sin(rotation°)
lx    = (p.x - rotationCenter.x) * scaleX * scaleFactor
ly    = (p.y - rotationCenter.y) * scaleY * scaleFactor
out.x = lx*c - ly*s + rotationCenter.x + translateX
out.y = lx*s + ly*c + rotationCenter.y + translateY
```

<a id="s6.4-boundary"></a>
#### `objects.boundaryCurves.<uuid>`

| Field | Type | Description |
|---|---|---|
| `curves` | UUID string[] | Ordered chain of keys into `objects.bezierCurves`, forming one closed outline. |
| `boundaryType` | int (bitmask) | `1` = outer outline, `2` = inner line, `4` = hole, `8` = sew line, `16` = grain line, `32` = seam allowance. One curve may carry several roles. |

Samples store each chain head to tail, but a reader **SHOULD** orient each curve so its start point is the endpoint (`P0` or `P3`) nearest the previous curve's end point.

<a id="s6.4-bezier"></a>
#### `objects.bezierCurves.<uuid>`

| Field | Type | Description |
|---|---|---|
| `controlVertices` | UUID string[4] | Cubic Bézier control points `P0, P1, P2, P3`, as keys into `objects.vertices`. |
| `isLine` | bool | `true`: a straight segment from `P0` to `P3`; `P1`/`P2` carry no meaning. |

<a id="s6.4-vertices"></a>
#### `objects.vertices.<uuid>`

| Field | Type | Description |
|---|---|---|
| `position` | `[float, float]` | Local 2D position, cm. |

<a id="s6.5"></a>
### 6.5 Design objects (*confirmed*)

Besides the pattern pieces, `objects` holds the things a designer adds to them: seams, zippers, stitches, buttons and so on. Each is a map keyed by UUID, like the maps above. A map with no entries is written as `null`.

| Map | What it is | Attached to | Items (of 82) |
|---|---|---|---|
| [`seams`](#s6.5-seams) | Two pattern edges sewn together | Curve ranges | 79 of 82 items |
| [`zippers`](#s6.5-zippers) | A zipper sewn between two pattern edges | Curve ranges | 17 |
| [`stitches`](#s6.5-stitches) | Decorative topstitching drawn along curves | Curves | 49 |
| [`innerLineRenderers`](#s6.5-inner-lines) | Inner lines drawn on the 3D garment | Curves | 2 |
| [`buttons`](#s6.5-buttons) | A button (3D model) | One point | 41 |
| [`buttonholes`](#s6.5-buttonholes) | A buttonhole (textured quad) | One point | 24 |
| [`buttonConnections`](#s6.5-button-connections) | Which button goes through which buttonhole | A button and a buttonhole | 22 |
| [`logos`](#s6.5-logos) | A logo or print (textured patch) | One point | 23 |
| [`pins`](#s6.5-pins) | Holds one pattern point in place during simulation | One point | 15 |
| [`tacks`](#s6.5-tacks) | Pulls two points together during simulation | Two points | 30 |
| [`notches`](#s6.5-notches) | A notch mark on a pattern edge | One point | 10 |
| [`groups`](#s6.5-groups) | Named group of pattern pieces | Surfaces | 0 (*traced*) |
| [`guidelines`](#s6.5-guidelines) | Guide line on the 2D pattern board | Board | 0 (*traced*) |

#### Common rules

**Points.** An object attached to one point names a key in `objects.vertices` ([section 6.4](#s6.4-vertices)). The point is in the local coordinates of a surface, in cm, like curve control points; apply that surface's transform to place it on the board. The surface that owns the object lists it:

| Object | Listed in `surfaces.<uuid>.…` |
|---|---|
| Seam | `seams` (the seam UUID) |
| Button | `buttons` (the button UUID) |
| Buttonhole | `buttonholes` (the buttonhole UUID) |
| Pin | `anchorPoints` (the pin's vertex UUID) |
| Tack end on a pattern | `pinPoints` (the tack's vertex UUID) |
| Notch | `notchPoints` (the notch's vertex UUID) |

Logos, buttonholes, stitches and inner lines also name their cloth pattern (`patternUuid`) or surface (`surfaceUuid`) directly.

**Curve ranges.** Seams and zippers name parts of `objects.bezierCurves` entries:

```
SeamPart: { "curve": "<bezierCurve uuid>", "surface": "<surface uuid>", "t0": float, "t1": float }
```

`t0` and `t1` are **arc-length fractions** along the curve, from its `P0` (0.0) to its `P3` (1.0); they are **not** Bézier parameters. To find the point at fraction `t`, measure the curve's length and walk `t` of it from `P0`. `t0 > t1` means the part runs backwards, from `P3` towards `P0`. A reader **SHOULD** take the surface from the curve's owner and not from `surface`, which was found to name a missing surface in 192 of 23,887 parts.

**Colors** are `[r, g, b, a]` in 0.0–1.0.

**Transforms.** `transformNew` (buttons, buttonholes) and `transform` (zippers) are 11 numbers: a count, always `10`, then translation `x, y, z`, rotation quaternion `x, y, z, w`, and scale `x, y, z`. In the samples it is the identity for every buttonhole and zipper, and for 105 of 117 buttons.

**Accessory assets.** Stitches, buttons, buttonholes, logos and zipper parts use a 3D model or texture from an accessory bundle ([section 8.1](#s8.1)). A UUID field such as `stitchUuid` names the `uuid` in the bundle's `asset.json`. The bundle is embedded only for some assets; built-in ones that ship with z-weave are often missing, and a reader **MUST** cope with that.

<a id="s6.5-seams"></a>
#### `objects.seams.<uuid>`

A seam sews one path of curve parts (side 0) to another (side 1).

| Field | Type | Default | Description |
|---|---|---|---|
| `seam` | `SeamPart[2][][]` | — | Side 0 and side 1. Each side is a list of groups; each group is a list of parts. |
| `angle` | float | `180.0` | Target angle between the two sewn pieces, degrees (0–360). `180` means the pieces lie flat. |
| `bendStiffness` | float | auto | How strongly the angle is held (0–3000). A negative value, or a missing field, means z-weave picks it automatically. |
| `distance` | float | `0.0` | Gap kept between the two sides after sewing, cm (0–20). |
| `activationOrder` | int | `0` | When the seam starts pulling during simulation: at `activationOrder × objects.activationInterval` (`0.1` in most samples). |
| `activeFrame` | int | `0` | Legacy. Before file version 1.4 it held the activation order; z-weave then reads it as `activationOrder`. Readers **SHOULD** ignore it in newer files. |
| `isTempSewing` | bool | `false` | A temporary seam. |
| `hasNormalMap` | bool | `true` | Draw a seam groove with a normal map in 3D. |
| `normalMapIntensity` | float | `1.0` | Groove depth, −1.0 to 1.0. |
| `normalMapWidth` | float | `0.5` | Groove width, 0.0–2.0. |

**How the two sides match.** For each side, join all its parts in order (group by group, part by part) into one path, and measure its total length. Points at the same fraction of the total length on the two sides are sewn together. Groups do not change the matching; a reader **MAY** flatten them. Parts shorter than 0.01 cm are skipped.

<a id="s6.5-zippers"></a>
#### `objects.zippers.<uuid>`

A zipper is a seam with a zipper tape on each side and a slider ("handle").

| Field | Type | Default | Description |
|---|---|---|---|
| `seam` | `SeamPart[2][][]` | — | The two pattern edges, as in a seam. |
| `width` | float | `0.5` | Tape width, cm. |
| `zipperHandleAssetUuid` | UUID string | — | The slider model (accessory type `ZipperHandle`). |
| `handlePosition` | float | `1.0` | Slider position along the zipper, 1–100. |
| `handleRotationX`, `…Y`, `…Z` | float | `0.0` | Slider rotation, radians. |
| `handleCollision` | bool | `false` | The slider collides with cloth. |
| `transform` | float[11] | identity | Slider transform. See [common rules](#s6.5). |
| `hasStopper` | bool | `false` | Has a stopper at the end. |
| `stopperUuid` | UUID string | null | The stopper model (accessory type `ZipperStopper`). |
| `reverseDirection` | bool | `false` | The zipper runs the other way. |
| `switchHandleSide` | bool | `false` | The slider is on the other side. |
| `tapeFabricPath` | string | — | Absolute path of the tape fabric **on the computer that saved the file**, e.g. `C:/Program Files/z-weave/media/accessories/zipperFabrics/ZIP_020`. A reader **MUST NOT** open it; use the tape's material instead (below). |
| `baseColorHandle` | `[r, g, b, a]` | white | Slider color. |
| `baseColorTape` | `[r, g, b, a]` | white | Tape color. |
| `showIn3DView` | bool | `true` | |

**Tapes.** Each tape is a cloth pattern of its own, with its own surface and material. The tape's surface has these fields:

| `surfaces.<uuid>.…` | Description |
|---|---|
| `myZipper` | The zipper this tape belongs to. Null for ordinary surfaces. |
| `isZipperFirstSide` | `true` for the tape on side 0. |
| `zipperCurveUuidNear`, `zipperCurveUuidFar` | The tape's two long edges. |

The tape's material is read like any other. Its texture paths may point to `accessories/zipperFabrics/<name>/…`, an accessory bundle ([section 8.1](#s8.1)), or to an ordinary fabric bundle.

<a id="s6.5-stitches"></a>
#### `objects.stitches.<uuid>`

Topstitching: a repeated stitch texture drawn along curves of one surface.

| Field | Type | Default | Description |
|---|---|---|---|
| `bezierCurves` | UUID string[] | — | The curves to stitch along, in order. Boundary or inner curves. |
| `surfaceUuid` | UUID string | — | The surface the curves belong to. |
| `patternUuid` | UUID string | null | The cloth pattern. Null in some files. |
| `stitchUuid` | UUID string | — | The stitch asset (accessory type `Stitch`). |
| `stitchThickness` | float | `0.05` | Stitch width across the curve, cm. |
| `stitchUVScale` | float | `0.25` | Length of one stitch along the curve, cm. A curve 2 cm long with `0.2` gets 10 stitches. |
| `offsetFromMesh` | float | `0.05` | Distance from the cloth surface, cm. |
| `baseColor` | `[r, g, b, a]` | white | Thread color. |
| `showIn3DView` | bool | `true` | |

<a id="s6.5-inner-lines"></a>
#### `objects.innerLineRenderers.<uuid>`

Inner lines of a pattern that are drawn on the 3D garment.

| Field | Type | Description |
|---|---|---|
| `bezierCurves` | UUID string[] | The curves to draw. |
| `surfaceUuid` | UUID string | The surface the curves belong to. |
| `patternUuid` | UUID string | The cloth pattern. |
| `showIn3DView` | bool | Only in older files. Readers **SHOULD** ignore it. |

<a id="s6.5-buttons"></a>
#### `objects.buttons.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `vertexUuid` | UUID string | — | Where the button sits. |
| `buttonType` | string | — | The model, as `<bundle name>/<OBJ file>`, e.g. `BTN_003/BTN_003.obj`. Look for the bundle `accessories/buttons/<bundle name>`, or under `accessories_custom/` if `isCustom`. |
| `isCustom` | bool | `false` | The model is the user's own. |
| `type` | int | `0` | `0` = button. (`1` = hole exists but is not used for buttons.) |
| `isFront` | bool | `true` | On the front side of the pattern. |
| `distanceFromMesh` | float | `0.2` | Distance from the cloth, cm (−10 to 10). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Rotation, radians. |
| `offsetX`, `offsetY` | float | `0.0` | `0.0` in every sample. |
| `transformNew` | float[11] | identity | Local transform. See [common rules](#s6.5). |
| `isMetal` | bool | `false` | Render as metal. |
| `showIn3DView` | bool | `true` | |
| `rigid` | bool | `false` | Simulate the button as a physical body ("physics button"). |
| `collision` | bool | `false` | The button collides with cloth. |
| `weight` | float | `0.1` | Physics: mass. |
| `anchorRatio` | float | `0.5` | Physics: 0.0–1.0. |
| `stiffness`, `damping` | float | `10000.0`, `1.0` | Physics: how the button is held to the cloth. |
| `angularStiffness`, `angularDamping` | float | `100.0`, `10.0` | Physics: how its rotation is held. |

<a id="s6.5-buttonholes"></a>
#### `objects.buttonholes.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `vertexUuid` | UUID string | — | Where the buttonhole sits. |
| `patternUuid` | UUID string | — | The cloth pattern. |
| `buttonholeAssetUuid` | UUID string | — | The buttonhole texture (accessory type `ButtonHole`). |
| `width` | float | `1.6` | Width, cm. |
| `height` | float | `width × textureRatio` | Height, cm. |
| `textureRatio` | float | `0.25` | `height / width`. |
| `angle` | float | `0.0` | Rotation, degrees. |
| `buttonholePosition` | float | `5.0` | Where along the hole the button sits, 0–10. |
| `baseColor` | `[r, g, b, a]` | white | |
| `isFront` | bool | `true` | On the front side of the pattern. |
| `isCustom`, `isMetal` | bool | `false` | |
| `offsetX`, `offsetY` | float | `0.0` | `0.0` in every sample. |
| `transformNew` | float[11] | identity | Local transform. See [common rules](#s6.5). |
| `showIn3DView` | bool | `true` | |

<a id="s6.5-button-connections"></a>
#### `objects.buttonConnections.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `buttonUuid` | UUID string | — | Key into `objects.buttons`. |
| `holeUuid` | UUID string | — | Key into `objects.buttonholes`. |
| `activationType` | int | `0` | `0` = activation order is chosen automatically, `1` = `activationOrder` is used. Only in newer files. |
| `activationOrder` | int | `0` | As for seams. Only in newer files. |

<a id="s6.5-logos"></a>
#### `objects.logos.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `vertexUuid` | UUID string | — | Where the logo sits. |
| `patternUuid` | UUID string | — | The cloth pattern. |
| `logoAssetUuid` | UUID string | — | The logo artwork (accessory type `Logo`). |
| `width`, `height` | float | `0.0` | Size, cm. |
| `textureRatio` | float | `0.0` | `height / width` of the artwork. |
| `keepRatio` | bool | `true` | Keep `textureRatio` when resizing. |
| `angle` | float | `0.0` | Rotation, degrees. |
| `offsetFromMesh` | float | `0.02` | Distance from the cloth, cm. Missing in older files. |
| `shareOnSeam` | bool | `false` | The logo continues across a seam onto the next pattern ("across pattern"). |
| `parentUuid` | UUID string | null | With `shareOnSeam`, one logo is split into one entry per pattern it crosses. The first entry has a null `parentUuid`; the others name it. It names a missing logo in the 2 samples where it is set. |
| `isMetal` | bool | `false` | |
| `showIn3DView` | bool | `true` | |

<a id="s6.5-pins"></a>
#### `objects.pins.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `uuidVertex` | UUID string | — | The pinned point. |
| `enable` | bool | `true` | |
| `showIn3DView` | bool | `true` | |
| `currentPosition` | `[x, y, z]` | `[0, 0, 0]` | Target 3D position of the pinned point in simulation. z-weave never sets it, so it is always zero. |

<a id="s6.5-tacks"></a>
#### `objects.tacks.<uuid>`

A tack is a spring between two ends. Each end is either a pattern point or a point on the avatar.

| Field | Type | Default | Description |
|---|---|---|---|
| `uuidVertices0`, `uuidVertices1` | UUID string | — | The two ends' vertices. |
| `mnnqTriIndices` | `int[2]` | `[-1, -1]` | Per end: `-1` if the end is on a pattern; otherwise the index of the avatar triangle the end is on. |
| `meshPartIndex` | int | `0` | Which avatar mesh part the triangle index counts in. |
| `mnnqUVPos` | `[u, v]` | unset | Barycentric position in that triangle: weights `u`, `v` and `1 − u − v` for its three corners. `3.4028235e38` (float max) means unset. |
| `length` | float | `0.0` | Target distance between the ends, cm (0–100). |
| `strength` | float | `0.5` | 0.0 (no effect) to 1.0 (full strength). |
| `enable` | bool | `true` | |
| `fixed` | bool | `false` | "Hold position". |
| `useNormalKinematic`, `useNormalDynamic` | bool | `false` | "Align perpendicular": keep the tack perpendicular to the surface. z-weave sets both together, and turning it on also sets `fixed`. |
| `showIn3DView` | bool | `true` | |
| `initialDirectionSet`, `initialDirection`, `initialDynamicTargetNormal`, `initialBasis` (3×3), `initialDynamicRotationOffset` (quaternion), `springIndex` | | | Simulation state. Readers **MAY** ignore them. |

A pattern end's vertex is listed in its surface's `pinPoints`. An avatar end's vertex exists in `objects.vertices` but belongs to no surface; use the triangle instead.

<a id="s6.5-notches"></a>
#### `objects.notches.<uuid>`

| Field | Type | Default | Description |
|---|---|---|---|
| `uuidVertex` | UUID string | — | The notch point, on a pattern edge. |
| `position` | `[x, y]` | — | A copy of the vertex position. It is out of date in 40 of 153 samples; a reader **SHOULD** use the vertex. |
| `angle` | float | `0.0` | Direction, degrees. |
| `width` | float | `0.0` | cm. |
| `height` | float | `0.4` | Depth, cm. |
| `layer` | int | `4` | ASTM/AAMA DXF layer code: `4` = notch, `13` = drill hole. `4` in every sample. |

<a id="s6.5-groups"></a>
#### `objects.groups.<uuid>` (*traced*)

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | string | `""` | |
| `simulationStage` | int | `0` | Stored but not used by z-weave. |
| `surfaces` | UUID string[] | — | The surfaces in the group. |

<a id="s6.5-guidelines"></a>
#### `objects.guidelines.<uuid>` (*traced*)

| Field | Type | Description |
|---|---|---|
| `type` | int | `0` = horizontal, `1` = vertical, `2` = through two points. |
| `position` | `[x, y]` | A point on the line, board coordinates. |
| `position2` | `[x, y]` | The second point, for type `2`. |

#### Older files (*traced*)

- Before file version 1.21, a seam or zipper stores its parts as flat keys instead of `seam`: `partNum[i]` parts on side `i`, each with `curve[i][k]`, `surface[i][k]`, `t[i][k][0]` and `t[i][k][1]`. Treat them as one group per side.
- Before file version 1.8, the `pins` map holds what are now tacks, and there is no `tacks` map.
- A button without `rotation` has `angle` in degrees instead; its rotation is `[0, −angle in radians, 0]`.
- A button, buttonhole or logo without `vertexUuid` (or with a null one) stores its position as a 2D point in `insertPoint` (logos: `vertices`, then `insertPoint`).
- A button or buttonhole without `transformNew` has an older `transform` layout, not described here.

<a id="s7"></a>
## 7. `drapingBoard/<a>_<b>/simWorldData`

The cloth simulator's state, serialized in a compact binary format. This is the **only** place a `.zls` file stores computed geometry: draped cloth and the posed avatar body.

This section covers the data up to and including the draped vertex positions. Everything after that (velocities, frictions, masses, springs, sewing, collision contacts, frame/time) is not described.

![simWorldData layout](images/simworlddata-layout.svg)

*Figure 5. Order of the parts of `simWorldData` (`simVersion >= 1.67`). Widths are not to scale.*

<a id="s7-header"></a>
#### Header

| Type | Name | Description |
|---|---|---|
| `int32` | blobLength | Length prefix for the whole blob. |
| `Version` | `simVersion` | Controls the layout below. `major` is `1` in every known file. |
| `Version` | `simVersion2` | Same value as `simVersion`. Unused. |
| `Version` | `simVersion3` | Same value as `simVersion`. Unused. |
| `uint64` | `formatSignature` | **MUST** be `0xC0F329C8426A4B6F`. |

Conditions below compare `simVersion` as `major.minor`; `build` is ignored. Files with `simVersion < 1.30` use an older layout that is not described; a reader **MAY** reject them.

> [!NOTE]
> **Status.** The layout is *confirmed* for the `simVersion` values found in the samples (1.75, 1.85, 1.89 and 1.94). Branches for other values are *traced*.

<a id="s7.1"></a>
### 7.1 Fixed descriptors

Three descriptor records follow the header. A reader needs their sizes only, to skip them.

```
PhysicsDesc:
    vec3      gravity
    vec3      wind
    bool      useWind
    bool      useAirResistance
    float     timestep
    int32     subSteps
    uint8     adaptiveTimeType
    float     adaptiveMaxDistance
    float     adaptiveMinDeltaTime          // if simVersion >= 1.92

WorldDesc:
    uint8     stretchSpringMethod           // if simVersion >= 1.62; otherwise: bool useLinearStretch
    bool      useDataDrivenStretch          // if simVersion <= 1.41
    uint8     bendSpringMethod              // if simVersion >= 1.62; otherwise: bool useAngularBending
    bool      useGroundPlane
    uint8     staticCouplingMethod
    uint8     dynamicCouplingMethod         // if simVersion >= 1.35
    bool      useParallelCollisionResolver
    bool      useClampDynVertexSpeed
    uint8     solverType
    uint8     linearSolverType              // if simVersion >= 1.31
    uint8     linearSolverPreconditioner    // if simVersion >= 1.31
    vec3      groundPlaneNormal
    vec3      groundPlanePoint
    float     groundMargin
    float     groundCollisionRelaxation
    float     groundFriction
    float     maxClampDynVertexSpeed
    uint8     pinchStabilizationMethod      // if simVersion >= 1.61

CollisionDesc:
    uint8     collisionMethod
    uint8     collisionType                 // if simVersion < 1.55; uint16 if simVersion >= 1.55
    int32     numIterationsFullDCD
    int32     numIterationsPartialDCD
    int32     numIterationsFullCCD
    int32     numIterationsPartialCCD
```

<a id="s7.2"></a>
### 7.2 Cloth array

Despite the name, an entry may be a garment piece, the avatar body, or other objects ([section 7.4](#s7.4)).

```
int32 clothCount
Cloth cloths[clothCount]

Cloth:
    uint8     simType                       // bitmask, see 7.4
    bool      enable
    float     activationTime                // if simVersion >= 1.59
    int32     legacyMeshInfo[6]             // if simVersion <= 1.56
    float     windLift
    float     windDrag
    float     airPressure
    bool      collision                     // if simVersion >= 1.45
    bool      selfCollision

    // input mesh
    int32     vertexCount
    vec3      vertices[vertexCount]         // rest-pose local positions, NOT the draped positions
    int32     indexCount
    int32     indices[indexCount]           // triangle list; values in 0 .. vertexCount-1
    int32     uvCount
    vec2      uvs[uvCount]                  // parallel to vertices; NOT texture coordinates, see 7.5
    int32     tetraIndexCount               // if simVersion >= 1.93
    int32     tetraIndices[tetraIndexCount] // if simVersion >= 1.93; empty for ordinary cloth

    <legacy rest mesh block + bool>         // if simVersion <= 1.57; layout unknown

    Uuid      uuid                          // matches a key in scene.zls (section 6)
    int32     layer                         // if simVersion >= 1.40
    bool      frozen                        // if simVersion >= 1.46
    bool      useConvexHull                 // if simVersion >= 1.48
    float     legacyFabricMatrix[4]         // if simVersion == 1.81
```

Triangles use `indices` three at a time. The draped position of each vertex comes from [section 7.3](#s7.3).

<a id="s7.3"></a>
### 7.3 Draped positions

The global simulation mesh follows the cloth array. It holds the final, simulated position of every vertex of every cloth, in one shared array.

#### `simVersion >= 1.67` (quantized)

```
int32 meshInfoCount                        // == clothCount, same order as the cloth array
MeshInfo meshInfos[meshInfoCount]

MeshInfo:
    int32 firstVertexIndex
    int32 countVertices
    int32 legacy[4]                        // if simVersion <= 1.56

then, for each meshInfo in the same order:
    Quantizer3 quantizer                   // see 7.6
    int32      packedCount
    uint32     packed[packedCount]

// velocities, frictions, masses, ... follow; not described
```

For each mesh `m` and each `i` in `0 .. min(countVertices, packedCount) - 1`:

```
globalPositions[m.firstVertexIndex + i] = m.quantizer.Dequantize(m.packed[i])
```

#### `simVersion < 1.67` (plain)

```
int32     totalVertexCount                 // MUST equal the sum of every cloth's vertexCount
vec3      globalPositions[totalVertexCount]
```

There is no `MeshInfo` array. Cloth `c`'s `firstVertexIndex` is the sum of `vertexCount` over all earlier cloths.

#### Result

In both cases, the draped position of local vertex `i` of cloth `c` is `globalPositions[firstVertexIndex(c) + i]`.

![Cloth vertex ranges inside globalPositions](images/global-positions.svg)

*Figure 6. Each cloth owns a contiguous range of `globalPositions`, in cloth-array order. Widths are to scale. Sample: [M_Long sleeve t-shirt.zls][sample], first draping item.*

<img src="images/draped-3d.png" alt="Front view of the draped T-shirt on the avatar, each pattern piece in its own color" height="520">

*Figure 7. `globalPositions` drawn with each cloth's `indices`, front orthographic view (X right, Y up). Garment pieces use the colors of Figures 4 and 6; the avatar body is gray. The back piece (pink) is mostly hidden. Sample: [M_Long sleeve t-shirt.zls][sample], first draping item.*

<a id="s7.4"></a>
### 7.4 Object classification (*confirmed*)

`simType` is a bitmask:

| Bit | Name |
|---|---|
| `1 << 0` | `DYNAMIC` |
| `1 << 1` | `KINEMATIC` |
| `1 << 2` | `STATIC` |
| `1 << 3` | `RIGID` |

- **`DYNAMIC` set**: a garment piece. Look up its `uuid` in `objects.clothPatterns`.
- **Otherwise**: the posed avatar body (`KINEMATIC`), zipper hardware (`STATIC`), or a Zeta accessory such as shoes (`KINEMATIC`, under the accessory's own UUID).

`simType` alone cannot tell the non-garment cases apart. A reader **MUST** identify the avatar body by matching the cloth's `uuid` against the keys of `objects.mannequins` (with `joinInSimulation` true). Entries that match neither map are other objects and **MAY** be ignored.

<a id="s7.5"></a>
### 7.5 `uvs` are not texture coordinates (*confirmed*)

For a garment piece, `uvs` is a copy of each vertex's 2D rest-pose position in the flat pattern, in cm. To get a texture coordinate, apply the Fabric Placer transform ([section 11](#s11)).

<img src="images/uv-mesh.svg" alt="Triangle mesh of the flat front pattern piece" height="340">

*Figure 8. `uvs` and `indices` of cloth[0] (Pattern1, 1,634 vertices, 3,110 triangles) drawn as a flat mesh: the shape of the 2D pattern piece, not a texture layout. Drawn with +v pointing **down**; with +v up the piece appears upside down compared with Figure 4. How the `uvs` axes relate to the board axes of [section 6.4](#s6.4) is unknown. Sample: [M_Long sleeve t-shirt.zls][sample], first draping item.*

For the avatar body, `uvCount` is usually `0`. Avatar texture coordinates come from `mesh.zmesh` ([section 10](#s10)).

<a id="s7.6"></a>
### 7.6 Quantizer (*confirmed*)

```
Quantizer3:
    uint8  bits                            // 8, 10 or 11
    int64  axisCount                       // always 3
    Axis   axes[axisCount]                 // x, y, z

Axis:
    uint8  bits                            // same as the outer bits in practice
    float  min
    float  size                            // writer-only
    float  multQuant                       // writer-only
    float  multDequant
```

Unpack one `uint32` into three integers (note that z is in the low bits):

| `bits` | `qx` | `qy` | `qz` |
|---|---|---|---|
| 8 | `(p >> 16) & 0xFF` | `(p >> 8) & 0xFF` | `p & 0xFF` |
| 10 | `(p >> 20) & 0x3FF` | `(p >> 10) & 0x3FF` | `p & 0x3FF` |
| 11 | `(p >> 21) & 0x7FF` | `(p >> 10) & 0x7FF` | `p & 0x3FF` |

![Bit layout of a packed position](images/quantizer-bits.svg)

*Figure 9. Bit layout of one packed `uint32`, bit 31 on the left.*

Then for each axis `k` in x, y, z:

```
value[k] = axes[k].multDequant * q[k] + axes[k].min
```

*Informative.* With 11 bits, z gets only 10 bits (11 + 11 + 10 = 32). This is not a typo.

<a id="s8"></a>
## 8. Fabric asset bundles (*confirmed*)

Fabric textures are stored in top-level entries. Each entry is **itself a ZIP archive**.

| Prefix | Status | Content |
|---|---|---|
| `fabric_custom/<name>` | *confirmed* | The user's own fabrics, and fabrics stored inside the design ("infile"). z-weave writes infile fabrics under this prefix too, so inside the bundle the root folder may be `fabric_infile/<name>/` instead of `fabric_custom/<name>/`. |
| `fabric_preset/<name>` | *confirmed* | A built-in preset fabric, such as `Default`. 8 of 38 samples. |
| `fabric_infile/<name>`, `fabric/<name>` | *traced* | Valid, but z-weave does not write them and no sample has them. |

#### Finding a material's bundle

Neither of the two keys below finds every bundle, so a reader **SHOULD** try both, in this order:

1. **By UUID.** Open each bundle once and read its `asset.json`; pick the bundle whose `uuid` equals the material's `textures.assetUuid`. This is the only way to find a `fabric_preset/` bundle: its materials have an empty `textures.basecolor`.
2. **By name.** Take the **second path segment** of the material's `textures.basecolor` (or `textures.normal`) path as the fabric name, e.g. `"fabric_infile/WV-00101/textures/WV-00101.png"` → `WV-00101`. Try `fabric_custom/<name>`, `fabric_preset/<name>`, `fabric_infile/<name>`, then `fabric/<name>`. The first path segment does **not** tell which prefix was used. This finds bundles that have no `asset.json`, or whose `asset.json` UUID differs from the material's.

The bundle may also be missing entirely: the material then names a fabric that z-weave did not save (in the samples, built-in library fabrics with `isCustom: false` and fabrics whose bundle was dropped). A reader **MUST** fall back to the flat `basecolor` color.

Materials whose texture paths start with `accessories/zipperFabrics/` are zipper tapes, not garment fabrics. Their bundles are accessory bundles ([section 8.1](#s8.1)).

*Informative.* Of 1,020 textured garment materials in the samples, 961 are found by both keys, 36 only by UUID, 14 only by name, and 9 by neither.

#### Bundle contents

| Entry | Description |
|---|---|
| `asset.json` | `{"type": "Fabric", "uuid": "<a>/<b>"}`. Usually equal to the material's `textures.assetUuid`. Missing from some bundles. |
| `<name>.u3m` | JSON material descriptor. Read: `material.front.basecolor.texture.image.{width, height, path}` and the matching normal map path. |
| `textures/*` | Image files. The paths in `textures.basecolor` / `textures.normal` / `textures.alpha` point here. |
| `<name>.png` | Thumbnail. Not needed for rendering. |
| `<name>.xtex` | XML material descriptor (`<material name="…">`). In every preset bundle and some custom ones; not needed when the `.u3m` is present. |

*Informative.* `.u3m` also has a `repeat: {mode, rotation}` field. It is not used for size or UV export, and is probably a live-rendering setting.

> [!NOTE]
> **Implementation note.** Many materials (color variants, "Copy (1)" folders) point to the same fabric. Deduplicate embedded textures by the bundle's `asset.json` UUID, not by material UUID or file content. Doing it wrong was seen to grow one export from about 50 MB to 430 MB.

<a id="s8.1"></a>
### 8.1 Accessory bundles (*confirmed*)

Stitches, buttons, buttonholes, logos and zipper parts ([section 6.5](#s6.5)) take their models and textures from accessory bundles. Like fabric bundles, each is a top-level entry that is **itself a ZIP archive**.

```
accessories/<kind>/<name>           built-in asset
accessories_custom/<kind>/<name>    the user's own asset
accessories_infile/<kind>/<name>    asset stored inside the design
```

Built-in stitch bundles have one more folder level: `accessories/stitch/<n>/<name>`, e.g. `accessories/stitch/0/ST_ISO_101_1`.

| `<kind>` | `asset.json` `type` | Used by | Content |
|---|---|---|---|
| `stitch` | `Stitch` | `stitches.stitchUuid` | Stitch textures: color, alpha, bump, normal |
| `buttons` | `Button` | `buttons.buttonType` | OBJ model, MTL and textures |
| `buttonholes` | `ButtonHole` | `buttonholes.buttonholeAssetUuid` | Buttonhole textures |
| `logos` | `Logo` | `logos.logoAssetUuid` | Logo textures, sometimes a `.u3m` |
| `zipperHandles` | `ZipperHandle` | `zippers.zipperHandleAssetUuid` | OBJ model, MTL and textures |
| `zipperStoppers` | `ZipperStopper` | `zippers.stopperUuid` | OBJ model, MTL and textures |
| `zipperFabrics` | `ZipperFabric` | Zipper tape materials | `.u3m` and `textures/*`, as in a fabric bundle |

Every bundle has an `asset.json`:

```json
{
  "displayName": "PUL_P_003",
  "filePath": "PUL_P_003.obj",
  "icon": "icon.png",
  "name": "PUL_P_003",
  "preview": "icon.png",
  "type": "ZipperHandle",
  "uuid": "87418610822700/1200000",
  "isMetal": false
}
```

`uuid` is the key that design objects use. `filePath` names the model for model assets, and is the base name of the textures for texture assets. `isMetal` is missing from some bundles. `icon` and `preview` are thumbnails.

A reader **SHOULD** find a bundle by opening every accessory bundle once and matching `uuid`; buttons are the exception and are found by name ([section 6.5](#s6.5-buttons)). Many referenced assets are not embedded (see [Common rules](#s6.5)); a reader **MUST** then skip the object or draw a placeholder.

*Informative.* In the samples, all stitch, buttonhole and zipper part references with an asset UUID are embedded, 9 of 11 logo references are, and 116 of 117 buttons are.

<a id="s9"></a>
## 9. Avatar asset bundles

`advance_avatar_custom/<a>_<b>`, where `<a>_<b>` is the avatar's `assetUuid`. Present only when a Zeta avatar (`subType == 1`) is referenced. Like fabric bundles, the entry is **itself a ZIP archive**.

*Informative.* z-weave writes the whole local asset folder for that body type, including every blend shape, pose and accessory, used or not. This entry can be tens to hundreds of megabytes.

| Entry | Status | Description |
|---|---|---|
| `asset.json` | *confirmed* | `{"type": "Zeta", "name": "...", "uuid": "<a>/<b>", ...}` |
| `mesh.zmesh` | *confirmed* | Base body mesh ([section 10](#s10)). |
| `eye/eyeball_{l,r}.zmesh`<br>`eye/cornea_{l,r}.zmesh`<br>`eye/pupil_{l,r}.zmesh`<br>`eye/eyelashes_{l,r}.zmesh` | *confirmed* | Rigid eye parts ([section 10](#s10), `numBones == 0`). |
| `mouth/mouth.zmesh` | *traced* | Probably the same rigid-part pattern as `eye/*`. Not read. |
| `texture/{face,body,leg,arm}_*_dif.jpg` | *confirmed* | Body diffuse textures. See lookup rule below. |
| `texture/eye_*_dif.jpg` | *confirmed* | Eyeball diffuse texture. |
| `texture/eyelashes_*_alp.png` | *confirmed* | Eyelash alpha mask. |
| `blendshape/fatness_{min,max}[_flat_foot].zmesh` | *unknown* | Body shape morph targets. |
| `accessory/hair/<style>/<style>.obj`, `accessory/shoes/*.obj`, `sock/*.obj`, `underwear_*/*.obj` | *unknown* | Wavefront OBJ files with textures. |
| `default_body_preset/*/{asset.json, icon.png, *.zbp}` | *confirmed* | Body presets ([section 9.3](#s9.3)). |
| `default_pose/*/{asset.json, pose.PNG, pose.zpose}` | *confirmed* | Poses ([section 9.2](#s9.2)). |
| `locator.zloc`, `marker.zmark`, `measure.zmeas` | *unknown* | |
| `texture/icon/*.png` | — | UI icons. |

<a id="s9-textures"></a>
#### Texture lookup

File names are not fixed (samples use a `_white_dif` suffix, but "white" names a base color variant, not a constant). A reader **SHOULD** find textures by keyword among the `texture/` entries:

- Body diffuse: the path contains the submesh's body-part keyword (`face`, `body`, `leg` or `arm`, from its `uvSetName`) **and** `dif`.
- Eyelash mask: the path contains `eyelashes` **and** `alp`.

*Informative.* Checked on two body-type libraries ("man" and "woman") with different asset UUIDs and texture files.

<a id="s9.1"></a>
### 9.1 Rigid avatar parts (*approximate*)

The four body submeshes (Face, Body, Legs, Arms) are already posed in `simWorldData`. Their vertex and triangle counts and point order match `mesh.zmesh` exactly (checked on 42 samples), because posing only moves points and never adds or reorders them.

The eye parts have **no entry in `simWorldData`**. z-weave places each one with a 4×4 world matrix derived from the head bone and the live gaze target, and that state is not saved. The exact pose therefore cannot be read from the file.

This project approximates it:

1. Take the "face" submesh's rest positions from `mesh.zmesh` and its posed positions from `simWorldData`.
2. Fit a rigid rotation and translation between them (Horn's closed-form absolute orientation method, [J. Opt. Soc. Am. A 4(4), 1987](https://doi.org/10.1364/JOSAA.4.000629)).
3. Apply that transform to each eye part's rest positions from its own `.zmesh`.

*Informative.* Compared with z-weave's own export, the error is about 0.02–0.15 units (0.2–1.5 mm on a ~200 cm figure).

<a id="s9.2"></a>
### 9.2 Pose bundles (*confirmed*)

`pose/<a>_<b>`, where `<a>_<b>` is the pose's UUID in path form. It is **itself a ZIP archive**. A file holds one for each pose that a Zeta avatar uses ([section 6.3](#s6.3): `initialPoseUuid`, `endPoseUuid`), and sometimes others.

A reader does not need poses to draw the avatar: its posed geometry is already in `simWorldData` ([section 9.1](#s9.1)). Poses matter only to re-pose the avatar.

| Entry | Description |
|---|---|
| `asset.json` | `{"type": "Pose", "uuid": "<a>/<b>", "displayName": "Pose_A", "name": "man_pose_A", "filePath": "pose.zpose", "isCustom": false, "icon": "pose.png", "preview": "pose.png"}` |
| `<filePath>` | The pose, usually `pose.zpose`. Its name comes from `asset.json` `filePath`. |
| `pose.PNG` or `pose.png` | Thumbnail. The case of the name may differ from `icon`; match it without case. |

*Informative.* 67 of 73 pose bundles in the samples have this content. The other 6 are empty ZIP archives; no avatar refers to them. The avatar bundle's `default_pose/<name>/` folders ([section 9](#s9)) have the same three files.

#### `.zpose`

Binary, little-endian. A string is an `int64` byte count followed by UTF-8 bytes, without a terminator.

| Type | Name | Status | Description |
|---|---|---|---|
| string | `name` | *confirmed* | Pose name when it was exported, e.g. `Pose_A Copy (1)`. May differ from `asset.json` `displayName`; use the latter for display. |
| `JointAxis[54][3]` | `joints` | *confirmed* | Rotation of each joint, in the order of the table below. |
| `int64` | `boneNameCount` | *confirmed* | Always `54`. |
| string × `boneNameCount` | `boneNames` | *confirmed* | Skeleton bone name of each joint, same order as `joints`. |
| `uint32` | `signature` | *traced* | `0x504F5345` (bytes `45 53 4F 50`). Version 1 only. |
| `uint32` | `version` | *traced* | `1`. Version 1 only. |
| `JointAxis[3]` | `root` | *traced* | Rotation of the root joint. Version 1 only. |
| `float[3]` | `rootPosition` | *traced* | Always zero; not used. Version 1 only. |

The file ends after `boneNames` in the oldest layout, which is the one every sample uses. If at least 8 more bytes follow, they are the version 1 fields. In the old layout, the root rotation is zero.

```
JointAxis {           // 12 bytes
  int32 axis;         // 0 = X, 1 = Y, 2 = Z
  float degrees;      // rotation around that axis
  int32 boneIndex;    // bone index in the avatar's skeleton
}
```

Each joint has three `JointAxis` records, one per axis, in X, Y, Z order (checked on every sample). The three angles are Euler angles in degrees, relative to the avatar's rest pose, around the bone's local axes. Build each joint's rotation as R = Rz · Ry · Rx (X is applied first). `boneIndex` is the same in all three records. It is valid only for the skeleton the pose was saved with: a reader **SHOULD** find bones by `boneNames` instead.

Joint order, with the bone names found in every sample:

| # | Joint | Bone | # | Joint | Bone |
|---|---|---|---|---|---|
| 0 | Head | `head` | 12 | Right shoulder | `upperarm_r` |
| 1 | Mid neck | `neck_02` | 13 | Right elbow | `lowerarm_r` |
| 2 | Neck base | `neck_01` | 14 | Right wrist | `hand_r` |
| 3 | Spine 3 | `spine_03` | 15 | Left hip | `thigh_l` |
| 4 | Spine 2 | `spine_02` | 16 | Left knee | `calf_l` |
| 5 | Spine 1 | `spine_01` | 17 | Left ankle | `foot_l` |
| 6 | Spine 0 | `spine_00` | 18 | Left toe | `ball_l` |
| 7 | Left clavicle | `clavicle_l` | 19 | Right hip | `thigh_r` |
| 8 | Left shoulder | `upperarm_l` | 20 | Right knee | `calf_r` |
| 9 | Left elbow | `lowerarm_l` | 21 | Right ankle | `foot_r` |
| 10 | Left wrist | `hand_l` | 22 | Right toe | `ball_r` |
| 11 | Right clavicle | `clavicle_r` | 23 | Whole body (pelvis) | `pelvis` |

Joints 24–38 are the left fingers and 39–53 the right fingers: thumb, index, middle, ring and pinky, three joints each, e.g. `thumb_01_l`, `thumb_02_l`, `thumb_03_l`, `index_01_l`, …, `pinky_03_r`. The root joint, where present, is joint 54, bone `root`.

<a id="s9.3"></a>
### 9.3 Body preset bundles (*confirmed*)

`body_preset/<a>_<b>`, where `<a>_<b>` is the preset's UUID in path form. It is **itself a ZIP archive**. A file holds one when a Zeta avatar's `bodyPresetUuid` ([section 6.3](#s6.3)) is set.

A preset is the body shape the user started from. The avatar's current shape is stored in the mannequin itself (`bodyParams` and the measurement arrays), so a reader does not need the preset to know it.

| Entry | Description |
|---|---|
| `asset.json` | `{"type": "BodyPreset", "uuid": "<a>/<b>", "displayName": "Basic", "name": "man_basic", "filePath": "preset.zbp", "isCustom": false, "icon": "icon.png", "preview": "icon.png"}` |
| `<filePath>` | The preset, usually `preset.zbp`. |
| `icon.png` | Thumbnail. |

The avatar bundle's `default_body_preset/<name>/` folders ([section 9](#s9)) have the same three files.

#### `.zbp`

UTF-8 JSON:

```json
{
  "version": 1,
  "avatar type": "Man",
  "avatar uuid": "713195054928900/1000000",
  "params": { "fatness": 0.5, "height": 0.5, ... },
  "real values": { "WaistCircum": 77.763, "MidNeck": 34.841, ... },
  "epected values": [ { "WaistCircum": 77.763, "isLock": false }, ... ]
}
```

| Key | Description |
|---|---|
| `version` | `1` in every sample. |
| `avatar type` | `Man` or `Woman` in the samples. Also valid: `Boy`, `Girl`, `Unisex`, `Infant`, `Newborn` (*traced*). |
| `avatar uuid` | The avatar asset this preset is for. |
| `params` | The 29 body parameters, by name. See [Body parameters](#s9.3-params). |
| `real values` | The 25 measurements of the resulting body, by name, cm. See [Measurements](#s9.3-measures). |
| `epected values` | The 25 measurements the user asked for. A list of objects, each with one measurement name and `isLock`. |

> [!WARNING]
> **Misspelled key.** The key is `epected values`, not `expected values`. Keys contain spaces.

<a id="s9.3-params"></a>
#### Body parameters

Each is a number, `0.5` for the base body. In `.zbp` they are keyed by name. In `objects.mannequins.<uuid>.bodyParams` they are an array in this order.

`fatness`, `height`, `shoulder`, `arm_length`, `belly`, `high_hip`, `low_hip`, `neck`, `shoulder_height`, `chest`, `pelvis`, `bust_size`, `bust_depth`, `thigh`, `calf`, `bicep`, `knee_height`, `wrist`, `upper_arm_length`, `bustpoint_to_bustpoint`, `head`, `under_bust`, `ankle`, `mid_neck`, `bust_height`, `waist_height`, `hip_height`, `backneck_height`, `crotch`

<a id="s9.3-measures"></a>
#### Measurements

Lengths in cm. In `.zbp` they are keyed by name. In the mannequin's measurement arrays they are in this order.

`WaistCircum`, `MidNeck`, `NeckBase`, `ChestCircum`, `HipCircum`, `BeltCircum`, `ArmLength`, `ShoulderBreadth`, `CrotchHeight`, `Underbust`, `APEX`, `BTOB`, `Head`, `UpperArmLength`, `Bicep`, `Wrist`, `Thigh`, `Calf`, `Ankle`, `BustHeight`, `WaistHeight`, `HipHeight`, `KneeHeight`, `BackNeckHeight`, `Height`

`BTOB` is bust point to bust point; `Height` is stature. Bust measurements are `0.0` in the male samples.

<a id="s10"></a>
## 10. `mesh.zmesh` (*confirmed*)

Avatar body and rigid part meshes. Unlike every other binary format in this document, this is a raw C struct dump: **fixed-size records include alignment padding**. Checked byte for byte against a 3,379,456-byte sample, ending exactly at end of file.

#### Header (24 bytes)

| Type | Name | Description |
|---|---|---|
| `int32` | `version` | `1`. A reader **SHOULD** reject other values. |
| `int32` | `numInfluenceBones` | `9` in practice. |
| `int32` | `numVertices` | |
| `int32` | `numNormals` | Equals `numVertices` in practice. |
| `int32` | `numSubmeshes` | 4 for the body (Face, Body, Legs, Arms); 1 for an eye part. |
| `int32` | `numBones` | 93 for the body; 0 for a rigid part. |

#### Body

```
SkinPoint points[numVertices]
vec3      normals[numNormals]              // not used; normals are recomputed (section 12.1)
Submesh   submeshes[numSubmeshes]
Bone      bones[numBones]                  // not used

SkinPoint:                                 // 12 + 8 * numInfluenceBones bytes
    float pos[3]
    { int32 boneIndex; float weight } influences[numInfluenceBones]   // not used

Submesh:
    char    uvSetName[50]                  // read up to the first 0 byte
    uint8   padding[2]                     // alignment: 50 is not a multiple of 4
    int32   numUVs
    int32   numIndices                     // number of triangle corners (= triangles * 3)
    float   texcoords[numUVs][2]           // bottom-left origin, see V-flip below
    Corner  corners[numIndices]

Corner:
    int32   pointIndex                     // into points
    int32   normalIndex                    // into normals
    int32   texcoordIndex                  // into this submesh's texcoords

Bone:                                      // 96 bytes
    int32   parentId
    float   rot[4]
    float   pos[3]
    float   scale[3]
    char    name[50]
    uint8   padding[2]                     // 94 bytes padded to 96
```

Positions and texture coordinates are indexed separately, as in OBJ. `texcoordIndex` generally differs from `pointIndex`: at a UV seam, one point has several texture coordinates. A reader converting to a single-index format (such as glTF) **MUST** split vertices on unique `(pointIndex, texcoordIndex)` pairs.

> [!WARNING]
> **V-flip.** `texcoords` use a **bottom-left origin** (OpenGL convention: `v = 0` at the bottom of the image). glTF uses a top-left origin, so convert with `v' = 1 − v`. Getting this wrong samples the padding regions of the texture and gives streaky, discolored results.

*Informative.* Confirmed by correlating vertex height with raw `v` (Pearson r = 0.98–0.999 on the body, leg and arm submeshes) and by visual checks against the textures.

**Point index space.** For the body, `pointIndex` uses the same index space as the avatar's draped positions in `simWorldData` ([section 7.3](#s7.3)). See [section 9.1](#s9.1).

<a id="s11"></a>
## 11. Fabric Placer UV transform (*confirmed*)

*Informative.* Derived data: computed, not stored.

Converts a garment vertex's `uvs` value ([section 7.5](#s7.5)), called `local` here, into a texture coordinate. Inputs are the pattern's `patternUV_*` fields ([section 6.1](#s6.1)) and its front material's `width`/`height` ([section 6.2](#s6.2)).

```
ca = cos(patternUV_angle°)
sa = sin(patternUV_angle°)
dx = local.x - patternUV_pos[0]
dy = local.y - patternUV_pos[1]
u  = (ca*dx + sa*dy) / (patternUV_scaleX * material.width)
v  = (sa*dx - ca*dy) / (patternUV_scaleY * material.height)
```

z-weave's exporter writes `(u, v)` to glTF `TEXCOORD_0` as is, with no V-flip (unlike `mesh.zmesh`, [section 10](#s10)). Textures repeat, so `u`, `v` are not limited to [0, 1].

*Informative.* Derived from data and matched to two z-weave reference exports with residual ~1e-7, including a case with a 120° rotation, non-uniform scale and non-zero translation.

<a id="s12"></a>
## 12. Normals, crease angle and tangents (*confirmed*)

*Informative.* Derived data. Nothing here is stored in the file. These are the exact rules z-weave's glTF exporter uses; a reader **SHOULD** follow them to match z-weave's output, and **MAY** use any other method otherwise.

<a id="s12.1"></a>
### 12.1 Normals

Plain **area-weighted** vertex normals: add each triangle's unnormalized cross product to its three vertices, then normalize each vertex's sum. No angle weighting.

*Informative.* z-weave's exporter always recomputes normals this way right before writing, which discards any earlier normals.

<a id="s12.2"></a>
### 12.2 Crease angle (`enableCreaseAngle`)

If the pattern's `enableCreaseAngle` is `true`, split every triangle into three unshared corners (copying position and UV per corner) **before** computing normals. Each corner then gets its triangle's flat face normal. Otherwise compute normals on the shared-vertex mesh.

*Informative.* z-weave runs a 120° crease classification at design time, but the normal recomputation in 12.1 throws it away. The only lasting effect is the triangle split: in reference exports with this flag, `vertexCount == triangleCount × 3` exactly.

<a id="s12.3"></a>
### 12.3 Tangents

Tangents are produced only when the mesh has texture coordinates **and** its material has a normal map. A material with only a base color texture gets no tangents.

Per-triangle UV-gradient tangents (Lengyel's method, [Computing Tangent Space Basis Vectors](https://terathon.com/blog/tangent-space.html)), computed from the **final** texture coordinates of [section 11](#s11):

```
for each triangle (p0, p1, p2), (uv0, uv1, uv2):
    dp1 = p1 - p0;    dp2 = p2 - p0
    du1 = uv1 - uv0;  du2 = uv2 - uv0
    det = du1.x*du2.y - du1.y*du2.x
    t   = (det == 0) ? (1, 0, 0) : (dp1*du2.y - dp2*du1.y) / det
    add t (unweighted) to each of the 3 vertices

for each vertex:
    o         = sum - n * dot(sum, n)       // Gram-Schmidt against the normal
    tangent   = (length(o) ≈ 0) ? (1, 0, 0) : normalize(o)
    tangent.w = 1.0                         // always +1
```

> [!WARNING]
> **Handedness is always +1.** z-weave never computes `w` (it is left at 0, and the exporter replaces 0 with 1). To match z-weave's output, do not "fix" this with a MikkTSpace-style handedness check.

<a id="s12.4"></a>
### 12.4 Units and coordinate system

- All positions and lengths in the file are in **centimeters**.
- The coordinate system is right-handed and **Y-up**, the same as glTF.
- z-weave's glTF exporter does not rescale vertices. It wraps the scene in a root node with scale `0.01` (cm → m) and no rotation.

<a id="s13"></a>
## 13. Materials (*confirmed*)

*Informative.* Derived data: how z-weave's glTF exporter builds materials from the stored fields.

<a id="s13.1"></a>
### 13.1 Garment fabric transparency

Decides the glTF `alphaMode` of a garment material. The result is `"BLEND"` or `"OPAQUE"`; z-weave never produces `"MASK"`. Every image test is "any single pixel", not a percentage:

```
transparent =
       material.alpha < 1.0
    OR base color texture has any pixel with alpha != 255
    OR opacity map (textures.alpha) exists AND has any pixel with any channel < 252

alphaMode = transparent ? "BLEND" : "OPAQUE"
```

The opacity map is a **separate image file**, not the base color's alpha channel. For example, the bundle for `WK-00026` holds both `WK-00026.png` (no alpha channel) and `WK-00026_Alpha.png`.

**Compositing.** When the material is transparent and the base color texture has no alpha channel, the exporter writes a new base color image whose alpha is the opacity map's luminance (mean of r, g, b). Without this, the material is marked `BLEND` but renders solid.

> [!NOTE]
> **Implementation note.** A fabric that looks obviously opaque (for example plain silk) may still come out `BLEND`. Check a real z-weave export before adding a special case: in the one case examined, z-weave's export was `BLEND` too, because the opacity map really has sub-white pixels.
>
> If a result disagrees with a z-weave export, first check whether the opacity map is a 16-bit-per-channel PNG. z-weave's image loader handles 16-bit grayscale PNGs differently from 8-bit ones, and other decoders may produce different values.

<a id="s13.2"></a>
### 13.2 Avatar materials

| Part | `metallicFactor` | `roughnessFactor` | `alphaMode` | `baseColorFactor.a` |
|---|---|---|---|---|
| Body submeshes, eyeball, pupil | `0.0` | `mannequins.<uuid>.roughness` | `OPAQUE` | `1.0` |
| Cornea | `0.0` | `0.01` (hard-coded) | `BLEND` | `0.5` |
| Eyelashes | `0.0` | `mannequins.<uuid>.roughness` | `BLEND` | `0.5` |

Both factors **MUST** be written explicitly: glTF defaults them to `1.0` (fully metallic), which renders skin and eyes dull and muddy.

*Informative.* The cornea's own base color alpha is 0.2, but z-weave's export uses 0.5. Confirmed against a reference export.

<a id="appendix-a"></a>
## Appendix A. Magic numbers

| Value | Where | Meaning |
|---|---|---|
| `0xCD5C5E20B69F7CE7` | File offset 0, big-endian | ZLS signature |
| `0x5AF447EAB46E9852` | File offset 0, big-endian | ZLS signature (alternative) |
| `0xC0F329C8426A4B6F` | `simWorldData` header | Simulation data format signature |
| `FF D8 FF` | `drapingItemHeader` | JPEG thumbnail start |
| `89 50 4E 47` | `drapingItemHeader` | PNG thumbnail start |
| `62135596800000` | `drapingItemHeader.dateTime` | ms between 0001-01-01 and 1970-01-01 |

<a id="appendix-b"></a>
## Appendix B. Not covered

- `initState` and `grading.json` entries
- `drapingItemHeader`: `sceneMode` values, `tempSewingIdxSet` meaning
- `scene.zls`: back materials; `objects` maps other than those in sections 6.1–6.5
- `simWorldData`: everything after the draped positions; the layout for `simVersion < 1.30`; how the axes of a cloth's `uvs` relate to the pattern board ([Figure 8](#s7.5))
- Avatar bundles: blend shapes, accessories (OBJ), locators, markers, measurements, mouth
- Skinning data in `mesh.zmesh` (bone influences, bone hierarchy)
