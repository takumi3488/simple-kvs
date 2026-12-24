// Deno KV は値を V8 のシリアライズ形式で保存する。Bun の node:v8 は別の形式(JavaScriptCore)なので、
// 既存のデータを読み書きできるように、このサーバーが保存する値(文字列と JSON の値)だけを扱う。
// 形式: https://github.com/v8/v8/blob/main/src/objects/value-serializer.cc

const VERSION = 15;
const TAG = {
  version: 0xff,
  padding: 0x00,
  null: 0x30, // '0'
  true: 0x54, // 'T'
  false: 0x46, // 'F'
  int32: 0x49, // 'I'
  uint32: 0x55, // 'U'
  double: 0x4e, // 'N'
  oneByteString: 0x22, // '"'
  twoByteString: 0x63, // 'c'
  utf8String: 0x53, // 'S'
  beginObject: 0x6f, // 'o'
  endObject: 0x7b, // '{'
  beginArray: 0x41, // 'A'
  endArray: 0x24, // '$'
  beginSparseArray: 0x61, // 'a'
  endSparseArray: 0x40, // '@'
} as const;

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

class Writer {
  #bytes = new Uint8Array(256);
  #length = 0;

  #reserve(size: number): number {
    const start = this.#length;
    this.#length += size;
    if (this.#length > this.#bytes.length) {
      const grown = new Uint8Array(
        Math.max(this.#length, this.#bytes.length * 2),
      );
      grown.set(this.#bytes);
      this.#bytes = grown;
    }
    return start;
  }

  byte(value: number): void {
    // #reserve は #bytes を差し替えることがあるので、先に呼ぶ。
    const start = this.#reserve(1);
    this.#bytes[start] = value;
  }

  varint(value: number): void {
    let rest = value;
    while (rest >= 0x80) {
      this.byte((rest % 0x80) | 0x80);
      rest = Math.floor(rest / 0x80);
    }
    this.byte(rest);
  }

  number(value: number): void {
    // -0 は整数にすると符号が消えるので倍精度で書く。
    if (value === (value | 0) && !Object.is(value, -0)) {
      this.byte(TAG.int32);
      this.varint(((value << 1) ^ (value >> 31)) >>> 0);
      return;
    }
    this.byte(TAG.double);
    const start = this.#reserve(8);
    new DataView(this.#bytes.buffer).setFloat64(start, value, true);
  }

  string(value: string): void {
    if (!/[\u0100-\uffff]/.test(value)) {
      this.byte(TAG.oneByteString);
      this.varint(value.length);
      const start = this.#reserve(value.length);
      for (let i = 0; i < value.length; i++) {
        this.#bytes[start + i] = value.charCodeAt(i);
      }
      return;
    }
    const byteLength = value.length * 2;
    // 文字のデータが偶数の位置から始まるように詰め物をする。
    let varintLength = 1;
    for (let rest = byteLength; rest >= 0x80; rest = Math.floor(rest / 0x80)) {
      varintLength++;
    }
    if ((this.#length + 1 + varintLength) % 2 !== 0) this.byte(TAG.padding);
    this.byte(TAG.twoByteString);
    this.varint(byteLength);
    const start = this.#reserve(byteLength);
    const view = new DataView(this.#bytes.buffer);
    for (let i = 0; i < value.length; i++) {
      view.setUint16(start + i * 2, value.charCodeAt(i), true);
    }
  }

  value(value: JsonValue): void {
    if (value === null) return this.byte(TAG.null);
    if (value === true) return this.byte(TAG.true);
    if (value === false) return this.byte(TAG.false);
    if (typeof value === "number") return this.number(value);
    if (typeof value === "string") return this.string(value);
    if (typeof value !== "object") {
      throw new TypeError(`Unsupported value type: ${typeof value}`);
    }
    if (Array.isArray(value)) {
      this.byte(TAG.beginArray);
      this.varint(value.length);
      for (const item of value) this.value(item);
      this.byte(TAG.endArray);
      this.varint(0);
      this.varint(value.length);
      return;
    }
    const keys = Object.keys(value);
    this.byte(TAG.beginObject);
    for (const key of keys) {
      // V8 は配列の添字と同じ形のキーを数値で書く。
      const index = Number(key) >>> 0;
      if (String(index) === key && index !== 0xffffffff) this.number(index);
      else this.string(key);
      this.value(value[key]);
    }
    this.byte(TAG.endObject);
    this.varint(keys.length);
  }

  finish(): Uint8Array {
    return this.#bytes.slice(0, this.#length);
  }
}

class Reader {
  #bytes: Uint8Array;
  #view: DataView;
  #offset = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  byte(): number {
    const value = this.#bytes[this.#offset];
    if (value === undefined) throw new Error("Truncated V8 value");
    this.#offset++;
    return value;
  }

  varint(): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.byte();
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 0x80;
    }
  }

  #take(size: number): number {
    const start = this.#offset;
    if (start + size > this.#bytes.length) {
      throw new Error("Truncated V8 value");
    }
    this.#offset += size;
    return start;
  }

  #tag(): number {
    let tag = this.byte();
    while (tag === TAG.padding) tag = this.byte();
    return tag;
  }

