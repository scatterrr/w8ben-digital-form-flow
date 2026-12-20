# Digital Form Fill & Sign Flow (W-8BEN pattern)

In-website PDF form filling and signing for regulated client forms — the W-8BEN pattern: guided web form -> validated data -> filled official PDF -> e-signature -> audit trail -> back-office review queue.

Public, synthetic-data version of a client onboarding workflow I built professionally for a securities firm serving thousands of clients. No employer code or client data included.

## Why not just let clients download the PDF?

Because they fill it wrong. Wrong tax-ID format, missing treaty article, unsigned, undated — every error is a manual back-office chase and a delayed account. A guided flow validates at entry, pre-fills what the firm already knows, and produces a correctly completed, signed PDF every time.

## Flow

```
client opens form link (authenticated session)
  -> guided steps with per-field validation (formats, required logic, treaty-country rules)
  -> pre-filled from existing client record where permitted
  -> review screen: exactly what will be printed on the PDF
  -> draw/type signature + explicit consent checkbox (timestamp, IP, user agent captured)
  -> server fills the official PDF template fields, flattens, hashes (SHA-256)
  -> signed PDF + audit record to document store; status -> back-office review queue
  -> client gets a copy; expiry tracking schedules re-collection before the form lapses
```

## Key design points

- **Validation mirrors the form's rules**, not generic "required field" checks: e.g. foreign TIN vs date-of-birth alternative, treaty claim requires country + article + rate, capacity-to-sign declaration for entities.
- **The PDF is the legal artifact.** The web form is an input method; what compliance reviews and archives is the filled, signed, flattened PDF plus its hash and audit metadata.
- **Expiry is a first-class state.** W-8BEN forms expire (generally end of the third calendar year after signing). The system tracks expiry per client and triggers re-collection before withholding status breaks.
- **No silent edits.** Any change after signing creates a new signed version; previous versions are retained.

## Stack

React + TypeScript front end, Node.js/TypeScript API, MariaDB, PDF form filling server-side. This repo documents the architecture and validation rules; see `docs/validation-rules.md`.

## Disclaimer

Demonstration of an engineering pattern with synthetic data. Not tax advice; form rules summarised from the public IRS W-8BEN instructions.
