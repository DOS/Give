import { normalizePersonName } from "./receiving-accounts"
import { ownerMismatchNotice, type MatchCandidate, type UnmatchedRow } from "./reconciliation"
import { maskStatementDescription } from "./statement-checker/privacy-masker"
import { codeCheckChar, GIVE_CODE_ALPHABET, isValidReferenceCode } from "./statement-checker/reconciliation-matcher"

/**
 * Pure Smart Unmatched Matching Engine & Decree 13 Memo Redactor (DOS/Give#686).
 *
 * Design & money invariants:
 * - 100% pure, deterministic, zero DB calls, zero side effects, zero auto-matching.
 * - 100% `BigInt` integer VND arithmetic (zero floating-point drift).
 * - Reuses Give's Crockford-like Base32 mod-31 alphabet & checksum (`GIVE_CODE_ALPHABET`,
 *   `codeCheckChar`, `isValidReferenceCode`) and Decree 13 PII masker (`maskStatementDescription`).
 * - Strict 1-to-1 top-candidate collision detection and conservative `batchEligible` gating.
 * - Includes RSC/JSON-safe DTO serializers so Next.js Server Components can pass results
 *   to Client Components without `BigInt` serialization errors.
 */

export const SMART_UNMATCHED_MAX_SUGGESTIONS_PER_TX = 3
export const MAX_GV_TOKENS_PER_MEMO = 64
export const NEAR_AMOUNT_ABS_TOLERANCE_VND = 20_000n
export const NEAR_AMOUNT_BPS_TOLERANCE = 500n
export const BPS_DENOMINATOR = 10_000n
export const MAX_SPLIT_GROUP_TXS = 20
export const MAX_SPLIT_CLUSTER_SPAN_MS = 30 * 24 * 3_600_000

const NON_INBOUND_BLOCK_NOTICE = "Giao dịch không phải tiền vào, không thể khớp ủng hộ."

const GIVE_CODE_ALPHABET_SET = new Set(GIVE_CODE_ALPHABET)

const SCORE_EXACT_CODE = 65
const SCORE_CHECKSUM_REPAIRED_CODE = 52
const SCORE_OCR_CODE_HINT = 40
const SCORE_EXACT_AMOUNT = 50
const SCORE_SPLIT_CLUSTER = 42
const SCORE_NEAR_AMOUNT = 28
const SCORE_PARTIAL_AMOUNT = 10
const SCORE_NAME_COUNTERPARTY = 35
const SCORE_NAME_MEMO = 25
const SCORE_NAME_TOKENS = 20
const SCORE_DATE_CLOSE = 15
const SCORE_DATE_WEEK = 8

const HIGH_CONFIDENCE_THRESHOLD = 60
const MEDIUM_CONFIDENCE_THRESHOLD = 40

export const SMART_MATCH_REASONS = [
  "exact_code",
  "checksum_repaired_code",
  "ocr_code_hint",
  "exact_amount",
  "near_amount",
  "partial_amount",
  "split_cluster",
  "name_match",
  "date_close",
  "date_week",
] as const

export type SmartMatchReason = (typeof SMART_MATCH_REASONS)[number]

export const SMART_MATCH_REASON_LABELS: Record<SmartMatchReason, string> = {
  exact_code: "Trùng mã ủng hộ GV",
  checksum_repaired_code: "Khôi phục mã GV qua checksum mod-31",
  ocr_code_hint: "Gần khớp mã GV (lỗi gõ/OCR)",
  exact_amount: "Khớp chính xác số tiền chờ nhận",
  near_amount: "Gần đúng số tiền (lệch nhỏ)",
  partial_amount: "Chuyển một phần số tiền chờ nhận",
  split_cluster: "Cụm giao dịch chia nhỏ cộng đúng số tiền",
  name_match: "Trùng tên người ủng hộ",
  date_close: "Gần thời điểm tạo lượt ủng hộ",
  date_week: "Trong vòng 7 ngày tạo lượt ủng hộ",
}

export const SMART_CONFIDENCES = ["high", "medium", "low"] as const
export type SmartConfidence = (typeof SMART_CONFIDENCES)[number]

export const SMART_CONFIDENCE_LABELS: Record<SmartConfidence, string> = {
  high: "Độ tin cậy cao",
  medium: "Độ tin cậy trung bình",
  low: "Độ tin cậy thấp",
}

export type MoneyAmountInput = bigint | number | string

export interface SmartUnmatchedTransactionInput {
  id: string
  /** Optional transfer direction; when provided and not `"in"`, the row is blocked from matching. */
  direction?: string | null
  asset?: string | null
  amount: MoneyAmountInput
  booked_at: string
  booked_date_only?: boolean
  description: string | null
  counterparty_name: string | null
  receiving_account_id?: string
  account_owner_id?: string | null
  binding_account_id?: string | null
  /** Optional explicit block notice (e.g. owner mismatch, already matched, or non-inbound). */
  matchBlocked?: string | null
}

export interface SmartMatchCandidateInput {
  id: string
  kind: "donation" | "pledge"
  reference_code: string
  intended_amount: MoneyAmountInput
  received_amount: MoneyAmountInput
  refunded_amount: MoneyAmountInput
  status: string
  public_name: string | null
  guest_name: string | null
  is_anonymous: boolean
  created_at: string
  contributor_user_id?: string | null
}

export interface RedactedMemo {
  maskedDescription: string
  piiRedactions: number
  hasRedactions: boolean
}

export interface SplitClusterInfo {
  /** All transaction IDs participating in this split cluster (sorted). */
  transactionIds: string[]
  /** Other transaction IDs in the cluster excluding the current transaction (sorted). */
  peerTransactionIds: string[]
  /** Exact BigInt sum of all transactions in the cluster (equals candidate remainingDueVnd). */
  clusterTotalVnd: bigint
  /** Number of transactions in the cluster (2 or 3). */
  clusterSize: 2 | 3
  /** Grouping signal that linked the cluster transactions together. */
  basis: "counterparty_name" | "gv_code_hint"
}

export interface SmartMatchSuggestion<TCandidate extends SmartMatchCandidateInput = SmartMatchCandidateInput> {
  candidate: TCandidate
  contributionId: string
  referenceCode: string
  score: number
  confidence: SmartConfidence
  reasons: SmartMatchReason[]
  exactAmount: boolean
  remainingDueVnd: bigint
  deltaVnd: bigint
  formattedDeltaVnd: string
  timeDiffMs: number
  repairedFromToken: string | null
  splitCluster: SplitClusterInfo | null
}

export interface CandidateCollision {
  contributionId: string
  referenceCode: string
  /** All non-blocked transaction IDs sharing this top candidate (sorted by UTF-16 code units). */
  transactionIds: string[]
  /**
   * Conflicting transaction IDs (sorted by UTF-16 code units).
   * On per-item `SmartUnmatchedItem.candidateCollision`, excludes the current transaction;
   * on batch-level `SmartUnmatchedBatchResult.collisions`, includes all colliding transaction IDs.
   */
  conflictingTransactionIds: string[]
}

type TxIn = SmartUnmatchedTransactionInput
type CandIn = SmartMatchCandidateInput
type DueCandidate = Pick<CandIn, "kind" | "status" | "intended_amount" | "received_amount" | "refunded_amount">
type BlockedByTxMap = ReadonlyMap<string, string | null> | Record<string, string | null>

