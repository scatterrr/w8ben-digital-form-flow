/**
 * Tamper-evident audit hash chain.
 *
 * Every lifecycle event (form started, signed, PDF hashed, reviewed,
 * accepted/rejected, expired) is appended as an entry whose SHA-256 hash
 * covers the previous entry's hash plus this entry's canonical content.
 * Editing, deleting or reordering any historical entry breaks every hash
 * after it, which `verifyChain` detects. The signed PDF's own SHA-256 is
 * recorded in the `signed` event payload, binding the legal artifact to
 * the chain.
 */
import { createHash } from "node:crypto";

export interface AuditEvent {
  type: string; // e.g. "started" | "signed" | "under_review" | "accepted"
  actor: string; // client id, reviewer id, or "system"
  timestamp: string; // ISO 8601
  payload: Record<string, unknown>; // e.g. { pdfSha256, ip, userAgent }
}

export interface AuditEntry extends AuditEvent {
  seq: number;
  prevHash: string;
  hash: string;
}

export const GENESIS_HASH = "0".repeat(64);

/** Deterministic JSON: object keys sorted recursively. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(",")}}`;
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

function entryHash(entry: Omit<AuditEntry, "hash">): string {
  return sha256Hex(canonicalJson(entry));
}

/** Append an event, returning a new chain (the input is not mutated). */
export function appendEvent(chain: AuditEntry[], event: AuditEvent): AuditEntry[] {
  const prev = chain[chain.length - 1];
  const draft: Omit<AuditEntry, "hash"> = {
    ...event,
    seq: chain.length,
    prevHash: prev ? prev.hash : GENESIS_HASH,
  };
  return [...chain, { ...draft, hash: entryHash(draft) }];
}

export interface ChainVerification {
  valid: boolean;
  /** Index of the first broken entry, when invalid. */
  brokenAt?: number;
  reason?: string;
}

/** Recompute every hash and link; report the first break, if any. */
export function verifyChain(chain: AuditEntry[]): ChainVerification {
  for (let i = 0; i < chain.length; i++) {
    const { hash, ...rest } = chain[i];
    if (rest.seq !== i) return { valid: false, brokenAt: i, reason: "sequence mismatch" };
    const expectedPrev = i === 0 ? GENESIS_HASH : chain[i - 1].hash;
    if (rest.prevHash !== expectedPrev) {
      return { valid: false, brokenAt: i, reason: "prevHash link broken" };
    }
    if (entryHash(rest) !== hash) {
      return { valid: false, brokenAt: i, reason: "hash mismatch (entry was modified)" };
    }
  }
  return { valid: true };
}
