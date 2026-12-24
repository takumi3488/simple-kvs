import { app } from "./app.ts";

const server = Bun.serve({
  hostname: "0.0.0.0",
  port: 8000,
  fetch: (request) => app.fetch(request),
});
console.log(`Listening on ${server.url}`);

// コンテナでは PID 1 で動くので、シグナルは自分で受け取らないと止まらない。
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await server.stop();
    process.exit();
  });
}
