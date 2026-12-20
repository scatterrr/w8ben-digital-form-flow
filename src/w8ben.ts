/**
 * W-8BEN validation, expiry and re-collection logic.
 *
 * Rules mirror the public IRS W-8BEN instructions (see
 * docs/validation-rules.md). This module is the server-side gate: the web
 * form validates for UX, but nothing is signed or accepted unless it passes
 * here. Pure functions, no I/O, so every rule is unit-testable.
 *
 * Synthetic-data demonstration of a regulated-form pattern. Not tax advice.
 */

export interface Address {
  line1: string;
  city: string;
  postalCode?: string;
  country: string; // ISO 3166-1 alpha-2
}

export interface TreatyClaim {
  country: string; // ISO alpha-2, must be a treaty country
  article: string; // e.g. "Article 10"
  withholdingRatePercent: number; // 0–30
  incomeType: string; // e.g. "dividends"
}

export interface W8BenForm {
  /** Part I — identification of beneficial owner */
  fullName: string;
  countryOfCitizenship: string; // ISO alpha-2, must not be "US"
  permanentResidenceAddress: Address;
  mailingAddress?: Address;
  /** Foreign tax identifying number. Required unless a DOB alternative applies. */
  foreignTin?: string;
  /** Alternative where FTIN is not required/available for the jurisdiction. */
  dateOfBirth?: string; // YYYY-MM-DD
  /** Optional US TIN (SSN/ITIN), format-checked if present. */
  usTin?: string;
  /** Part II — optional treaty claim; all-or-nothing. */
  treatyClaim?: TreatyClaim;
  /** Part III — certification */
  signatureName: string;
  signatureDate: string; // YYYY-MM-DD
  /** Required when signing on behalf of another person/entity. */
  capacity?: string;
  signingForEntity?: boolean;
}

export interface ValidationError {
  field: string;
  code: string;
  message: string;
}

const ISO_ALPHA2 = /^[A-Z]{2}$/;
const PO_BOX = /\b(p\.?\s?o\.?\s?box|post\s?office\s?box)\b/i;
const IN_CARE_OF = /^\s*(c\/o|in care of)\b/i;

/** Normalise a TIN for format checking: drop spaces and hyphens, upper-case. */
export function normaliseTin(tin: string): string {
  return tin.replace(/[\s-]/g, "").toUpperCase();
}

/**
 * Foreign TIN format check. FTIN formats differ per jurisdiction, so this
 * enforces the common denominator that catches real back-office rejections:
 * 5–20 alphanumeric characters after normalisation, not all the same
 * character, and not an obvious placeholder.
 */
export function isValidForeignTin(tin: string): boolean {
  const t = normaliseTin(tin);
  if (!/^[A-Z0-9]{5,20}$/.test(t)) return false;
  if (/^(.)\1+$/.test(t)) return false; // 00000000, XXXXXXXX …
  if (["123456789", "ABCDEFGHI"].includes(t)) return false;
  return true;
}

/** US TIN: 9 digits, optionally hyphenated 3-2-4 (SSN) or 3-2-4 (ITIN). */
export function isValidUsTin(tin: string): boolean {
  return /^\d{9}$/.test(normaliseTin(tin));
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  // Reject overflow dates like 2027-02-31 that Date would roll forward.
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value
    ? null
    : d;
}

/**
 * Validate a completed form. Returns every error found (not just the first)
 * so the guided flow can highlight all fields in one pass.
 * `today` is injectable for deterministic tests.
 */
