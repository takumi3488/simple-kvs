FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json app.ts serve.ts v8.ts ./
RUN bun compile --outfile /out/simple-kvs ./serve.ts && mkdir /out/app

FROM gcr.io/distroless/cc-debian13@sha256:d3060f1f46d2e4b2e11b5dfc1244df4402ec9f3e3cc2ecca5eae6bd1ee76890a
COPY --from=build /out/simple-kvs /usr/local/bin/simple-kvs
# Same uid as the previous Deno image: it owns the existing database files
COPY --from=build --chown=1000:1000 /out/app /app
WORKDIR /app
USER 1000:1000
EXPOSE 8000
ENTRYPOINT ["simple-kvs"]
