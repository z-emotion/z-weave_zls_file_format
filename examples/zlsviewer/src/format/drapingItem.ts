import { BinaryReader } from "./binaryReader";
import { zlsUuidKey, zlsUuidEquals } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsHasEntry, zlsReadEntry } from "./zlsFile";
import { zlsReadDrapingBoard } from "./drapingBoard";
import { zlsReadSceneVersion } from "./sceneObjects";

// Milliseconds between 0001-01-01 (ztDateTime's epoch) and 1970-01-01 (Unix epoch) -- see
// ZlsDraping.cpp's kZtDateTimeToUnixEpochOffsetMs.
const ZT_DATETIME_TO_UNIX_EPOCH_OFFSET_MS = 62135596800000;

export interface ZlsDrapingItemHeader {
  name: string;
  dateTimeUnixMs: number;
  frameNo: number;
  imageData: Uint8Array | null;
  imageExtension: "png" | "jpg" | null;
}

export interface ZlsDrapingItemInfo {
  uuid: ZlsUuid;
  header: ZlsDrapingItemHeader;
  isActive: boolean;
}

function drapingItemHeaderEntryPath(uuid: ZlsUuid): string {
  return `drapingBoard/${zlsUuidKey(uuid)}/drapingItemHeader`;
}

// sceneMode was inserted before frameNo somewhere between file versions 1.85 and 1.95. A missing
// version is treated as old.
function hasSceneMode(sceneVersion: string): boolean {
  const [major, minor] = sceneVersion.split(".").map(Number);
  if (!Number.isInteger(major) || !Number.isInteger(minor)) {
    return false;
  }
  return major > 1 || (major === 1 && minor >= 95);
}

interface ImageMagicMatch {
  position: number;
  extension: "png" | "jpg";
}

// Finds the first embedded JPEG (FF D8 FF) or PNG (89 50 4E 47) signature at or after `from` --
// mirrors ZlsDraping.cpp's FindImageMagic exactly (see spec section 5 on why fields between frameNo
// and the image aren't parsed at fixed offsets).
function findImageMagic(bytes: Uint8Array, from: number): ImageMagicMatch | null {
  for (let i = from; i + 4 <= bytes.length; i++) {
    if (bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x47) {
      return { position: i, extension: "png" };
    }
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      return { position: i, extension: "jpg" };
    }
  }
  return null;
}

export function zlsReadDrapingItemHeader(file: ZlsFile, drapingItemUuid: ZlsUuid): ZlsDrapingItemHeader {
  const entryPath = drapingItemHeaderEntryPath(drapingItemUuid);
  if (!zlsHasEntry(file, entryPath)) {
    throw new Error(`No such draping item: ${zlsUuidKey(drapingItemUuid)}`);
  }

  const raw = zlsReadEntry(file, entryPath);
  const reader = new BinaryReader(raw);

  const nameLength = reader.readInt64AsNumber();
  const name = reader.readUtf8String(nameLength);

  const dateTimeRaw = reader.readInt64AsNumber();
  const dateTimeUnixMs = dateTimeRaw === 0 ? 0 : dateTimeRaw - ZT_DATETIME_TO_UNIX_EPOCH_OFFSET_MS;

  if (hasSceneMode(zlsReadSceneVersion(file, drapingItemUuid))) {
    reader.skip(4);
  }

  const frameNo = reader.readInt32();

  const match = findImageMagic(raw, reader.offset);

  let imageData: Uint8Array | null = null;
  let imageExtension: "png" | "jpg" | null = null;

  if (match && match.position >= 5) {
    const sizeOffset = match.position - 4;
    const imageDataSize = new DataView(raw.buffer, raw.byteOffset + sizeOffset, 4).getInt32(0, true);

    if (imageDataSize > 0 && match.position + imageDataSize <= raw.length) {
      imageData = raw.slice(match.position, match.position + imageDataSize);
      imageExtension = match.extension;
    }
  }

  return { name, dateTimeUnixMs, frameNo, imageData, imageExtension };
}

export function zlsListDrapingItems(file: ZlsFile): ZlsDrapingItemInfo[] {
  const board = zlsReadDrapingBoard(file);

  return board.itemUuids.map((uuid) => ({
    uuid,
    header: zlsReadDrapingItemHeader(file, uuid),
    isActive: zlsUuidEquals(uuid, board.activeItemUuid),
  }));
}

// Object URL for a draping item's thumbnail (or null if it has no embedded image) -- caller owns
// the URL and should revoke it (URL.revokeObjectURL) when no longer needed.
export function zlsDrapingItemThumbnailUrl(header: ZlsDrapingItemHeader): string | null {
  if (!header.imageData || !header.imageExtension) {
    return null;
  }
  const mime = header.imageExtension === "png" ? "image/png" : "image/jpeg";
  const blob = new Blob([header.imageData as BlobPart], { type: mime });
  return URL.createObjectURL(blob);
}
