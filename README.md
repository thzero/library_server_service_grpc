![GitHub package.json version](https://img.shields.io/github/package-json/v/thzero/library_server_service_grpc)
![David](https://img.shields.io/david/thzero/library_server_service_grpc)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

# library_server_service_grpc

gRPC client and server bases for [@thzero/library_server](https://github.com/thzero/library_server), built on [@grpc/grpc-js](https://github.com/grpc/grpc-node).

For service-to-service calls inside a deployment, alongside the REST communication service used for outward-facing traffic. Host resolution goes through the framework's service discovery when it is configured, and falls back to a configured base url when it is not.

## Requirements

### NodeJs

[NodeJs](https://nodejs.org) version 22+

### Installation

[![NPM](https://nodei.co/npm/@thzero/library_server_service_grpc.png?compact=true)](https://npmjs.org/package/@thzero/library_server_service_grpc)

```
npm install @thzero/library_server_service_grpc
```

#### Peer dependencies

* `@thzero/library_common`
* `@thzero/library_common_service`
* `@thzero/library_server`

## What it provides

### `client.js` — `BaseClientGrpcService`

| Method | Purpose |
|---|---|
| `_execute(correlationId, func, client, request, host)` | Calls a generated stub method as a promise, attaching the correlationId as gRPC metadata, and `host.apiKey` as `authorization` metadata when the host has one. |
| `_host(correlationId, key, opts)` | Resolves the host for a backend. |
| `_hostFromConfig(correlationId, host, key, opts)` | Resolves from config, consulting service discovery when enabled. Discovered hosts are cached per key. |
| `_hostFromResource(correlationId, host, resource, opts)` | Builds `address:port` from a discovery resource, assembling a DNS name from `label`, `namespace` and `local` when present. |
| `_credentials(host)` | Returns the channel credentials: TLS unless `host.secure` is `false`. `host.ca` (PEM) overrides the system root certificates. |

`_host` takes the url straight from `opts` when one is supplied, prefers `opts.resource` over it, and only falls back to config when `opts` is absent entirely. Note that `opts` carrying neither a resource nor a url yields an empty host rather than the config fallback.

Every call sends `correlationId` as metadata, so a request can be traced across service boundaries the same way it is over HTTP.

### `server.js` — `BaseServerGrpcService`

| Method | Purpose |
|---|---|
| `_initServices(grpc)` | **Override this.** Add your generated service implementations to the server. |
| `_start(correlationId)` | Binds to `0.0.0.0:<grpc.port>` and starts. Called during `init`. |
| `_correlationId(call)` | Reads the correlationId from the call metadata. |
| `_authenticate(call)` | Checks the `authorization` metadata against `grpc.auth.apiKey` and returns the correlationId. Throws with code `UNAUTHENTICATED` otherwise. |
| `_authenticateValidate(correlationId, authorization, call)` | The check itself. Override it to authenticate some other way. |
| `_handleError(correlationId, err, callback)` | Turns an error into the `{ code, message }` shape a gRPC callback expects. An error with a numeric gRPC status `code` keeps it, with `name` and `message` combined. Any other error is logged, and the caller gets `INTERNAL` with `Internal error.` so internal details stay on the server. |

The key is compared in constant time, and an optional `Bearer ` prefix is accepted. With no key configured every call is rejected, unless `grpc.auth.required` is explicitly `false`.

## Configuration

### Server

```json
{
    "app": {
        "grpc": {
            "port": 50051,
            "host": "0.0.0.0",
            "auth": {
                "apiKey": "<key>"
            },
            "tls": {
                "key": "/path/to/server.key",
                "cert": "/path/to/server.crt",
                "ca": "/path/to/ca.crt",
                "clientCertificateRequired": false
            }
        }
    }
}
```

A missing `grpc` block or `grpc.port` fails at boot.

* **`host`**: the address to bind. Defaults to `0.0.0.0`.
* **`auth.apiKey`**: the key callers must send. A list is accepted, so a key can be rotated without downtime. Set `auth.required` to `false` to allow unauthenticated calls.
* **`tls`**: `key` and `cert` are required. Each of `key`, `cert` and `ca` is a file path or a PEM string. With `ca` set, `clientCertificateRequired` turns on mutual TLS.
* **`secure`**: without `tls`, the server refuses to start unless `secure` is `false`. Use that only on a trusted network or behind a proxy that terminates TLS. Setting both `tls` and `secure: false` fails at startup. The same value is advertised to service discovery, so discovered clients dial the way the server listens.

### Client

Per-backend, read through `_config.getBackend(correlationId, key)`:

```json
{
    "app": {
        "backend": {
            "<key>": {
                "baseUrl": "service-host:50051",
                "apiKey": "<key>",
                "secure": true,
                "discoverable": {
                    "name": "<discovery service name>",
                    "enabled": true
                }
            }
        }
    }
}
```

* **`baseUrl`** — used directly when discovery is off or unavailable.
* **`apiKey`**: sent as `authorization` metadata by `_execute` when the host is passed to it.
* **`secure`**: TLS unless this is `false`. A discovered resource is secure unless its `grpc.secure` is `false`.
* **`discoverable`** — omit it to skip discovery entirely. With it present, discovery is used only when a `SERVICE_DISCOVERY_RESOURCES` service is registered **and** `discoverable.enabled` is not `false`.
* **`discoverable.name`** — the name looked up in discovery. Required once discovery is active.

## Wiring it up

```js
import BaseClientGrpcService from '@thzero/library_server_service_grpc/client.js';

class InventoryClientService extends BaseClientGrpcService {
    async fetch(correlationId, id) {
        const host = await this._host(correlationId, 'inventory');
        const client = new InventoryClient(host.url, this._credentials(host));
        return await this._execute(correlationId, client.fetch, client, { id }, host);
    }
}
```

Register client and server services with the injector from `_initServices` in your `BootMain` derived class, or from a boot plugin's `initServices`. The client resolves `SERVICE_DISCOVERY_RESOURCES` during `init`, which may legitimately be absent.

## Development

```
npm run lint       # eslint .
npm run lint:fix   # eslint . --fix
npm test           # node --test "test/*.test.js"
```