  header(): void {
    if (this.byte() !== TAG.version) throw new Error("Missing V8 header");
    const version = this.varint();
    if (version > VERSION) {
      throw new Error(`Unsupported V8 format version: ${version}`);
    }
  }

  value(tag = this.#tag()): JsonValue {
    switch (tag) {
      case TAG.null:
        return null;
      case TAG.true:
        return true;
      case TAG.false:
        return false;
      case TAG.int32: {
        const value = this.varint();
        return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
      }
      case TAG.uint32:
        return this.varint();
      case TAG.double:
        return this.#view.getFloat64(this.#take(8), true);
      case TAG.oneByteString: {
        const length = this.varint();
        const start = this.#take(length);
        return Buffer.from(
          this.#bytes.buffer,
          this.#bytes.byteOffset + start,
          length,
        ).toString("latin1");
      }
      case TAG.twoByteString: {
        const length = this.varint();
        const start = this.#take(length);
        return Buffer.from(
          this.#bytes.buffer,
          this.#bytes.byteOffset + start,
          length,
        ).toString("utf16le");
      }
      case TAG.utf8String: {
        const length = this.varint();
        const start = this.#take(length);
        return new TextDecoder("utf-8", { ignoreBOM: true }).decode(
          this.#bytes.subarray(start, start + length),
        );
      }
      case TAG.beginArray: {
        const length = this.varint();
        const array: JsonValue[] = [];
        for (let i = 0; i < length; i++) array.push(this.value());
        if (
          this.#tag() !== TAG.endArray ||
          this.varint() !== 0 ||
          this.varint() !== length
        ) {
          throw new Error("Unsupported V8 array");
        }
        return array;
      }
      // 保存した配列を読み、push して書き戻した値(キーの一覧)は、V8 がこの形で書く。
      case TAG.beginSparseArray: {
        const length = this.varint();
        const array: JsonValue[] = [];
        array.length = length;
        let count = 0;
        for (
          let next = this.#tag();
          next !== TAG.endSparseArray;
          next = this.#tag()
        ) {
          const index = this.value(next);
          if (
            typeof index !== "number" ||
            !Number.isInteger(index) ||
            index < 0 ||
            index >= length
          ) {
            throw new Error("Unsupported V8 array");
          }
          array[index] = this.value();
          count++;
        }
        if (this.varint() !== count || this.varint() !== length) {
          throw new Error("Broken V8 array");
        }
        return array;
      }
      case TAG.beginObject: {
        const object: { [key: string]: JsonValue } = {};
        let count = 0;
        for (
          let next = this.#tag();
          next !== TAG.endObject;
          next = this.#tag()
        ) {
          const key = this.value(next);
          if (typeof key !== "string" && typeof key !== "number") {
            throw new Error("Unsupported V8 object key");
          }
          // "__proto__" も普通のキーとして扱う。
          Object.defineProperty(object, key, {
            value: this.value(),
            configurable: true,
            enumerable: true,
            writable: true,
          });
          count++;
        }
        if (this.varint() !== count) throw new Error("Broken V8 object");
        return object;
      }
      default:
        throw new Error(`Unsupported V8 tag: 0x${tag.toString(16)}`);
    }
  }

  end(): void {
    if (this.#offset !== this.#bytes.length) {
      throw new Error("Unexpected data after V8 value");
    }
  }
}

export function encodeV8(value: unknown): Uint8Array {
  const writer = new Writer();
  writer.byte(TAG.version);
  writer.byte(VERSION);
  writer.value(value as JsonValue);
  return writer.finish();
}

export function decodeV8(bytes: Uint8Array): JsonValue {
  const reader = new Reader(bytes);
  reader.header();
  const value = reader.value();
  reader.end();
  return value;
}