export interface SmartUnmatchedItem<T extends TxIn = TxIn, C extends CandIn = CandIn> {
  transactionId: string
  tx: T
  txAmountVnd: bigint | null
  matchBlocked: string | null
  redactedMemo: RedactedMemo
  suggestions: SmartMatchSuggestion<C>[]
  topSuggestion: SmartMatchSuggestion<C> | null
  topConfidence: SmartConfidence | null
  candidateCollision: CandidateCollision | null
  batchEligible: boolean
}

export interface SmartUnmatchedBatchSummary {
  totalCount: number
  blockedCount: number
  highConfidenceCount: number
  mediumConfidenceCount: number
  lowConfidenceCount: number
  noSuggestionCount: number
  collisionCount: number
  splitClusterCount: number
  batchEligibleCount: number
  batchEligibleAmountVnd: bigint
  piiRedactedMemoCount: number
}

export interface SmartUnmatchedBatchResult<T extends TxIn = TxIn, C extends CandIn = CandIn> {
  items: SmartUnmatchedItem<T, C>[]
  collisions: CandidateCollision[]
  batchEligibleTransactionIds: string[]
  summary: SmartUnmatchedBatchSummary
}

export interface BuildSmartSuggestionsOptions {
  maxSuggestionsPerTx?: number
  /** Optional organizerId + viewerId to auto-compute #119/#148 ownerMismatchNotice when `tx.matchBlocked` is unset. */
  organizerId?: string | null
  viewerId?: string | null
  /** Optional explicit block notices keyed by transaction id. */
  blockedByTxId?: ReadonlyMap<string, string | null> | Record<string, string | null>
}

// ---------------------------------------------------------------------------
// RSC / JSON-safe Serialized DTOs (zero BigInt values across Server -> Client)
// ---------------------------------------------------------------------------

export interface SerializedSplitClusterInfo {
  transactionIds: string[]
  peerTransactionIds: string[]
  clusterTotalVndStr: string
  clusterSize: 2 | 3
  basis: "counterparty_name" | "gv_code_hint"
}

export interface SerializedSmartMatchSuggestion {
  contributionId: string
  referenceCode: string
  candidateKind: "donation" | "pledge"
  candidateStatus: string
  candidateName: string | null
  candidateIsAnonymous: boolean
  candidateCreatedAt: string
  intendedAmountVndStr: string
  receivedAmountVndStr: string
  refundedAmountVndStr: string
  score: number
  confidence: SmartConfidence
  reasons: SmartMatchReason[]
  exactAmount: boolean
  remainingDueVndStr: string
  deltaVndStr: string
  formattedDeltaVnd: string
  timeDiffMs: number
  repairedFromToken: string | null
  splitCluster: SerializedSplitClusterInfo | null
}

export interface SerializedSmartUnmatchedItem {
  transactionId: string
  txAmountVndStr: string | null
  matchBlocked: string | null
  redactedMemo: RedactedMemo
  suggestions: SerializedSmartMatchSuggestion[]
  topSuggestion: SerializedSmartMatchSuggestion | null
  topConfidence: SmartConfidence | null
  candidateCollision: CandidateCollision | null
  batchEligible: boolean
}

export interface SerializedSmartUnmatchedSummary {
  totalCount: number
  blockedCount: number
  highConfidenceCount: number
  mediumConfidenceCount: number
  lowConfidenceCount: number
  noSuggestionCount: number
  collisionCount: number
  splitClusterCount: number
  batchEligibleCount: number
  batchEligibleAmountVndStr: string
  piiRedactedMemoCount: number
}

export interface SerializedSmartUnmatchedBatchResult {
  items: SerializedSmartUnmatchedItem[]
  collisions: CandidateCollision[]
  batchEligibleTransactionIds: string[]
  summary: SerializedSmartUnmatchedSummary
}

// ---------------------------------------------------------------------------
// 100% BigInt Money Math Helpers
// ---------------------------------------------------------------------------

/**
 * Strictly converts a whole-dong integer (`bigint`, safe integer `number`, or base-10 integer `string`)
 * into `bigint`. Throws `RangeError` on NaN, Infinity, unsafe JS integers, decimals, or malformed strings.
 */
export function toBigIntVnd(value: MoneyAmountInput): bigint {
  if (typeof value === "bigint") return value
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
      throw new RangeError(`Invalid VND integer amount: ${String(value)}`)
    }
    return BigInt(value)
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^-?\d+$/.test(trimmed)) {
      throw new RangeError(`Invalid VND integer string: ${value}`)
    }
    return BigInt(trimmed)
  }
  throw new RangeError("Unsupported VND amount type")
}

/** Safe non-throwing variant of `toBigIntVnd` returning `null` for invalid inputs. */
export function tryToBigIntVnd(value: unknown): bigint | null {
  if (typeof value !== "bigint" && typeof value !== "number" && typeof value !== "string") {
    return null
  }
  try {
    return toBigIntVnd(value)
  } catch {
    return null
  }
}

export function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value
}

