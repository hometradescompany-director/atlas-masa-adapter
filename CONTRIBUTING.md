# Contributing

Contributions should preserve the provider-neutral boundary and remain safe to run offline.

## Before submitting

1. Install the pinned development dependency with `npm ci`.
2. Run `npm run typecheck`, `npm test`, `npm run build`, and `npm run example`. When available, also run `bun examples/offline.ts`.
3. Keep fixtures deterministic and tests independent of provider credentials, external services, staking, wallets, or paid resources.
4. Update the README and security guidance when changing authority, transport, provenance, attribution, or receipt behavior.

## Design requirements

- Do not add a proprietary-kernel import or copy upstream implementation code.
- Add capabilities explicitly and keep them read-only unless a separately reviewed change authorizes otherwise.
- Fail closed when capability, destination, consent, or authority is missing or ambiguous.
- Never log credentials, request payloads, or untrusted upstream error text.
- Keep any future network transport opt-in, cancellable, time-bounded, destination-restricted, and independently tested. Honor the `maxResponseBytes` transport limit before buffering a response. A mock test is not evidence of live interoperability.
