export class BinaryReader {
  private view: DataView;
  private cursor = 0;

  constructor(buffer: ArrayBuffer | Uint8Array) {
    this.view = buffer instanceof Uint8Array ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength) : new DataView(buffer);
  }

  get offset(): number {
    return this.cursor;
  }

  get remaining(): number {
    return this.view.byteLength - this.cursor;
  }

  readInt8(): number {
    const v = this.view.getInt8(this.cursor);
    this.cursor += 1;
    return v;
  }

  readUint8(): number {
    const v = this.view.getUint8(this.cursor);
    this.cursor += 1;
    return v;
  }

  readBool(): boolean {
    return this.readUint8() !== 0;
  }

  readInt32(): number {
    const v = this.view.getInt32(this.cursor, true);
    this.cursor += 4;
    return v;
  }

  readUint32(): number {
    const v = this.view.getUint32(this.cursor, true);
    this.cursor += 4;
    return v;
  }

  readFloat32(): number {
    const v = this.view.getFloat32(this.cursor, true);
    this.cursor += 4;
    return v;
  }

  // Only for values known to stay under 2^53 (counts, timestamps).
  readInt64AsNumber(): number {
    const v = this.view.getBigInt64(this.cursor, true);
    this.cursor += 8;
    return Number(v);
  }

  readBigInt64(): bigint {
    const v = this.view.getBigInt64(this.cursor, true);
    this.cursor += 8;
    return v;
  }

  readBigUint64(): bigint {
    const v = this.view.getBigUint64(this.cursor, true);
    this.cursor += 8;
    return v;
  }

  readBytes(count: number): Uint8Array {
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.cursor, count);
    this.cursor += count;
    return bytes;
  }

  readUtf8String(byteLength: number): string {
    const bytes = this.readBytes(byteLength);
    return new TextDecoder("utf-8").decode(bytes);
  }

  skip(count: number): void {
    this.cursor += count;
  }
}