/** Formats an arbitrary-precision `bigint` VND amount using Vietnamese dot grouping, e.g. `1500000n -> "1.500.000 ₫"`. */
export function formatBigIntVnd(amount: bigint): string {
  const negative = amount < 0n
  const digits = (negative ? -amount : amount).toString()
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${negative ? "-" : ""}${grouped} ₫`
}

/** Formats a signed `BigInt` VND delta, e.g. `0n -> "0 ₫"`, `5000n -> "+5.000 ₫"`, `-5000n -> "-5.000 ₫"`. */
export function formatSignedDeltaVnd(deltaVnd: bigint): string {
  if (deltaVnd === 0n) return "0 ₫"
  if (deltaVnd > 0n) return `+${formatBigIntVnd(deltaVnd)}`
  return formatBigIntVnd(deltaVnd)
}

/**
 * Computes exact net remaining VND due for a contribution using 100% `BigInt` math,
 * mirroring `waitsFor` in `reconciliation.ts` (DOS/Give#89, DOS/Give#93):
 * - Pledges (`payment_due`, `partially_paid`): `intended - (received - refunded)` when > 0n, else `0n`.
 *   A settled `paid` pledge returns `0n` (a later partial refund is compensation, not due again).
 * - Donations: `intended - received` while `refunded === 0n` (a refunded gift is never owed back), else `0n`.
 */
export function computeRemainingDueVnd(candidate: DueCandidate): bigint {
  const intended = tryToBigIntVnd(candidate.intended_amount)
  const received = tryToBigIntVnd(candidate.received_amount)
  const refunded = tryToBigIntVnd(candidate.refunded_amount)
  if (intended === null || received === null || refunded === null) return 0n
  if (intended < 0n || received < 0n || refunded < 0n) return 0n

  if (candidate.kind === "pledge") {
    if (candidate.status !== "payment_due" && candidate.status !== "partially_paid") return 0n
    const due = intended - (received - refunded)
    return due > 0n ? due : 0n
  }

  if (refunded > 0n) return 0n
  const due = intended - received
  return due > 0n ? due : 0n
}

/**
 * Pure integer `BigInt` near-amount tolerance check (zero floating-point):
 * `absDelta > 0n && (absDelta <= 20_000n || absDelta * 10_000n <= remainingDueVnd * 500n)`.
 */
export function isNearAmountVnd(txAmountVnd: bigint, remainingDueVnd: bigint): boolean {
  if (txAmountVnd <= 0n || remainingDueVnd <= 0n) return false
  const absDelta = absBigInt(txAmountVnd - remainingDueVnd)
  if (absDelta === 0n) return false
  return (
    absDelta <= NEAR_AMOUNT_ABS_TOLERANCE_VND ||
    absDelta * BPS_DENOMINATOR <= remainingDueVnd * NEAR_AMOUNT_BPS_TOLERANCE
  )
}

// ---------------------------------------------------------------------------
// Decree 13 Memo Redaction
// ---------------------------------------------------------------------------

/**
 * Redacts Vietnamese phone numbers, CCCD/CMND numbers, and standalone long bank
 * account numbers from an unmatched transfer memo while strictly preserving `GV`
 * reference codes, dates, and formatted VND amounts.
 */
export function redactUnmatchedMemo(description: string | null | undefined): RedactedMemo {
  const raw = description ?? ""
  if (!raw) {
    return { maskedDescription: "", piiRedactions: 0, hasRedactions: false }
  }
  const { masked, redactions } = maskStatementDescription(raw)
  return {
    maskedDescription: masked,
    piiRedactions: redactions,
    hasRedactions: redactions > 0,
  }
}

// ---------------------------------------------------------------------------
// Upgraded GV Reference Code Fuzzy, OCR & Mod-31 Checksum Repair Engine
// ---------------------------------------------------------------------------

function foldOcrChar(ch: string): string {
  switch (ch) {
    case "0":
    case "O":
      return "O"
    case "1":
    case "I":
    case "L":
      return "1"
    case "8":
    case "B":
      return "8"
    case "5":
    case "S":
      return "5"
    case "2":
    case "Z":
      return "2"
    case "6":
    case "G":
      return "6"
    case "U":
    case "V":
      return "V"
    default:
      return ch
  }
}

/** Folds common bank/OCR confusable characters (`0/O`, `1/I/L`, `8/B`, `5/S`, `2/Z`, `6/G`, `U/V`). */
export function normalizeOcrConfusables(input: string): string {
  const upper = input.toUpperCase()
  let out = ""
  for (let i = 0; i < upper.length; i += 1) {
    out += foldOcrChar(upper[i])
  }
  return out
}

/**
 * True Damerau-Levenshtein (optimal string alignment) distance where adjacent
 * transposition costs `1`. Supports an optional `maxDist` bound for fast pruning.
 */
export function damerauLevenshteinDistance(a: string, b: string, maxDist = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > maxDist) return maxDist + 1
  if (m === 0) return n <= maxDist ? n : maxDist + 1
  if (n === 0) return m <= maxDist ? m : maxDist + 1

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i += 1) d[i][0] = i
  for (let j = 0; j <= n; j += 1) d[0][j] = j

  for (let i = 1; i <= m; i += 1) {
    let rowMin = Number.POSITIVE_INFINITY
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2][j - 2] + 1)
      }
      d[i][j] = best
      if (best < rowMin) rowMin = best
    }
    // Allow +1 slack before pruning so a transposition on row i + 1 is never missed.
    if (rowMin > maxDist + 1) return maxDist + 1
  }

  return d[m][n] <= maxDist ? d[m][n] : maxDist + 1
}

/**
 * Given an invalid 9-character `GV...` token, computes all checksum-valid Give reference
 * codes reachable via a single-character substitution or single adjacent transposition
 * inside the 7-character payload using Give's mod-31 checksum (`codeCheckChar`).
 *
 * Returns `[]` when the token is already checksum-valid, has wrong length/prefix, or
 * has more than one out-of-alphabet character.
 */
export function repairSingleCharChecksum(rawToken: string, prefix = "GV"): string[] {
  const token = rawToken.trim().toUpperCase()
  if (token.length !== 9 || !token.startsWith(prefix)) return []
  if (isValidReferenceCode(token, prefix)) return []

  const payload = token.slice(2)
  const invalidPositions: number[] = []
  for (let i = 0; i < payload.length; i += 1) {
    if (!GIVE_CODE_ALPHABET_SET.has(payload[i])) {
      invalidPositions.push(i)
    }
  }
  if (invalidPositions.length > 1) return []

  const repaired = new Set<string>()
  const positionsToTry = invalidPositions.length === 1 ? invalidPositions : [0, 1, 2, 3, 4, 5, 6]

  for (const pos of positionsToTry) {
    for (let k = 0; k < GIVE_CODE_ALPHABET.length; k += 1) {
      const ch = GIVE_CODE_ALPHABET[k]
      if (ch === payload[pos]) continue
      const candidatePayload = payload.slice(0, pos) + ch + payload.slice(pos + 1)
      if (codeCheckChar(candidatePayload.slice(0, 6)) === candidatePayload[6]) {
        repaired.add(`${prefix}${candidatePayload}`)
      }
    }
  }

  // Adjacent transposition repair when all 7 chars are already in the alphabet
  if (invalidPositions.length === 0) {
    for (let pos = 0; pos < payload.length - 1; pos += 1) {
      if (payload[pos] === payload[pos + 1]) continue
      const swapped = payload.slice(0, pos) + payload[pos + 1] + payload[pos] + payload.slice(pos + 2)
      if (codeCheckChar(swapped.slice(0, 6)) === swapped[6]) {
        repaired.add(`${prefix}${swapped}`)
      }
    }
  }

  return [...repaired].sort()
}

function foldUpper(input: string): string {
  return input
    .replace(/[đĐ]/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
}

interface ParsedMemoHints {
  upper: string
  compact: string
  gvTokens: string[]
  nineCharGvTokens: string[]
  alnumWords: Set<string>
  normalized: string
  words: Set<string>
}

function parseMemoHints(description: string | null | undefined): ParsedMemoHints {
  if (!description) {
    return {
      upper: "",
      compact: "",
      gvTokens: [],
      nineCharGvTokens: [],
      alnumWords: new Set(),
      normalized: "",
      words: new Set(),
    }
  }

  const upper = foldUpper(description)
  const compact = upper.replace(/[^A-Z0-9]+/g, "")
  const gvSet = new Set<string>()
  const nineCharSet = new Set<string>()
  const alnumWords = new Set<string>()

  const addGvToken = (token: string, allowNineChar = true) => {
    if (gvSet.size >= MAX_GV_TOKENS_PER_MEMO) return
    gvSet.add(token)
    if (allowNineChar && token.length === 9 && token.startsWith("GV")) {
      nineCharSet.add(token)
    }
  }

  const tokens: { text: string; start: number; end: number }[] = []
  for (const m of upper.matchAll(/[A-Z0-9]+/g)) {
    const text = m[0]
    const start = m.index ?? 0
    tokens.push({ text, start, end: start + text.length })
    alnumWords.add(text)
    if ((text.startsWith("GV") || text.startsWith("GU")) && text.length >= 6 && text.length <= 11) {
      addGvToken(text)
    }
  }

  // Bridge bank separators (spaces, dots, underscores, colons, slashes, hyphens)
  // including "G V ...", "GV:A7K3/M9P", "GV_A7K3_M9P", "GV-A7K3-M9P".
  for (let i = 0; i < tokens.length && gvSet.size < MAX_GV_TOKENS_PER_MEMO; i += 1) {
    const first = tokens[i]
    const startsGvLike = first.text.startsWith("GV") || first.text.startsWith("GU") || first.text === "G"
    if (!startsGvLike) continue
    let combined = first.text
    for (let j = i + 1; j < tokens.length && combined.length < 11 && gvSet.size < MAX_GV_TOKENS_PER_MEMO; j += 1) {
      const sep = upper.slice(tokens[j - 1].end, tokens[j].start)
      if (!/^[\s._:/-]+$/.test(sep)) break
      combined += tokens[j].text
      if ((combined.startsWith("GV") || combined.startsWith("GU")) && combined.length >= 6 && combined.length <= 11) {
        addGvToken(combined)
      }
    }
  }

  // Extract embedded/glued GV (and digit-bearing GU) slices from the compact stream
  // (e.g. "UNGHOGVA7K3M9X", "MBVCB123GV7K2M9O3TKS"), bounded by MAX_GV_TOKENS_PER_MEMO.
  for (let i = 0; i + 6 <= compact.length && gvSet.size < MAX_GV_TOKENS_PER_MEMO; i += 1) {
    if (compact[i] !== "G") continue
    const nextChar = compact[i + 1]
    if (nextChar !== "V" && nextChar !== "U") continue

    const sliceLengths = nextChar === "V" ? [9, 8, 10, 6, 7] : [9, 8, 10]
    for (const len of sliceLengths) {
      if (gvSet.size >= MAX_GV_TOKENS_PER_MEMO) break
      if (i + len > compact.length) continue
      const slice = compact.slice(i, i + len)
      // Avoid noisy Vietnamese "GU" substrings like "NGUYEN" unless a digit is present.
      if (nextChar === "U" && !/\d/.test(slice.slice(2))) continue
      addGvToken(slice, len === 9 && nextChar === "V")
    }
  }

  const normalized = normalizePersonName(description)
  const words = new Set(normalized ? normalized.split(" ") : [])

  return {
    upper,
    compact,
    gvTokens: [...gvSet],
    nineCharGvTokens: [...nineCharSet],
    alnumWords,
    normalized,
    words,
  }
}

interface CodeMatchResult {
  reason: "exact_code" | "checksum_repaired_code" | "ocr_code_hint"
  repairedFromToken: string | null
}

function matchSmartCodeSignal(
  hints: ParsedMemoHints,
  referenceCode: string,
  repairCache: Map<string, string[]>
): CodeMatchResult | null {
  const code = referenceCode.trim().toUpperCase()
  if (code.length < 6 || !code.startsWith("GV")) return null
  const suffix = code.slice(2)
  const ocrCodeSuffix = normalizeOcrConfusables(suffix)

  // 1. Exact code match (direct, separator-stripped, or glued inside transfer memo)
  for (const token of hints.gvTokens) {
    if (token === code) {
      return { reason: "exact_code", repairedFromToken: null }
    }
  }
  if (code.length >= 9 && (hints.upper.includes(code) || hints.compact.includes(code))) {
    return { reason: "exact_code", repairedFromToken: null }
  }

  // 2. Mod-31 single-char / adjacent-transposition checksum repair (when candidate itself is checksum-valid)
  if (code.length === 9 && isValidReferenceCode(code)) {
    for (const token of hints.nineCharGvTokens) {
      let repaired = repairCache.get(token)
      if (repaired === undefined) {
        repaired = repairSingleCharChecksum(token)
        repairCache.set(token, repaired)
      }
      if (repaired.includes(code)) {
        return { reason: "checksum_repaired_code", repairedFromToken: token }
      }
    }
  }

  // 3. OCR confusable + Damerau-Levenshtein fuzzy hints + truncated prefix + omitted-GV suffix
  for (const token of hints.gvTokens) {
    // Bank-truncated prefix (at least "GV" + 4 suffix chars)
    if (token.startsWith("GV") && token.length >= 6 && token.length < code.length && code.startsWith(token)) {
      return { reason: "ocr_code_hint", repairedFromToken: null }
    }

    if (token.length >= 7 && token.length <= 10) {
      const tokenSuffix = token.slice(2)
      const ocrTokenSuffix = normalizeOcrConfusables(tokenSuffix)

      // Exact match after OCR confusable normalization (handles multiple simultaneous confusables)
      if (ocrTokenSuffix === ocrCodeSuffix) {
        return { reason: "ocr_code_hint", repairedFromToken: null }
      }

      // Raw Damerau-Levenshtein <= 2 (adjacent transposition cost = 1)
      if (damerauLevenshteinDistance(tokenSuffix, suffix, 2) <= 2) {
        return { reason: "ocr_code_hint", repairedFromToken: null }
      }

      // OCR-normalized Damerau-Levenshtein <= 1 (e.g. 1 OCR confusable + 1 typo/transposition)
      if (token.length >= 8 && damerauLevenshteinDistance(ocrTokenSuffix, ocrCodeSuffix, 1) <= 1) {
        return { reason: "ocr_code_hint", repairedFromToken: null }
      }
    }
  }

  // Donor omitted "GV" prefix but typed the exact 7-character suffix as a standalone word
  if (suffix.length >= 6 && hints.alnumWords.has(suffix)) {
    return { reason: "ocr_code_hint", repairedFromToken: null }
  }

  return null
}

// ---------------------------------------------------------------------------
// Name & Date Signals
// ---------------------------------------------------------------------------

function containsWholePhrase(haystack: string, phrase: string): boolean {
  return haystack !== "" && phrase !== "" && ` ${haystack} `.includes(` ${phrase} `)
}

function countMatchedTokens(haystackWords: ReadonlySet<string>, candidateTokens: readonly string[]): number {
  let matched = 0
  for (const token of candidateTokens) {
    if (haystackWords.has(token)) matched += 1
  }
  return matched
}

function matchNameScore(
  counterpartyNorm: string,
  counterpartyWords: ReadonlySet<string>,
  descNorm: string,
  descWords: ReadonlySet<string>,
  candidate: Pick<SmartMatchCandidateInput, "public_name" | "guest_name">
): number {
  const rawName = candidate.public_name ?? candidate.guest_name
  if (!rawName) return 0

  const candNorm = normalizePersonName(rawName)
  if (candNorm.length < 4) return 0

  const candTokens = [...new Set(candNorm.split(" ").filter((t) => t.length >= 2))]
  if (candTokens.length === 0) return 0

  const eligibleFullPhrase = candTokens.length >= 2 || candNorm.length >= 5
  const counterpartyMatchesAll =
    candTokens.length >= 2 && countMatchedTokens(counterpartyWords, candTokens) === candTokens.length
  const descMatchesAll = candTokens.length >= 2 && countMatchedTokens(descWords, candTokens) === candTokens.length

  if (eligibleFullPhrase && (containsWholePhrase(counterpartyNorm, candNorm) || counterpartyMatchesAll)) {
    return SCORE_NAME_COUNTERPARTY
  }
  if (eligibleFullPhrase && (containsWholePhrase(descNorm, candNorm) || descMatchesAll)) {
    return SCORE_NAME_MEMO
  }

  if (candTokens.length >= 2) {
    const bestOverlap = Math.max(
      countMatchedTokens(counterpartyWords, candTokens),
      countMatchedTokens(descWords, candTokens)
    )
    if (bestOverlap >= 2 && bestOverlap * 2 >= candTokens.length) {
      return SCORE_NAME_TOKENS
    }
  }

  return 0
}

function matchDateSignal(
  bookedMs: number,
  createdMs: number
): { reason: "date_close" | "date_week" | null; score: number; absDiffMs: number } {
  if (!Number.isFinite(bookedMs) || !Number.isFinite(createdMs)) {
    return { reason: null, score: 0, absDiffMs: Number.MAX_SAFE_INTEGER }
  }
  const diffHours = (bookedMs - createdMs) / 3_600_000
  const absDiffMs = Math.abs(bookedMs - createdMs)
  if (diffHours >= -24 && diffHours <= 72) {
    return { reason: "date_close", score: SCORE_DATE_CLOSE, absDiffMs }
  }
  if (diffHours >= -48 && diffHours <= 168) {
    return { reason: "date_week", score: SCORE_DATE_WEEK, absDiffMs }
  }
  return { reason: null, score: 0, absDiffMs }
}

function classifyConfidence(score: number): SmartConfidence {
  if (score >= HIGH_CONFIDENCE_THRESHOLD) return "high"
  if (score >= MEDIUM_CONFIDENCE_THRESHOLD) return "medium"
  return "low"
}

function isVndOrUnspecifiedAsset(asset: string | null | undefined): boolean {
  if (asset === undefined || asset === null || asset.trim() === "") return true
  return asset.trim().toUpperCase() === "VND"
}

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.trunc(value))
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isReadonlyStringMap(value: BlockedByTxMap): value is ReadonlyMap<string, string | null> {
  return value instanceof Map
}

function lookupBlockedNotice(blocked: BlockedByTxMap, txId: string): string | null {
  if (isReadonlyStringMap(blocked)) return blocked.get(txId) ?? null
  if (!Object.hasOwn(blocked, txId)) return null
  return blocked[txId] ?? null
}

function resolveBlockedNotice(tx: TxIn, options: BuildSmartSuggestionsOptions): string | null {
  if (tx.matchBlocked) return tx.matchBlocked
  const blocked = options.blockedByTxId
  if (blocked) {
    const explicit = lookupBlockedNotice(blocked, tx.id)
    if (explicit) return explicit
  }
  if (tx.direction !== undefined && tx.direction !== null && tx.direction.trim().toLowerCase() !== "in") {
    return NON_INBOUND_BLOCK_NOTICE
  }
  if (options.organizerId && options.viewerId && tx.receiving_account_id !== undefined) {
    const notice = ownerMismatchNotice(
      {
        receiving_account_id: tx.receiving_account_id,
        account_owner_id: tx.account_owner_id ?? null,
        binding_account_id: tx.binding_account_id ?? null,
      },
      options.organizerId,
      options.viewerId
    )
    if (notice) return notice
  }
  return null
}

// ---------------------------------------------------------------------------
// 2–3 Transaction Split-Cluster Detection (100% BigInt, Bounded & Deterministic)
// ---------------------------------------------------------------------------

interface PreparedTx<TTx extends SmartUnmatchedTransactionInput> {
  tx: TTx
  txAmountVnd: bigint | null
  bookedMs: number
  matchBlocked: string | null
  redactedMemo: RedactedMemo
  memoHints: ParsedMemoHints
  counterpartyNorm: string
  counterpartyWords: Set<string>
}

interface CandidateClusterPick {
  info: SplitClusterInfo
  spanMs: number
  avgDateDiffMs: number
  key: string
}

function isBetterClusterPick(next: CandidateClusterPick, current: CandidateClusterPick | undefined): boolean {
  if (!current) return true
  if (next.info.basis !== current.info.basis) {
    return next.info.basis === "gv_code_hint"
  }
  if (next.info.clusterSize !== current.info.clusterSize) {
    return next.info.clusterSize < current.info.clusterSize
  }
  if (next.spanMs !== current.spanMs) return next.spanMs < current.spanMs
  if (next.avgDateDiffMs !== current.avgDateDiffMs) return next.avgDateDiffMs < current.avgDateDiffMs
  return compareCodeUnits(next.key, current.key) < 0
}

function dateDistanceMs(bookedMs: number, createdMs: number): number {
  if (!Number.isFinite(bookedMs) || !Number.isFinite(createdMs)) return Number.MAX_SAFE_INTEGER
  return Math.abs(bookedMs - createdMs)
}

interface SplitTimingStats {
  spanMs: number
  avgDateDiffMs: number
  withinSpan: boolean
}

function computeSpanAndAvgDiff(bookedList: readonly number[], createdMs: number): SplitTimingStats {
  let minMs = Number.POSITIVE_INFINITY
  let maxMs = Number.NEGATIVE_INFINITY
  let diffSum = 0
  let finiteCount = 0

  for (const ms of bookedList) {
    if (!Number.isFinite(ms)) continue
    if (ms < minMs) minMs = ms
    if (ms > maxMs) maxMs = ms
    if (Number.isFinite(createdMs)) diffSum += Math.abs(ms - createdMs)
    finiteCount += 1
  }

  if (finiteCount < 2) {
    return { spanMs: 0, avgDateDiffMs: Number.MAX_SAFE_INTEGER, withinSpan: true }
  }

  const spanMs = maxMs - minMs
  return {
    spanMs,
    avgDateDiffMs: Number.isFinite(createdMs) ? diffSum / finiteCount : Number.MAX_SAFE_INTEGER,
    withinSpan: spanMs <= MAX_SPLIT_CLUSTER_SPAN_MS,
  }
}

function findSplitClustersForGroup<TTx extends SmartUnmatchedTransactionInput>(
  group: readonly PreparedTx<TTx>[],
  remainingDueVnd: bigint,
  createdMs: number,
  basis: "counterparty_name" | "gv_code_hint",
  bestByTxId: Map<string, CandidateClusterPick>
): void {
  if (remainingDueVnd <= 0n || group.length < 2) return

  // Keep only strictly partial positive VND transactions, capped deterministically
  // to the MAX_SPLIT_GROUP_TXS closest in time to the candidate so worst-case work stays O(1).
  const partials = group
    .filter((item) => item.txAmountVnd !== null && item.txAmountVnd > 0n && item.txAmountVnd < remainingDueVnd)
    .sort((a, b) => {
      const aDiff = dateDistanceMs(a.bookedMs, createdMs)
      const bDiff = dateDistanceMs(b.bookedMs, createdMs)
      if (aDiff !== bDiff) return aDiff - bDiff
      return compareCodeUnits(a.tx.id, b.tx.id)
    })
    .slice(0, MAX_SPLIT_GROUP_TXS)

  if (partials.length < 2) return

  let groupSum = 0n
  for (const p of partials) {
    groupSum += p.txAmountVnd as bigint
  }
  if (groupSum < remainingDueVnd) return

  const recordCluster = (members: readonly PreparedTx<TTx>[], size: 2 | 3) => {
    const bookedList = members.map((m) => m.bookedMs)
    const timing = computeSpanAndAvgDiff(bookedList, createdMs)
    if (!timing.withinSpan) return

    const sortedIds = members.map((m) => m.tx.id).sort(compareCodeUnits)
    const key = sortedIds.join(",")

    for (const member of members) {
      const pick: CandidateClusterPick = {
        info: {
          transactionIds: sortedIds,
          peerTransactionIds: sortedIds.filter((id) => id !== member.tx.id),
          clusterTotalVnd: remainingDueVnd,
          clusterSize: size,
          basis,
        },
        spanMs: timing.spanMs,
        avgDateDiffMs: timing.avgDateDiffMs,
        key,
      }
      if (isBetterClusterPick(pick, bestByTxId.get(member.tx.id))) {
        bestByTxId.set(member.tx.id, pick)
      }
    }
  }

  // Index positions by exact BigInt amount for O(1) complement lookup
  const indicesByAmount = new Map<bigint, number[]>()
  for (let i = 0; i < partials.length; i += 1) {
    const amt = partials[i].txAmountVnd as bigint
    const list = indicesByAmount.get(amt)
    if (list) list.push(i)
    else indicesByAmount.set(amt, [i])
  }

  // 1. 2-transaction exact BigInt sums
  for (let i = 0; i < partials.length; i += 1) {
    const need = remainingDueVnd - (partials[i].txAmountVnd as bigint)
    const matches = indicesByAmount.get(need)
    if (!matches) continue
    for (const j of matches) {
      if (j <= i) continue
      recordCluster([partials[i], partials[j]], 2)
    }
  }

  // 2. 3-transaction exact BigInt sums
  if (partials.length >= 3) {
    for (let i = 0; i < partials.length; i += 1) {
      const amtI = partials[i].txAmountVnd as bigint
      for (let j = i + 1; j < partials.length; j += 1) {
        const pairSum = amtI + (partials[j].txAmountVnd as bigint)
        if (pairSum >= remainingDueVnd) continue
        const need = remainingDueVnd - pairSum
        const matches = indicesByAmount.get(need)
        if (!matches) continue
        for (const k of matches) {
          if (k <= j) continue
          recordCluster([partials[i], partials[j], partials[k]], 3)
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Batch Smart Unmatched Suggestions Engine
// ---------------------------------------------------------------------------

function isBatchEligibleSuggestion(
  txAmountVnd: bigint | null,
  suggestion: SmartMatchSuggestion | null,
  runnerUp: SmartMatchSuggestion | null,
  matchBlocked: string | null,
  candidateCollision: CandidateCollision | null
): boolean {
  if (matchBlocked !== null) return false
  if (candidateCollision !== null) return false
  if (txAmountVnd === null || txAmountVnd <= 0n) return false
  if (suggestion === null) return false
  if (suggestion.confidence !== "high") return false
  if (!suggestion.exactAmount) return false
  if (suggestion.remainingDueVnd <= 0n) return false
  if (suggestion.deltaVnd !== 0n) return false
  if (suggestion.splitCluster !== null) return false

  const hasExactCode = suggestion.reasons.includes("exact_code")
  const hasStrongIdentity =
    hasExactCode ||
    suggestion.reasons.includes("checksum_repaired_code") ||
    suggestion.reasons.includes("ocr_code_hint") ||
    suggestion.reasons.includes("name_match")
  if (!hasStrongIdentity) return false

  if (runnerUp !== null && runnerUp.score === suggestion.score) return false
  if (!hasExactCode && runnerUp !== null && runnerUp.confidence === "high" && runnerUp.exactAmount) {
    return false
  }

  return true
}

/**
 * Analyzes an entire batch of unmatched incoming transactions against matchable
 * contributions in one deterministic pass:
 * - Pure 100% `BigInt` money math (`remainingDueVnd`, `deltaVnd`, near-amount, partial, 2–3 tx split clusters)
 * - Upgraded `GV` code matching (separators, glued strings, OCR confusables, Damerau-Levenshtein, mod-31 checksum repair)
 * - Decree 13 PII memo redaction per transaction
 * - 1-to-1 top-candidate collision detection across the batch
 * - Strict `batchEligible` gating (blocked, colliding, non-exact-delta, and < high-confidence items are never eligible)
 */
export function buildSmartUnmatchedSuggestions<T extends TxIn = UnmatchedRow, C extends CandIn = MatchCandidate>(
  transactions: readonly T[],
  candidates: readonly C[],
  options: BuildSmartSuggestionsOptions = {}
): SmartUnmatchedBatchResult<T, C> {
  const cap = normalizePositiveInt(options.maxSuggestionsPerTx, SMART_UNMATCHED_MAX_SUGGESTIONS_PER_TX)

  const preparedTxs: PreparedTx<T>[] = transactions.map((tx) => {
    const vndEligible = isVndOrUnspecifiedAsset(tx.asset)
    const parsedAmount = vndEligible ? tryToBigIntVnd(tx.amount) : null
    const txAmountVnd = parsedAmount !== null && parsedAmount > 0n ? parsedAmount : null
    const matchBlocked = resolveBlockedNotice(tx, options)
    const redactedMemo = redactUnmatchedMemo(tx.description)
    const memoHints = parseMemoHints(tx.description)
    const counterpartyNorm = normalizePersonName(tx.counterparty_name)
    const counterpartyWords = new Set(counterpartyNorm ? counterpartyNorm.split(" ") : [])

    return {
      tx,
      txAmountVnd,
      bookedMs: Date.parse(tx.booked_at),
      matchBlocked,
      redactedMemo,
      memoHints,
      counterpartyNorm,
      counterpartyWords,
    }
  })

  // Precompute candidate metadata once
  const preparedCandidates = candidates.map((candidate) => ({
    candidate,
    remainingDueVnd: computeRemainingDueVnd(candidate),
    createdMs: Date.parse(candidate.created_at),
  }))

  // Precompute code matches & counterparty groups for split-cluster detection
  const repairCache = new Map<string, string[]>()
  const codeMatchesByTx = new Map<string, Map<string, CodeMatchResult>>()
  const codeHintGroupByCandidate = new Map<string, PreparedTx<T>[]>()
  const counterpartyGroups = new Map<string, PreparedTx<T>[]>()

  for (const ptx of preparedTxs) {
    if (ptx.matchBlocked !== null) continue

    if (ptx.counterpartyNorm.length >= 4 && ptx.txAmountVnd !== null) {
      const list = counterpartyGroups.get(ptx.counterpartyNorm)
      if (list) list.push(ptx)
      else counterpartyGroups.set(ptx.counterpartyNorm, [ptx])
    }

    const perCand = new Map<string, CodeMatchResult>()
    for (const pc of preparedCandidates) {
      const codeMatch = matchSmartCodeSignal(ptx.memoHints, pc.candidate.reference_code, repairCache)
      if (codeMatch) {
        perCand.set(pc.candidate.id, codeMatch)
        if (ptx.txAmountVnd !== null) {
          const list = codeHintGroupByCandidate.get(pc.candidate.id)
          if (list) list.push(ptx)
          else codeHintGroupByCandidate.set(pc.candidate.id, [ptx])
        }
      }
    }
    codeMatchesByTx.set(ptx.tx.id, perCand)
  }

  // Detect 2–3 transaction split clusters per candidate
  const splitClustersByTxAndCandidate = new Map<string, Map<string, SplitClusterInfo>>()

  for (const pc of preparedCandidates) {
    if (pc.remainingDueVnd <= 0n) continue

    const bestByTxId = new Map<string, CandidateClusterPick>()

    const gvGroup = codeHintGroupByCandidate.get(pc.candidate.id)
    if (gvGroup && gvGroup.length >= 2) {
      findSplitClustersForGroup(gvGroup, pc.remainingDueVnd, pc.createdMs, "gv_code_hint", bestByTxId)
    }

    for (const cpGroup of counterpartyGroups.values()) {
      if (cpGroup.length < 2) continue
      findSplitClustersForGroup(cpGroup, pc.remainingDueVnd, pc.createdMs, "counterparty_name", bestByTxId)
    }

    for (const [txId, pick] of bestByTxId.entries()) {
      let byCand = splitClustersByTxAndCandidate.get(txId)
      if (!byCand) {
        byCand = new Map()
        splitClustersByTxAndCandidate.set(txId, byCand)
      }
      byCand.set(pc.candidate.id, pick.info)
    }
  }

  // Rank candidates per transaction
  const runnerUpByTxId = new Map<string, SmartMatchSuggestion<C> | null>()
  const draftItems: SmartUnmatchedItem<T, C>[] = preparedTxs.map((ptx) => {
    if (ptx.matchBlocked !== null || preparedCandidates.length === 0) {
      return {
        transactionId: ptx.tx.id,
        tx: ptx.tx,
        txAmountVnd: ptx.txAmountVnd,
        matchBlocked: ptx.matchBlocked,
        redactedMemo: ptx.redactedMemo,
        suggestions: [],
        topSuggestion: null,
        topConfidence: null,
        candidateCollision: null,
        batchEligible: false,
      }
    }

    const txCodeMatches = codeMatchesByTx.get(ptx.tx.id)
    const txSplitClusters = splitClustersByTxAndCandidate.get(ptx.tx.id)
    const ranked: SmartMatchSuggestion<C>[] = []

    for (const pc of preparedCandidates) {
      const reasons: SmartMatchReason[] = []
      let score = 0
      let hasSubstantiveSignal = false

      const codeMatch = txCodeMatches?.get(pc.candidate.id) ?? null
      if (codeMatch) {
        reasons.push(codeMatch.reason)
        if (codeMatch.reason === "exact_code") score += SCORE_EXACT_CODE
        else if (codeMatch.reason === "checksum_repaired_code") score += SCORE_CHECKSUM_REPAIRED_CODE
        else score += SCORE_OCR_CODE_HINT
        hasSubstantiveSignal = true
      }

      const splitCluster = txSplitClusters?.get(pc.candidate.id) ?? null
      const remainingDueVnd = pc.remainingDueVnd
      const txAmountVnd = ptx.txAmountVnd
      const deltaVnd = txAmountVnd !== null ? txAmountVnd - remainingDueVnd : -remainingDueVnd

      let exactAmount = false
      let isNear = false
      let isPartial = false

      if (txAmountVnd !== null && remainingDueVnd > 0n) {
        if (deltaVnd === 0n) {
          exactAmount = true
          reasons.push("exact_amount")
          score += SCORE_EXACT_AMOUNT
          hasSubstantiveSignal = true
        } else if (isNearAmountVnd(txAmountVnd, remainingDueVnd)) {
          isNear = true
          reasons.push("near_amount")
          score += SCORE_NEAR_AMOUNT
          hasSubstantiveSignal = true
        } else if (txAmountVnd > 0n && txAmountVnd < remainingDueVnd) {
          isPartial = true
        }
      }

      if (splitCluster) {
        reasons.push("split_cluster")
        score += SCORE_SPLIT_CLUSTER
        hasSubstantiveSignal = true
      }

      const nameScore = matchNameScore(
        ptx.counterpartyNorm,
        ptx.counterpartyWords,
        ptx.memoHints.normalized,
        ptx.memoHints.words,
        pc.candidate
      )
      if (nameScore > 0) {
        reasons.push("name_match")
        score += nameScore
        hasSubstantiveSignal = true
      }

      // Attach partial_amount only when another substantive signal links this tx to the candidate,
      // preventing small anonymous transfers from matching every larger donation in the campaign.
      if (isPartial && !isNear && hasSubstantiveSignal) {
        reasons.push("partial_amount")
        score += SCORE_PARTIAL_AMOUNT
      }

      if (!hasSubstantiveSignal) continue

      const dateSignal = matchDateSignal(ptx.bookedMs, pc.createdMs)
      if (dateSignal.reason) {
        reasons.push(dateSignal.reason)
        score += dateSignal.score
      }

      ranked.push({
        candidate: pc.candidate,
        contributionId: pc.candidate.id,
        referenceCode: pc.candidate.reference_code,
        score,
        confidence: classifyConfidence(score),
        reasons,
        exactAmount,
        remainingDueVnd,
        deltaVnd,
        formattedDeltaVnd: formatSignedDeltaVnd(deltaVnd),
        timeDiffMs: dateSignal.absDiffMs,
        repairedFromToken: codeMatch?.repairedFromToken ?? null,
        splitCluster,
      })
    }

    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const aExactCode = a.reasons.includes("exact_code")
      const bExactCode = b.reasons.includes("exact_code")
      if (aExactCode !== bExactCode) return aExactCode ? -1 : 1
      if (a.exactAmount !== b.exactAmount) return a.exactAmount ? -1 : 1
      if (a.timeDiffMs !== b.timeDiffMs) return a.timeDiffMs - b.timeDiffMs
      return compareCodeUnits(a.contributionId, b.contributionId)
    })

    runnerUpByTxId.set(ptx.tx.id, ranked[1] ?? null)
    const capped = ranked.slice(0, cap)
    const topSuggestion = capped[0] ?? null

    return {
      transactionId: ptx.tx.id,
      tx: ptx.tx,
      txAmountVnd: ptx.txAmountVnd,
      matchBlocked: null,
      redactedMemo: ptx.redactedMemo,
      suggestions: capped,
      topSuggestion,
      topConfidence: topSuggestion?.confidence ?? null,
      candidateCollision: null,
      batchEligible: false,
    }
  })

  // 1-to-1 top-candidate collision detection across all non-blocked transactions
  const topTxIdsByContribution = new Map<string, { referenceCode: string; txIds: string[] }>()
  for (const item of draftItems) {
    if (item.matchBlocked !== null || item.topSuggestion === null) continue
    const key = item.topSuggestion.contributionId
    const entry = topTxIdsByContribution.get(key)
    if (entry) {
      entry.txIds.push(item.transactionId)
    } else {
      topTxIdsByContribution.set(key, {
        referenceCode: item.topSuggestion.referenceCode,
        txIds: [item.transactionId],
      })
    }
  }

  const collisionsByContribution = new Map<string, { referenceCode: string; sortedTxIds: string[] }>()
  for (const [contributionId, entry] of topTxIdsByContribution.entries()) {
    if (entry.txIds.length >= 2) {
      collisionsByContribution.set(contributionId, {
        referenceCode: entry.referenceCode,
        sortedTxIds: [...entry.txIds].sort(compareCodeUnits),
      })
    }
  }

  const collisions: CandidateCollision[] = [...collisionsByContribution.entries()]
    .sort(([a], [b]) => compareCodeUnits(a, b))
    .map(([contributionId, info]) => ({
      contributionId,
      referenceCode: info.referenceCode,
      transactionIds: info.sortedTxIds,
      conflictingTransactionIds: info.sortedTxIds,
    }))

  // Finalize collision flags, strict batchEligible gating, and batch summary
  let blockedCount = 0
  let highConfidenceCount = 0
  let mediumConfidenceCount = 0
  let lowConfidenceCount = 0
  let noSuggestionCount = 0
  let collisionCount = 0
  let splitClusterCount = 0
  let batchEligibleAmountVnd = 0n
  let piiRedactedMemoCount = 0
  const batchEligibleTransactionIds: string[] = []

  const items: SmartUnmatchedItem<T, C>[] = draftItems.map((item) => {
    if (item.redactedMemo.hasRedactions) piiRedactedMemoCount += 1

    if (item.matchBlocked !== null) {
      blockedCount += 1
      return item
    }

    let candidateCollision: CandidateCollision | null = null
    if (item.topSuggestion !== null) {
      const col = collisionsByContribution.get(item.topSuggestion.contributionId)
      if (col) {
        candidateCollision = {
          contributionId: item.topSuggestion.contributionId,
          referenceCode: col.referenceCode,
          transactionIds: col.sortedTxIds,
          conflictingTransactionIds: col.sortedTxIds.filter((id) => id !== item.transactionId),
        }
        collisionCount += 1
      }
    }

    const runnerUp = runnerUpByTxId.get(item.transactionId) ?? null
    const batchEligible = isBatchEligibleSuggestion(
      item.txAmountVnd,
      item.topSuggestion,
      runnerUp,
      item.matchBlocked,
      candidateCollision
    )

    if (item.topConfidence === "high") highConfidenceCount += 1
    else if (item.topConfidence === "medium") mediumConfidenceCount += 1
    else if (item.topConfidence === "low") lowConfidenceCount += 1
    else noSuggestionCount += 1

    if (item.topSuggestion && item.topSuggestion.splitCluster !== null) {
      splitClusterCount += 1
    }

    if (batchEligible) {
      batchEligibleTransactionIds.push(item.transactionId)
      if (item.txAmountVnd !== null) batchEligibleAmountVnd += item.txAmountVnd
    }

    return {
      ...item,
      candidateCollision,
      batchEligible,
    }
  })

  return {
    items,
    collisions,
    batchEligibleTransactionIds,
    summary: {
      totalCount: items.length,
      blockedCount,
      highConfidenceCount,
      mediumConfidenceCount,
      lowConfidenceCount,
      noSuggestionCount,
      collisionCount,
      splitClusterCount,
      batchEligibleCount: batchEligibleTransactionIds.length,
      batchEligibleAmountVnd,
      piiRedactedMemoCount,
    },
  }
}

// ---------------------------------------------------------------------------
// RSC / JSON Serialization Helpers
// ---------------------------------------------------------------------------

/** Serializes a `SmartMatchSuggestion` into a plain JSON/RSC-safe DTO with stringified BigInt amounts. */
export function serializeSmartSuggestion(suggestion: SmartMatchSuggestion): SerializedSmartMatchSuggestion {
  const intended = tryToBigIntVnd(suggestion.candidate.intended_amount) ?? 0n
  const received = tryToBigIntVnd(suggestion.candidate.received_amount) ?? 0n
  const refunded = tryToBigIntVnd(suggestion.candidate.refunded_amount) ?? 0n

  return {
    contributionId: suggestion.contributionId,
    referenceCode: suggestion.referenceCode,
    candidateKind: suggestion.candidate.kind,
    candidateStatus: suggestion.candidate.status,
    candidateName: suggestion.candidate.public_name ?? suggestion.candidate.guest_name,
    candidateIsAnonymous: suggestion.candidate.is_anonymous,
    candidateCreatedAt: suggestion.candidate.created_at,
    intendedAmountVndStr: intended.toString(),
    receivedAmountVndStr: received.toString(),
    refundedAmountVndStr: refunded.toString(),
    score: suggestion.score,
    confidence: suggestion.confidence,
    reasons: [...suggestion.reasons],
    exactAmount: suggestion.exactAmount,
    remainingDueVndStr: suggestion.remainingDueVnd.toString(),
    deltaVndStr: suggestion.deltaVnd.toString(),
    formattedDeltaVnd: suggestion.formattedDeltaVnd,
    timeDiffMs: suggestion.timeDiffMs,
    repairedFromToken: suggestion.repairedFromToken,
    splitCluster: suggestion.splitCluster
      ? {
          transactionIds: [...suggestion.splitCluster.transactionIds],
          peerTransactionIds: [...suggestion.splitCluster.peerTransactionIds],
          clusterTotalVndStr: suggestion.splitCluster.clusterTotalVnd.toString(),
          clusterSize: suggestion.splitCluster.clusterSize,
          basis: suggestion.splitCluster.basis,
        }
      : null,
  }
}

/** Serializes a `SmartUnmatchedItem` into a plain JSON/RSC-safe DTO. */
export function serializeSmartUnmatchedItem(item: SmartUnmatchedItem): SerializedSmartUnmatchedItem {
  const serializedSuggestions = item.suggestions.map(serializeSmartSuggestion)
  return {
    transactionId: item.transactionId,
    txAmountVndStr: item.txAmountVnd !== null ? item.txAmountVnd.toString() : null,
    matchBlocked: item.matchBlocked,
    redactedMemo: { ...item.redactedMemo },
    suggestions: serializedSuggestions,
    topSuggestion: serializedSuggestions[0] ?? null,
    topConfidence: item.topConfidence,
    candidateCollision: item.candidateCollision
      ? {
          contributionId: item.candidateCollision.contributionId,
          referenceCode: item.candidateCollision.referenceCode,
          transactionIds: [...item.candidateCollision.transactionIds],
          conflictingTransactionIds: [...item.candidateCollision.conflictingTransactionIds],
        }
      : null,
    batchEligible: item.batchEligible,
  }
}

/** Serializes an entire `SmartUnmatchedBatchResult` for safe Next.js RSC -> Client Component props. */
export function serializeSmartUnmatchedBatch(result: SmartUnmatchedBatchResult): SerializedSmartUnmatchedBatchResult {
  return {
    items: result.items.map(serializeSmartUnmatchedItem),
    collisions: result.collisions.map((c) => ({
      contributionId: c.contributionId,
      referenceCode: c.referenceCode,
      transactionIds: [...c.transactionIds],
      conflictingTransactionIds: [...c.conflictingTransactionIds],
    })),
    batchEligibleTransactionIds: [...result.batchEligibleTransactionIds],
    summary: {
      totalCount: result.summary.totalCount,
      blockedCount: result.summary.blockedCount,
      highConfidenceCount: result.summary.highConfidenceCount,
      mediumConfidenceCount: result.summary.mediumConfidenceCount,
      lowConfidenceCount: result.summary.lowConfidenceCount,
      noSuggestionCount: result.summary.noSuggestionCount,
      collisionCount: result.summary.collisionCount,
      splitClusterCount: result.summary.splitClusterCount,
      batchEligibleCount: result.summary.batchEligibleCount,
      batchEligibleAmountVndStr: result.summary.batchEligibleAmountVnd.toString(),
      piiRedactedMemoCount: result.summary.piiRedactedMemoCount,
    },
  }
}
