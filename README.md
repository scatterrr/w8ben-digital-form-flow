# Digital Form Fill & Sign Flow (W-8BEN pattern)

[![CI](https://github.com/scatterrr/w8ben-digital-form-flow/actions/workflows/ci.yml/badge.svg)](https://github.com/scatterrr/w8ben-digital-form-flow/actions/workflows/ci.yml)

In-website PDF form filling and signing for regulated client forms — the W-8BEN pattern: guided web form -> validated data -> filled official PDF -> e-signature -> audit trail -> back-office review queue.

Public, synthetic-data version of a client onboarding workflow I built professionally for a securities firm serving thousands of clients. No employer code or client data included.

## Why not just let clients download the PDF?

Because they fill it wrong. Wrong tax-ID format, missing treaty article, unsigned, undated — every error is a manual back-office chase and a delayed account. A guided flow validates at entry, pre-fills what the firm already knows, and produces a correctly completed, signed PDF every time.

## Flow

```mermaid
flowchart TD
    A[Client opens form<br/>authenticated session] --> B[Guided steps<br/>per-field validation, pre-fill]
    B --> C[Review screen<br/>exactly what prints on the PDF]
    C --> D[Signature + consent<br/>timestamp · IP · user agent]
    D --> E[Server fills official PDF<br/>flatten + SHA-256 hash]
    E --> F[Audit hash chain<br/>signed event binds PDF hash]
    F --> G[Back-office review queue<br/>accept / reject with reason]
    G --> H[Expiry tracking<br/>re-collect before 3-year lapse]
```

This repo contains the runnable core of that flow in TypeScript:
form validation (`src/w8ben.ts`), the tamper-evident audit hash chain
(`src/audit.ts`), and expiry / re-collection logic — all pure,
dependency-free and unit-tested. The React front end and PDF filling are
described architecturally; the rules they must enforce are implemented
and tested here.

## Key design points

- **Validation mirrors the form's rules**, not generic "required field" checks: e.g. foreign TIN vs date-of-birth alternative, treaty claim requires country + article + rate, capacity-to-sign declaration for entities.
- **The PDF is the legal artifact.** The web form is an input method; what compliance reviews and archives is the filled, signed, flattened PDF plus its hash and audit metadata.
- **Expiry is a first-class state.** W-8BEN forms expire (generally end of the third calendar year after signing). The system tracks expiry per client and triggers re-collection before withholding status breaks.
- **No silent edits.** Any change after signing creates a new signed version; previous versions are retained.

## Quick start

Zero dependencies — Node ≥ 22.18 runs the TypeScript directly
(native type-stripping) and tests use the built-in test runner.

```bash
npm test        # 14 tests: validation, TIN formats, expiry, hash chain
npm run demo    # offline end-to-end demo on synthetic data
```

Sample demo output:

```
Validation: PASS (no errors)
Audit chain: 3 entries, verifyChain -> { valid: true }
Expiry: { expiresOn: '2029-12-31', daysRemaining: 1107, status: 'valid' }
Re-collection worklist (as of 2026-12-20):
  C003: expired, expires 2025-12-31 (-354 days)
  C002: expiring_soon, expires 2026-12-31 (11 days)
```

What's implemented:

- **Validation** (`src/w8ben.ts`) — required fields, non-US citizenship
  (wrong-form guard), P.O. box / in-care-of rejection, foreign TIN format
  with date-of-birth alternative, US TIN format, all-or-nothing treaty
  claim with 0–30% rate, signature date sanity, entity capacity. Returns
  *all* errors at once so the UI can highlight every field in one pass.
- **Expiry** — 31 Dec of the third calendar year after signing;
  `assessExpiry` classifies valid / expiring-soon / expired and
  `recollectionWorklist` produces the most-urgent-first operations list.
- **Audit hash chain** (`src/audit.ts`) — each lifecycle event's SHA-256
  covers the previous hash plus canonicalised content; modifying,
  deleting or reordering history is detected by `verifyChain`. The signed
  PDF's hash is bound into the `signed` event.

## Stack

Production pattern: React + TypeScript front end, Node.js/TypeScript API,
MariaDB, PDF form filling server-side. This repo: TypeScript, Node ≥ 22.18,
built-in `node:test`, GitHub Actions CI, no dependencies. Validation rules
are summarised in `docs/validation-rules.md`.

## Disclaimer

Demonstration of an engineering pattern with synthetic data. Not tax advice; form rules summarised from the public IRS W-8BEN instructions.
