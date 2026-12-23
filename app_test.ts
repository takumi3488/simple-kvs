import { expect, test } from "bun:test";
import { app } from "./app.ts";

test("store text", async () => {
  const { status } = await app.request("/testKey", {
    method: "PUT",
    headers: {
      "content-type": "text/plain",
    },
    body: "stored text",
  });
  expect(status).toBe(204);
  const value = await (await app.request("/testKey")).text();
  expect(value).toBe("stored text");
  const keys = (await (await app.request("/")).json()) as string[];
  expect(keys.includes("testKey")).toBe(true);
  await app.request("/testKey", { method: "DELETE" });
  const keys2 = (await (await app.request("/")).json()) as string[];
  expect(keys2.includes("testKey")).toBe(false);
  const { status: status2 } = await app.request("/testKey");
  expect(status2).toBe(404);
});

test("store json", async () => {
  const { status } = await app.request("/testKey", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({ a: 1 }),
  });
  expect(status).toBe(204);
  const value = (await (await app.request("/testKey")).json()) as { a: number };
  expect(value["a"]).toBe(1);
});

test("store invalid json", async () => {
  const { status } = await app.request("/testKey", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
    },
    body: "invalid json",
  });
  expect(status).toBe(400);
});

test("store invalid content type", async () => {
  const { status } = await app.request("/testKey", {
    method: "PUT",
    headers: {
      "content-type": "application/xml",
    },
    body: "stored text",
  });
  expect(status).toBe(400);
});
