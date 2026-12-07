# Security policy

## Scope and limitations

This project provides provider-neutral interfaces and an offline mock. It has no built-in live transport, credential handling, staking, signing, or spending support. A caller-supplied `LiveTransport` can transmit data; the caller is responsible for implementing its protocol correctly, obtaining authorization, respecting destination restrictions and abort signals, enforcing `maxResponseBytes` before buffering a response, and protecting any credentials it independently uses.

Client-side timeouts stop waiting and abort the transport signal, but cannot undo work already accepted by a remote service. Execution receipts are locally generated SHA-256 integrity records; they do not authenticate a provider or prove that remote work occurred.

## Reporting a vulnerability

Please report security issues through the repository's private vulnerability reporting feature when available. Include affected versions, impact, and a minimal reproduction without real credentials or personal data. Do not publish secrets or exploitable details in a public issue.

## Safety invariants

- No live transport is enabled by default.
- No implicit staking, spending, credential acquisition, or data transmission.
- Unsupported capabilities and ambiguous authority are rejected.
- Transport error details are not surfaced in structured errors.
