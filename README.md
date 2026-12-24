# simple-kvs

Provides a simple KVS using SQLite and its HTTP endpoint.

## Usage

Start with Bun (`bun install --frozen-lockfile && bun run start`) or Docker. The
server listens on port 8000.

### `GET /{key}`

Returns status code 200 and value if key is in kvs, otherwise returns status
code 404

### `PUT /{key}`

Upserts the request body to the key. key can contain alphanumeric characters
(case-insensitive), periods, hyphens, and underscores.

When Content-Type is text/plain:

- If there is a request body, it is stored as a string.
- If there is no request body, an empty string is stored.

When Content-Type is application/json:

- If the request body can be interpreted as json, it is stored as json.
- Otherwise, the status code 400 is returned.

If the request is successful, status code 204 is returned.

### `DELETE /{key}`

Delete key in kvs.

## Environment variables

`KVS_PATH`: Specifies the path to the SQLite file. If you specify a string that
does not contain a slash and you run the server as a Docker container, KVS will
be created in `/data/${KVS_PATH}`. If not specified, data is kept in memory only
and lost on exit.

The file has the format of [Deno KV](https://docs.deno.com/deploy/kv/manual/):
files created by the earlier Deno-based versions work as they are.

`ENABLE_KEY_LIST`: If “true”, provides an endpoint to retrieve a list of keys.
Do not set this to “true” unless the number of keys is small, such as in the
case of a master key.

## Development

```sh
bun install --frozen-lockfile
bun run fmt --check
bun run lint
bun run check
bun run test
```

## Support

If you find simple-kvs useful, consider
[sponsoring takumi3488](https://github.com/sponsors/takumi3488) to support its
development and maintenance.
