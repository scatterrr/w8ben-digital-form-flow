import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assessExpiry,
  expiryDate,
  isValidForeignTin,
  isValidUsTin,
  recollectionWorklist,
  validateW8Ben,
  type W8BenForm,
} from "../src/w8ben.ts";
import { appendEvent, sha256Hex, verifyChain, type AuditEntry } from "../src/audit.ts";

const TODAY = new Date("2026-12-20T00:00:00Z");

const VALID: W8BenForm = {
  fullName: "Chan Tai Man",
  countryOfCitizenship: "HK",
  permanentResidenceAddress: {
    line1: "Flat A, 12 Example Street",
    city: "Hong Kong",
    country: "HK",
  },
  foreignTin: "A1234567",
  signatureName: "Chan Tai Man",
  signatureDate: "2026-12-20",
};

const codes = (form: W8BenForm) => validateW8Ben(form, TODAY).map((e) => `${e.field}:${e.code}`);

describe("validateW8Ben", () => {
  it("accepts a complete valid form", () => {
    assert.deepEqual(validateW8Ben(VALID, TODAY), []);
  });

  it("rejects US persons (wrong form)", () => {
    assert.ok(codes({ ...VALID, countryOfCitizenship: "US" }).includes("countryOfCitizenship:wrong_form"));
  });

  it("rejects P.O. box and in-care-of permanent residence", () => {
    const poBox = { ...VALID, permanentResidenceAddress: { ...VALID.permanentResidenceAddress, line1: "P.O. Box 123" } };
    assert.ok(codes(poBox).includes("permanentResidenceAddress.line1:po_box"));
    const careOf = { ...VALID, permanentResidenceAddress: { ...VALID.permanentResidenceAddress, line1: "c/o Example Ltd" } };
    assert.ok(codes(careOf).includes("permanentResidenceAddress.line1:in_care_of"));
  });

  it("requires FTIN or the date-of-birth alternative", () => {
    const { foreignTin: _drop, ...noTin } = VALID;
    assert.ok(codes(noTin).includes("foreignTin:required"));
    assert.deepEqual(validateW8Ben({ ...noTin, dateOfBirth: "1990-05-01" }, TODAY), []);
    assert.ok(codes({ ...noTin, dateOfBirth: "2030-01-01" }).includes("dateOfBirth:range"));
  });

  it("format-checks foreign and US TINs", () => {
    assert.equal(isValidForeignTin("A1234567"), true);
    assert.equal(isValidForeignTin("ab-123 456"), true);
    assert.equal(isValidForeignTin("00000000"), false);
    assert.equal(isValidForeignTin("12"), false);
    assert.equal(isValidForeignTin("not a tin!!"), false);
    assert.equal(isValidUsTin("123-45-6789"), true);
    assert.equal(isValidUsTin("12345678"), false);
    assert.ok(codes({ ...VALID, foreignTin: "00000000" }).includes("foreignTin:format"));
  });

  it("treaty claim is all-or-nothing with a sane rate", () => {
    const partial = { ...VALID, treatyClaim: { country: "HK", article: "", withholdingRatePercent: 15, incomeType: "dividends" } };
    assert.ok(codes(partial).includes("treatyClaim.article:required"));
    const badRate = { ...VALID, treatyClaim: { country: "HK", article: "Article 10", withholdingRatePercent: 45, incomeType: "dividends" } };
    assert.ok(codes(badRate).includes("treatyClaim.withholdingRatePercent:range"));
    const good = { ...VALID, treatyClaim: { country: "HK", article: "Article 10", withholdingRatePercent: 15, incomeType: "dividends" } };
    assert.deepEqual(validateW8Ben(good, TODAY), []);
  });

  it("requires signature, a real non-future date, and capacity for entities", () => {
    assert.ok(codes({ ...VALID, signatureName: " " }).includes("signatureName:required"));
    assert.ok(codes({ ...VALID, signatureDate: "2027-02-31" }).includes("signatureDate:format"));
    assert.ok(codes({ ...VALID, signatureDate: "2027-01-01" }).includes("signatureDate:range"));
    assert.ok(codes({ ...VALID, signingForEntity: true }).includes("capacity:required"));
    assert.deepEqual(validateW8Ben({ ...VALID, signingForEntity: true, capacity: "Director" }, TODAY), []);
  });

  it("reports all errors at once, not just the first", () => {
    const errors = validateW8Ben({ ...VALID, fullName: "", countryOfCitizenship: "US", signatureName: "" }, TODAY);
    assert.equal(errors.length, 3);
  });
});

describe("expiry (3-calendar-year rule)", () => {
  it("expires 31 Dec of the third year after signing", () => {
    assert.equal(expiryDate("2026-01-01"), "2029-12-31");
    assert.equal(expiryDate("2026-12-20"), "2029-12-31");
    assert.equal(expiryDate("2023-06-15"), "2026-12-31");
  });

  it("classifies valid / expiring soon / expired", () => {
    assert.equal(assessExpiry("2026-12-20", TODAY).status, "valid");
    const soon = assessExpiry("2023-06-15", TODAY); // expires 2026-12-31
    assert.equal(soon.status, "expiring_soon");
    assert.equal(soon.daysRemaining, 11);
    const gone = assessExpiry("2022-06-15", TODAY);
    assert.equal(gone.status, "expired");
    assert.ok(gone.daysRemaining < 0);
  });

  it("builds a most-urgent-first re-collection worklist", () => {
    const list = recollectionWorklist(
      [
        { clientId: "C-fine", signatureDate: "2026-12-01" },
        { clientId: "C-soon", signatureDate: "2023-06-15" },
        { clientId: "C-expired", signatureDate: "2022-06-15" },
      ],
      TODAY,
    );
    assert.deepEqual(list.map((f) => f.clientId), ["C-expired", "C-soon"]);
  });
});

describe("audit hash chain", () => {
  const build = (): AuditEntry[] => {
    let chain: AuditEntry[] = [];
    chain = appendEvent(chain, { type: "started", actor: "client:C001", timestamp: "2026-12-20T10:00:00Z", payload: {} });
    chain = appendEvent(chain, {
      type: "signed",
      actor: "client:C001",
      timestamp: "2026-12-20T10:05:00Z",
      payload: { pdfSha256: sha256Hex("synthetic-pdf-bytes"), ip: "203.0.113.10" },
    });
    chain = appendEvent(chain, { type: "accepted", actor: "reviewer:R01", timestamp: "2026-12-21T09:00:00Z", payload: {} });
    return chain;
  };

  it("verifies an untouched chain and does not mutate on append", () => {
    const chain = build();
    assert.equal(chain.length, 3);
    assert.deepEqual(verifyChain(chain), { valid: true });
    const longer = appendEvent(chain, { type: "expired", actor: "system", timestamp: "2029-12-31T00:00:00Z", payload: {} });
    assert.equal(chain.length, 3);
    assert.equal(longer.length, 4);
  });

  it("detects a modified historical entry", () => {
    const chain = build();
    const tampered = chain.map((e, i) =>
      i === 1 ? { ...e, payload: { ...e.payload, pdfSha256: sha256Hex("swapped-pdf") } } : e,
    );
    const result = verifyChain(tampered);
    assert.equal(result.valid, false);
    assert.equal(result.brokenAt, 1);
  });

  it("detects deletion / reordering", () => {
    const chain = build();
    assert.equal(verifyChain([chain[0], chain[2]]).valid, false);
    assert.equal(verifyChain([chain[1], chain[0], chain[2]]).valid, false);
  });
});
