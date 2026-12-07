import { BinaryReader } from "./binaryReader";
import type { ZlsFile } from "./zlsFile";
import { zlsReadEntry } from "./zlsFile";
import type { ZlsUuid } from "./uuid";

export interface ZlsDrapingBoard {
  activeItemUuid: ZlsUuid;
  itemUuids: ZlsUuid[];
}

function readUuid(reader: BinaryReader): ZlsUuid {
  const a = reader.readBigInt64();
  const b = reader.readBigInt64();
  return { a, b };
}

// FORMAT.md section 4: fixed layout, no version gating.
export function zlsReadDrapingBoard(file: ZlsFile): ZlsDrapingBoard {
  const bytes = zlsReadEntry(file, "drapingBoard/drapingBoardHeader");
  const reader = new BinaryReader(bytes);

  const activeItemUuid = readUuid(reader);
  const itemCount = reader.readInt32();
  const itemUuids: ZlsUuid[] = [];
  for (let i = 0; i < itemCount; i++) {
    itemUuids.push(readUuid(reader));
  }

  return { activeItemUuid, itemUuids };
}
