// bigint, not number: int64 halves exceed Number.MAX_SAFE_INTEGER. See spec/1.x/README.md section 2.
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
