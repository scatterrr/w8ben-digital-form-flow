/**
 * Offline demo: validate the synthetic sample form, record its lifecycle in
 * the audit hash chain, and show expiry tracking. No network, no real data.
 * Run: npm run demo
 */
import { readFileSync } from "node:fs";
import { appendEvent, sha256Hex, verifyChain, type AuditEntry } from "./audit.ts";
import { assessExpiry, recollectionWorklist, validateW8Ben, type W8BenForm } from "./w8ben.ts";

const form = JSON.parse(
  readFileSync(new URL("../examples/sample-form.json", import.meta.url), "utf8"),
) as W8BenForm;

const errors = validateW8Ben(form);
console.log("Validation:", errors.length === 0 ? "PASS (no errors)" : errors);

let chain: AuditEntry[] = [];
chain = appendEvent(chain, { type: "started", actor: "client:C001", timestamp: "2026-12-20T10:00:00Z", payload: {} });
chain = appendEvent(chain, {
  type: "signed",
  actor: "client:C001",
  timestamp: "2026-12-20T10:05:00Z",
  payload: { pdfSha256: sha256Hex("synthetic-signed-pdf"), ip: "203.0.113.10" },
});
chain = appendEvent(chain, { type: "accepted", actor: "reviewer:R01", timestamp: "2026-12-21T09:00:00Z", payload: {} });
console.log(`Audit chain: ${chain.length} entries, verifyChain ->`, verifyChain(chain));

console.log("Expiry:", assessExpiry(form.signatureDate, new Date("2026-12-20T00:00:00Z")));

const worklist = recollectionWorklist(
  [
    { clientId: "C001", signatureDate: form.signatureDate },
    { clientId: "C002", signatureDate: "2023-06-15" },
    { clientId: "C003", signatureDate: "2022-06-15" },
  ],
  new Date("2026-12-20T00:00:00Z"),
);
console.log("Re-collection worklist (as of 2026-12-20):");
for (const item of worklist) {
  console.log(`  ${item.clientId}: ${item.status}, expires ${item.expiresOn} (${item.daysRemaining} days)`);
}
