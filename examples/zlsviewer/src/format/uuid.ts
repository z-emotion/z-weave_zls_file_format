// Z-Weave's `ztUuid` is a pair of 64-bit integers -- kept as bigint here (not `number`) since a
// JS `number` can't safely represent every possible int64 value, and uuids are only ever compared
// for exact equality, never arithmetically. See FORMAT.md section 2.
export interface ZlsUuid {
  a: bigint;
  b: bigint;
}

export const ZLS_NULL_UUID: ZlsUuid = { a: 0n, b: 0n };

export function zlsUuidIsNull(uuid: ZlsUuid): boolean {
  return uuid.a === 0n && uuid.b === 0n;
}

export function zlsUuidEquals(x: ZlsUuid, y: ZlsUuid): boolean {
  return x.a === y.a && x.b === y.b;
}

// A stable string form usable as a Map/Set key (both on-disk textual forms -- "a_b" zip paths and
// "a/b" JSON values -- collapse to this same key via zlsUuidFromZipPath/zlsUuidFromJson below).
export function zlsUuidKey(uuid: ZlsUuid): string {
  return `${uuid.a}_${uuid.b}`;
}

export function zlsUuidFromZipPath(path: string): ZlsUuid {
  const [a, b] = path.split("_");
  return { a: BigInt(a), b: BigInt(b) };
}

export function zlsUuidFromJson(value: string): ZlsUuid {
  const [a, b] = value.split("/");
  return { a: BigInt(a), b: BigInt(b) };
}
