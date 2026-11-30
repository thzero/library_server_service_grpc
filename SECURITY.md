# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 0.19.x | Yes |
| Older | No |

Only the latest minor release receives security fixes. Upgrade before reporting.

## Reporting a vulnerability

Do not open a public issue for a security problem.

Report it privately through [GitHub security advisories](https://github.com/thzero/library_server_service_grpc/security/advisories/new). Include:

- the version of `@thzero/library_server_service_grpc` affected
- a description of the problem and its impact
- steps or code to reproduce it

You should get an acknowledgment within 7 days. Once a fix is released the advisory is published with credit to the reporter, unless you ask otherwise.

## Deployment notes

- Configure `grpc.auth.apiKey` on the server. With no key, every call is rejected. Setting `grpc.auth.required` to `false` disables the check; do that only on a trusted private network.
- Configure `grpc.tls` on the server. Without it the server refuses to start unless `grpc.insecure` is `true`, which belongs only behind a proxy that terminates TLS.
- Clients use TLS unless a backend sets `secure: false`.
- Treat `apiKey` values as secrets: keep them in environment variables or a secret store.
