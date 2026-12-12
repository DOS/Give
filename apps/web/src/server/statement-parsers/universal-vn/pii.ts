import { maskCounterpartyAccount } from "../sheet/table"

/**
 * Decree 13 PII redaction for `universal-vn` statement rows.
 *
 * Mirrors `sheet/table.ts`'s `maskCounterpartyAccount` / `scrubAccountFromCells`
 * and extends it to redact raw Vietnamese phone numbers, 12-digit CCCD IDs,
 * and long standalone bank account numbers embedded in narrative descriptions
 * or counterparty text cells -> `****XXXX`.
 *
 * Preserves Give reference codes (`GV...`, `XM...`), letter-prefixed bank
 * trace references (`FT...`, `MBVCB...`), dates, and numeric amount/balance
 * columns.
 */

// Vietnamese mobile numbers: 0[35789]XXXXXXXX or (+84|84)[35789]XXXXXXXX (optional spaces/dots/dashes).
const VN_PHONE = /(?<![A-Za-z0-9.])(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?![A-Za-z0-9])/g

// Standalone 10-19 digit sequences (covers 12-digit CCCD and 10-19 digit bank accounts),
// excluding letter-prefixed references (FT..., VCB....) and formatted numbers with dots/commas.
const LONG_DIGITS = /(?<![A-Za-z0-9.,])\d{10,19}(?![A-Za-z0-9.,])/g

function maskDigits(match: string): string {
  const digits = match.replace(/\D/g, "")
  if (digits.length < 5) return match
  return `****${digits.slice(-4)}`
}

/** Masks Vietnamese phone numbers, 12-digit CCCD, and 10-19 digit account numbers in free text. */
export function redactPiiText(text: string): string {
  if (text === "") return text
  return text.replace(VN_PHONE, maskDigits).replace(LONG_DIGITS, maskDigits)
}

/** Replaces every occurrence of an explicit counterparty account number (>= 5 alnum chars) with `****XXXX`. */
export function scrubExplicitAccount(text: string, rawAccount: string): string {
  const masked = maskCounterpartyAccount(rawAccount)
  if (masked === null || text === "") return text
  const chars = rawAccount.replace(/[^0-9A-Za-z]/g, "")
  if (chars.length < 5) return text
  const pattern = new RegExp(`(?<![0-9A-Za-z])${chars.split("").join("[\\s.-]?")}(?![0-9A-Za-z])`, "g")
  return text.replace(pattern, masked)
}

/**
 * Scrubs all Decree 13 PII from a row's raw cells map:
 * - Always masks `accountHeader` via `maskCounterpartyAccount`.
 * - Scrubs `rawAccount` across all cells.
 * - Redacts embedded phones, CCCD, and standalone account numbers in
 *   narrative/counterparty cells (`textHeaders`), never touching numeric
 *   amount/balance/date/ref cells.
 */
export function scrubUniversalCells(
  cells: Record<string, string>,
  rawAccount: string,
  accountHeader: string | undefined,
  textHeaders: ReadonlySet<string>
): Record<string, string> {
  const masked = maskCounterpartyAccount(rawAccount)
  const result: Record<string, string> = { ...cells }

  if (accountHeader && accountHeader in result && masked !== null) {
    result[accountHeader] = masked
  }

  for (const [key, value] of Object.entries(result)) {
    let next = rawAccount ? scrubExplicitAccount(value, rawAccount) : value
    if (textHeaders.has(key)) {
      next = redactPiiText(next)
    }
    result[key] = next
  }

  return result
}

/** Scrubs explicit counterparty account + embedded phone/CCCD/account numbers from description. */
export function scrubDescription(description: string, rawAccount: string): string | null {
  const trimmed = description.trim()
  if (trimmed === "") return null
  const withoutExplicit = rawAccount ? scrubExplicitAccount(trimmed, rawAccount) : trimmed
  return redactPiiText(withoutExplicit)
}
