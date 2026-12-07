# Atlas Masa Adapter

**Version 0.1.0 · Apache-2.0 · Bun / TypeScript**

Provider-neutral, read-only contracts for integrating oracle/data providers. This package is offline-first: it includes an in-memory mock transport and a live-transport interface, but **no built-in network client**. Live interoperability has not been independently tested and is not claimed.

## Safety and scope

- Every client requires an explicit authority: declared capabilities, request count, timeout, and maximum serialized request and response sizes.
- Capabilities are read-only. There are no staking, spending, wallet, signing, or credential-management operations.
- Live transport is disabled unless `allowLive: true`, an exact destination allow-list, and per-request transmission consent are provided. The library itself does not transmit data. A custom `LiveTransport` implementation is responsible for respecting the supplied abort signal, consent, and `maxResponseBytes` before materializing a response.
- Cancellation and timeouts bound the client wait and abort the supplied transport signal. They cannot guarantee that a remote operation already accepted by a custom transport has stopped.
- Errors use stable codes and omit raw transport messages, which could contain credentials.
- Receipts preserve request provenance and provider attribution. SHA-256 hashes let callers verify content integrity; they are not signatures or proof of a provider's identity or of remote execution.
- No proprietary Atlas kernel code is included or imported.

Capability identifiers (such as `social.search.read`) are provider-neutral policy labels, not claims that a provider implements a particular endpoint. A provider must declare each capability it supports, and a request is rejected unless both its authority and transport declaration include it.

## Offline example

Requirements: Bun and Node.js 22 or newer.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run example
```

See [`examples/offline.ts`](examples/offline.ts). It uses only an in-memory fixture and makes no network requests.

To implement a custom live transport, implement the exported `LiveTransport` interface and pass it to `ProviderClient` only after independently reviewing the destination and data handling. Do not send credentials or data without authorization. The safeguards cannot make an untrusted transport safe.

## Upstream review

Before implementation, the requested `FleurHuman/masa-oracle` and `hometradescompany-director/masa-oracle` snapshots were inspected. Both resolve to commit `e90264ae26d9388604223d690cf86418d5f9650f` and have identical repository file/blob listings; the API reviewed is the Go project at `masa-finance/masa-oracle`. Its `pkg/api/routes.go` registers HTTP routes under `/api/v1` (including read endpoints such as `/data/twitter/tweets/recent`, `/data/web`, and `/health`); `pkg/api/handlers_data.go` describes the request bodies and worker response behavior. It also uses libp2p protocols, so these HTTP routes do not establish compatibility with its peer protocol.

The upstream snapshot's `LICENSE` is MIT, Copyright © 2024 Masa Finance. Its authentication model depends on node-specific configuration. This adapter does not implement that authentication or assume it can safely obtain/use an upstream credential. See [`NOTICE`](NOTICE) for source and license attribution. No upstream source code is copied into this repository.

## Development

- `npm run typecheck` — strict TypeScript check
- `npm run build` — compile declarations and JavaScript into ignored `dist/`
- `npm test` — build and run offline Node tests
- `npm run example` — run the offline example with Node.js
- `bun examples/offline.ts` — run the same example with Bun (after `npm run build`)

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).
