import { expect, test } from "bun:test";
import { decodeV8, encodeV8 } from "./v8.ts";

// Deno 2.4.5 の v8.serialize(JSON.parse(json)) の出力。
const FROM_DENO: [json: string, hex: string][] = [
  ["null", "ff0f30"],
  ["true", "ff0f54"],
  ["false", "ff0f46"],
  ["0", "ff0f4900"],
  ["-0", "ff0f4e0000000000000080"],
  ["-1", "ff0f4901"],
  ["64", "ff0f498001"],
  ["2147483647", "ff0f49feffffff0f"],
  ["-2147483648", "ff0f49ffffffff0f"],
  ["2147483648", "ff0f4e000000000000e041"],
  ["1.5", "ff0f4e000000000000f83f"],
  ['""', "ff0f2200"],
  ['"hello"', "ff0f220568656c6c6f"],
  ['"café"', "ff0f2204636166e9"],
  ['"日本語🍣"', "ff0f630ae5652c679e8a3cd863df"],
  ['"\\ud800"', "ff0f630200d8"],
  ["[]", "ff0f4100240000"],
  ['[1,"a",null,[]]', "ff0f41044902220161304100240000240004"],
  ["[1.5,2]", "ff0f41024e000000000000f83f4e0000000000000040240002"],
  ["{}", "ff0f6f7b00"],
  [
    '{"b":1,"a":{"x":[true]},"7":"i","4294967295":0,"é":1,"日":2,"__proto__":{"p":1}}',
    "ff0f6f490e22016922016249022201616f2201784101542400017b01220a3432393439363732393549002201e94902006302e565490422095f5f70726f746f5f5f6f22017049027b017b07",
  ],
];

test("reads the values Deno wrote", () => {
  for (const [json, hex] of FROM_DENO) {
    expect(decodeV8(Buffer.from(hex, "hex")), json).toStrictEqual(
      JSON.parse(json),
    );
  }
});

test("writes the same bytes as Deno", () => {
  for (const [json, hex] of FROM_DENO) {
    // 小数の混じる数値配列では V8 が整数も倍精度で書くが、値は同じ。
    if (json === "[1.5,2]") continue;
    expect(Buffer.from(encodeV8(JSON.parse(json))).toString("hex"), json).toBe(
      hex,
    );
  }
});

test("reads a key list that Deno read, pushed to and wrote back", () => {
  const hex = "ff0f610249002202743149026304e5652c67400202";
  expect(decodeV8(Buffer.from(hex, "hex"))).toEqual(["t1", "日本"]);
});

test("round-trips long strings and arrays", () => {
  for (const value of [
    "a".repeat(127),
    "a".repeat(128),
    "あ".repeat(63),
    "あ".repeat(64),
    "あ".repeat(20_000),
    Array.from({ length: 1000 }, (_, i) => `key-${i}`),
  ]) {
    expect(decodeV8(encodeV8(value))).toEqual(value);
  }
});

test("rejects broken or unsupported data", () => {
  for (const hex of [
    "",
    "0f30",
    "ff1030",
    "ff0f",
    "ff0f2205",
    "ff0f3030",
    "ff0f44",
  ]) {
    expect(() => decodeV8(Buffer.from(hex, "hex")), hex).toThrow();
  }
  expect(() => encodeV8(undefined)).toThrow();
});
