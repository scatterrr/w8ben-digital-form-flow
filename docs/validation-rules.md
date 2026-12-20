# Validation rules (extract)

Rules enforced in the guided flow before a W-8BEN can be signed. Each rule
exists because its absence caused real back-office rejections in paper flows.

| Field | Rule | Why |
|---|---|---|
| Name / country of citizenship | Required; country must be a non-US country for W-8BEN | US persons use W-9; wrong form = invalid withholding status |
| Permanent residence address | Required; cannot be a P.O. box or in-care-of address alone | IRS requirement for permanent residence |
| Foreign tax ID (FTIN) | Required unless an accepted alternative applies (e.g. date of birth where permitted) | Missing FTIN is the most common rejection |
| Treaty claim (Part II) | If claimed: treaty country, article, withholding rate and income type all required together | Partial treaty claims are invalid |
| Certification (Part III) | Signature + date + capacity (if signing for an entity) required | Unsigned/undated forms have no legal effect |
| Expiry | Computed at signing: end of 3rd calendar year after signature year | Drives re-collection scheduling |

State machine per client form:
`not_started -> in_progress -> signed -> under_review -> accepted | rejected(reason) -> expired`