export function validateW8Ben(
  form: W8BenForm,
  today: Date = new Date(),
): ValidationError[] {
  const errors: ValidationError[] = [];
  const err = (field: string, code: string, message: string) =>
    errors.push({ field, code, message });

  // Part I
  if (!form.fullName?.trim()) err("fullName", "required", "Name is required");

  const citizenship = form.countryOfCitizenship?.trim().toUpperCase() ?? "";
  if (!ISO_ALPHA2.test(citizenship)) {
    err("countryOfCitizenship", "format", "Country of citizenship must be an ISO alpha-2 code");
  } else if (citizenship === "US") {
    err("countryOfCitizenship", "wrong_form", "US persons use Form W-9, not W-8BEN");
  }

  const addr = form.permanentResidenceAddress;
  if (!addr?.line1?.trim() || !addr?.city?.trim() || !addr?.country?.trim()) {
    err("permanentResidenceAddress", "required", "Permanent residence address (line, city, country) is required");
  } else {
    if (!ISO_ALPHA2.test(addr.country.trim().toUpperCase())) {
      err("permanentResidenceAddress.country", "format", "Address country must be an ISO alpha-2 code");
    }
    if (PO_BOX.test(addr.line1)) {
      err("permanentResidenceAddress.line1", "po_box", "Permanent residence cannot be a P.O. box");
    }
    if (IN_CARE_OF.test(addr.line1)) {
      err("permanentResidenceAddress.line1", "in_care_of", "Permanent residence cannot be an in-care-of address alone");
    }
  }

  // FTIN, or date-of-birth alternative where permitted.
  if (form.foreignTin?.trim()) {
    if (!isValidForeignTin(form.foreignTin)) {
      err("foreignTin", "format", "Foreign tax ID format is invalid");
    }
  } else if (form.dateOfBirth?.trim()) {
    const dob = parseDate(form.dateOfBirth);
    if (!dob) {
      err("dateOfBirth", "format", "Date of birth must be a valid YYYY-MM-DD date");
    } else if (dob >= today) {
      err("dateOfBirth", "range", "Date of birth must be in the past");
    }
  } else {
    err("foreignTin", "required", "Foreign tax ID is required (or date of birth where that alternative applies)");
  }

  if (form.usTin?.trim() && !isValidUsTin(form.usTin)) {
    err("usTin", "format", "US TIN must be 9 digits");
  }

  // Part II — treaty claim is all-or-nothing.
  if (form.treatyClaim) {
    const t = form.treatyClaim;
    if (!ISO_ALPHA2.test(t.country?.trim().toUpperCase() ?? "")) {
      err("treatyClaim.country", "required", "Treaty claim requires a treaty country");
    }
    if (!t.article?.trim()) {
      err("treatyClaim.article", "required", "Treaty claim requires the treaty article");
    }
    if (!t.incomeType?.trim()) {
      err("treatyClaim.incomeType", "required", "Treaty claim requires the income type");
    }
    if (
      typeof t.withholdingRatePercent !== "number" ||
      Number.isNaN(t.withholdingRatePercent) ||
      t.withholdingRatePercent < 0 ||
      t.withholdingRatePercent > 30
    ) {
      err("treatyClaim.withholdingRatePercent", "range", "Withholding rate must be between 0 and 30 percent");
    }
  }

  // Part III — certification.
  if (!form.signatureName?.trim()) {
    err("signatureName", "required", "Signature is required");
  }
  const signed = form.signatureDate ? parseDate(form.signatureDate) : null;
  if (!signed) {
    err("signatureDate", "format", "Signature date must be a valid YYYY-MM-DD date");
  } else if (signed > today) {
    err("signatureDate", "range", "Signature date cannot be in the future");
  }
  if (form.signingForEntity && !form.capacity?.trim()) {
    err("capacity", "required", "Capacity is required when signing for an entity");
  }

  return errors;
}

/**
 * W-8BEN expiry: valid through 31 December of the third calendar year
 * after the signature year (absent a change in circumstances).
 * Signed any time in 2026 → expires 2029-12-31.
 */
export function expiryDate(signatureDate: string): string {
  const signed = parseDate(signatureDate);
  if (!signed) throw new Error(`Invalid signature date: ${signatureDate}`);
  return `${signed.getUTCFullYear() + 3}-12-31`;
}

export type ExpiryStatus = "valid" | "expiring_soon" | "expired";

export interface ExpiryAssessment {
  expiresOn: string;
  daysRemaining: number; // negative once expired
  status: ExpiryStatus;
}

/** Assess expiry as of a date; `windowDays` defines "expiring soon". */
export function assessExpiry(
  signatureDate: string,
  asOf: Date = new Date(),
  windowDays = 90,
): ExpiryAssessment {
  const expiresOn = expiryDate(signatureDate);
  const expiry = parseDate(expiresOn)!;
  const startOfDay = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const daysRemaining = Math.round((expiry.getTime() - startOfDay) / 86_400_000);
  const status: ExpiryStatus =
    daysRemaining < 0 ? "expired" : daysRemaining <= windowDays ? "expiring_soon" : "valid";
  return { expiresOn, daysRemaining, status };
}

export interface TrackedForm {
  clientId: string;
  signatureDate: string;
}

/**
 * Re-collection worklist: every form expired or expiring within the window,
 * most urgent first. This is what the nightly job feeds to operations /
 * client notifications so withholding status never lapses silently.
 */
export function recollectionWorklist<T extends TrackedForm>(
  forms: T[],
  asOf: Date = new Date(),
  windowDays = 90,
): (T & ExpiryAssessment)[] {
  return forms
    .map((f) => ({ ...f, ...assessExpiry(f.signatureDate, asOf, windowDays) }))
    .filter((f) => f.status !== "valid")
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}
