import { unzipSync } from "fflate";

// FORMAT.md section 1. Either magic is accepted and nothing downstream distinguishes them.
const ZW_SIGNATURE = 0xcd5c5e20b69f7ce7n;
const ZV_SIGNATURE = 0x5af447eab46e9852n;

export interface ZlsFile {
  entries: Record<string, Uint8Array>;
}

export async function zlsOpen(file: File): Promise<ZlsFile> {
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength < 8) {
    throw new Error("File is too small to be a .zls file");
  }

  const signature = new DataView(buffer).getBigUint64(0, false); // big-endian, see FORMAT.md section 1
  if (signature !== ZW_SIGNATURE && signature !== ZV_SIGNATURE) {
    throw new Error("Not a .zls file: signature doesn't match");
  }

  const zipBytes = new Uint8Array(buffer, 8);
  const entries = unzipSync(zipBytes);
  return { entries };
}

export function zlsHasEntry(file: ZlsFile, entryPath: string): boolean {
  return entryPath in file.entries;
}

export function zlsReadEntry(file: ZlsFile, entryPath: string): Uint8Array {
  const bytes = file.entries[entryPath];
  if (!bytes) {
    throw new Error(`Entry not found: ${entryPath}`);
  }
  return bytes;
}

export function zlsListEntries(file: ZlsFile): string[] {
  return Object.keys(file.entries);
}

export function zlsReadJsonEntry<T>(file: ZlsFile, entryPath: string): T {
  const bytes = zlsReadEntry(file, entryPath);
  const text = new TextDecoder("utf-8").decode(bytes);
  return JSON.parse(text) as T;
}
