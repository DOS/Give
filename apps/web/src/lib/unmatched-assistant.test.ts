import { describe, expect, it } from "vitest"

import type { MatchCandidate, UnmatchedRow } from "./reconciliation"
import { makeReferenceCode } from "./statement-checker/reconciliation-matcher"
import {
  buildSmartUnmatchedSuggestions,
  computeRemainingDueVnd,
  damerauLevenshteinDistance,
  formatBigIntVnd,
  formatSignedDeltaVnd,
  isNearAmountVnd,
  MAX_GV_TOKENS_PER_MEMO,
  normalizeOcrConfusables,
  redactUnmatchedMemo,
  repairSingleCharChecksum,
  serializeSmartUnmatchedBatch,
  SMART_CONFIDENCE_LABELS,
  SMART_CONFIDENCES,
  SMART_MATCH_REASON_LABELS,
  SMART_MATCH_REASONS,
  toBigIntVnd,
  tryToBigIntVnd,
  type SmartMatchCandidateInput,
  type SmartUnmatchedTransactionInput,
} from "./unmatched-assistant"

const OWNER = "11111111-1111-4111-8111-111111111111"
const OTHER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACCOUNT = "33333333-3333-4333-8333-333333333333"

const VALID_CODE_A = makeReferenceCode("7K2M9Q")
const VALID_CODE_B = makeReferenceCode("8S26UV")

function makeTx(overrides: Partial<UnmatchedRow> = {}): UnmatchedRow {
  return {
    id: "tx-1",
    campaign_id: CAMPAIGN,
    receiving_account_id: ACCOUNT,
    provider_tx_id: "FT261110001",
    asset: "VND",
    amount: 200_000,
    booked_at: "2026-11-10T04:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN KHOAN UNG HO",
    counterparty_name: "NGUYEN VAN AN",
    counterparty_account_masked: "****1234",
    source: "statement_import",
    after_close: false,
    account_owner_id: OWNER,
    binding_account_id: ACCOUNT,
    returned_explanation: null,
    ...overrides,
  }
}

function makeCandidate(overrides: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    id: "cand-1",
    kind: "donation",
    reference_code: VALID_CODE_A,
    intended_amount: 200_000,
    received_amount: 0,
    refunded_amount: 0,
    status: "awaiting_transfer",
    public_name: "Nguyễn Văn An",
    guest_name: null,
    is_anonymous: false,
    created_at: "2026-11-10T02:00:00.000Z",
    contributor_user_id: null,
    ...overrides,
  }
}

describe("unmatched-assistant BigInt money math", () => {
  it("converts exact integer VND safely and fails closed on decimals, NaN, Infinity, or unsafe JS integers", () => {
    expect(toBigIntVnd(0)).toBe(0n)
    expect(toBigIntVnd(-0)).toBe(0n)
    expect(toBigIntVnd(500_000)).toBe(500_000n)
    expect(toBigIntVnd(9007199254740995n)).toBe(9007199254740995n)
    expect(toBigIntVnd(" 9007199254740995 ")).toBe(9007199254740995n)
    expect(toBigIntVnd("-250000")).toBe(-250_000n)

    expect(() => toBigIntVnd(Number.NaN)).toThrow(RangeError)
    expect(() => toBigIntVnd(Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => toBigIntVnd(123.45)).toThrow(RangeError)
    expect(() => toBigIntVnd(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError)
    expect(() => toBigIntVnd("12.34")).toThrow(RangeError)
    expect(() => toBigIntVnd("1e6")).toThrow(RangeError)
    expect(() => toBigIntVnd("")).toThrow(RangeError)

    expect(tryToBigIntVnd("9007199254740995")).toBe(9007199254740995n)
    expect(tryToBigIntVnd(null)).toBeNull()
    expect(tryToBigIntVnd("12.34")).toBeNull()
    expect(tryToBigIntVnd(Number.NaN)).toBeNull()
  })

  it("formats arbitrary-precision BigInt VND and signed deltas without floating-point drift", () => {
    expect(formatBigIntVnd(0n)).toBe("0 ₫")
    expect(formatBigIntVnd(1_500_000n)).toBe("1.500.000 ₫")
    expect(formatBigIntVnd(-20_000n)).toBe("-20.000 ₫")
    expect(formatBigIntVnd(9007199254740995n)).toBe("9.007.199.254.740.995 ₫")

    expect(formatSignedDeltaVnd(0n)).toBe("0 ₫")
    expect(formatSignedDeltaVnd(5_000n)).toBe("+5.000 ₫")
    expect(formatSignedDeltaVnd(-5_000n)).toBe("-5.000 ₫")
    expect(formatSignedDeltaVnd(-1n)).toBe("-1 ₫")
  })

  it("computes remainingDueVnd with BigInt precision for donations, pledges, and > MAX_SAFE_INTEGER", () => {
    expect(computeRemainingDueVnd(makeCandidate({ intended_amount: 500_000, received_amount: 200_000 }))).toBe(300_000n)
    // Refunded donation is never owed back
    expect(
      computeRemainingDueVnd(makeCandidate({ intended_amount: 500_000, received_amount: 0, refunded_amount: 50_000 }))
    ).toBe(0n)

    // Partially paid pledge with refund: intended - (received - refunded) = 500k - (400k - 100k) = 200k
    expect(
      computeRemainingDueVnd(
        makeCandidate({
          kind: "pledge",
          status: "partially_paid",
          intended_amount: 500_000,
          received_amount: 400_000,
          refunded_amount: 100_000,
        })
      )
    ).toBe(200_000n)

    // Settled paid pledge never waits again even after refund
    expect(
      computeRemainingDueVnd(
        makeCandidate({
          kind: "pledge",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
          refunded_amount: 200_000,
        })
      )
    ).toBe(0n)

    // Precision beyond Number.MAX_SAFE_INTEGER (9007199254740995 vs 9007199254740994 -> exact -1n delta!)
    const hugeCandidate: SmartMatchCandidateInput = {
      ...makeCandidate(),
      intended_amount: "9007199254740995",
      received_amount: "0",
      refunded_amount: "0",
    }
    const hugeTxExact: SmartUnmatchedTransactionInput = {
      ...makeTx(),
      id: "tx-huge-exact",
      amount: "9007199254740995",
      description: VALID_CODE_A,
    }
    const hugeTxOffByOne: SmartUnmatchedTransactionInput = {
      ...makeTx(),
      id: "tx-huge-off",
      amount: "9007199254740994",
      description: VALID_CODE_A,
    }

    const resExact = buildSmartUnmatchedSuggestions([hugeTxExact], [hugeCandidate])
    expect(resExact.items[0].topSuggestion?.remainingDueVnd).toBe(9007199254740995n)
    expect(resExact.items[0].topSuggestion?.deltaVnd).toBe(0n)
    expect(resExact.items[0].topSuggestion?.exactAmount).toBe(true)
    expect(resExact.items[0].batchEligible).toBe(true)

    const resOff = buildSmartUnmatchedSuggestions([hugeTxOffByOne], [hugeCandidate])
    expect(resOff.items[0].topSuggestion?.deltaVnd).toBe(-1n)
    expect(resOff.items[0].topSuggestion?.formattedDeltaVnd).toBe("-1 ₫")
    expect(resOff.items[0].topSuggestion?.exactAmount).toBe(false)
    expect(resOff.items[0].topSuggestion?.reasons).toContain("near_amount")
    expect(resOff.items[0].batchEligible).toBe(false)
  })

  it("evaluates integer BigInt near-amount tolerance (<= 20,000 VND or <= 500 bps) with zero floats", () => {
    // Exact match is NOT near_amount
    expect(isNearAmountVnd(200_000n, 200_000n)).toBe(false)
    // Absolute <= 20,000 VND tolerance (bank transfer fees)
    expect(isNearAmountVnd(180_000n, 200_000n)).toBe(true)
    expect(isNearAmountVnd(220_000n, 200_000n)).toBe(true)
    expect(isNearAmountVnd(179_999n, 200_000n)).toBe(false)
    // 5% (500 bps) exact integer tolerance for larger donations
    expect(isNearAmountVnd(950_000n, 1_000_000n)).toBe(true)
    expect(isNearAmountVnd(1_050_000n, 1_000_000n)).toBe(true)
    expect(isNearAmountVnd(949_999n, 1_000_000n)).toBe(false)
    // Non-positive guards
    expect(isNearAmountVnd(0n, 200_000n)).toBe(false)
    expect(isNearAmountVnd(200_000n, 0n)).toBe(false)
  })
})

describe("unmatched-assistant upgraded GV code engine (OCR, Damerau-Levenshtein, mod-31)", () => {
  it("computes true Damerau-Levenshtein distance with adjacent transposition cost = 1", () => {
    expect(damerauLevenshteinDistance("A7K3M9P", "A7K3M9P")).toBe(0)
    expect(damerauLevenshteinDistance("A7K3MP9", "A7K3M9P", 2)).toBe(1)
    expect(damerauLevenshteinDistance("ABCD", "BADC", 2)).toBe(2)
    expect(damerauLevenshteinDistance("ABCDEF", "XYZ123", 2)).toBeGreaterThan(2)
  })

  it("normalizes OCR confusable groups (0/O, 1/I/L, 8/B, 5/S, 2/Z, 6/G, U/V)", () => {
    expect(normalizeOcrConfusables("0O1IL8B5S2Z6GUV")).toBe("OO11188552266VV")
    expect(normalizeOcrConfusables("8S26UV")).toBe(normalizeOcrConfusables("B5ZGVU"))
  })

  it("repairs single-character OCR corruptions and adjacent transpositions via mod-31 checksum", () => {
    // Already checksum-valid code needs no repair
    expect(repairSingleCharChecksum(VALID_CODE_A)).toEqual([])

    // Out-of-alphabet char ('Q' -> 'O' or '0') repairs UNIQUELY to VALID_CODE_A
    const withLetterO = VALID_CODE_A.replace("Q", "O")
    const withDigitZero = VALID_CODE_A.replace("Q", "0")
    expect(repairSingleCharChecksum(withLetterO)).toEqual([VALID_CODE_A])
    expect(repairSingleCharChecksum(withDigitZero)).toEqual([VALID_CODE_A])

    // Out-of-alphabet '1' / 'I' / 'L' replacing '7' repairs UNIQUELY
    expect(repairSingleCharChecksum(VALID_CODE_A.replace("7", "1"))).toEqual([VALID_CODE_A])
    expect(repairSingleCharChecksum(VALID_CODE_A.replace("7", "I"))).toEqual([VALID_CODE_A])
    expect(repairSingleCharChecksum(VALID_CODE_A.replace("7", "L"))).toEqual([VALID_CODE_A])

    // Single adjacent transposition ('9Q' -> 'Q9') repairs to include VALID_CODE_A
    const transposed = VALID_CODE_A.slice(0, 6) + VALID_CODE_A[7] + VALID_CODE_A[6] + VALID_CODE_A[8]
    expect(repairSingleCharChecksum(transposed)).toContain(VALID_CODE_A)

    // Two out-of-alphabet chars cannot be repaired by a single substitution
    expect(repairSingleCharChecksum("GV012M9Q3")).toEqual([])
  })

  it("matches separator-wrapped, glued, checksum-repaired, OCR-confusable, and transposed GV codes", () => {
    const candA = makeCandidate({ id: "cand-a", reference_code: VALID_CODE_A, public_name: null })
    const candB = makeCandidate({
      id: "cand-b",
      reference_code: VALID_CODE_B,
      intended_amount: 350_000,
      public_name: null,
    })

    // 1. Bank delimiters (: / _ - .) and spaces -> exact_code
    for (const memo of [
      `GV:${VALID_CODE_A.slice(2, 6)}/${VALID_CODE_A.slice(6)}`,
      `GV_${VALID_CODE_A.slice(2, 6)}_${VALID_CODE_A.slice(6)}`,
      `CK GV-${VALID_CODE_A.slice(2, 5)}-${VALID_CODE_A.slice(5)}`,
      `G V ${VALID_CODE_A.slice(2, 6)}.${VALID_CODE_A.slice(6)} OK`,
      `UNGHO${VALID_CODE_A}CAMON`,
    ]) {
      const res = buildSmartUnmatchedSuggestions(
        [makeTx({ description: memo, counterparty_name: null, amount: 150_000 })],
        [candA]
      )
      expect(res.items[0].topSuggestion?.reasons).toContain("exact_code")
    }

    // 2. Glued memo with single OCR corruption ('Q' -> 'O') -> checksum_repaired_code
    const gluedCorrupt = `UNGHO${VALID_CODE_A.replace("Q", "O")}TKS`
    const repairedRes = buildSmartUnmatchedSuggestions(
      [makeTx({ description: gluedCorrupt, counterparty_name: null, amount: 200_000 })],
      [candA]
    )
    expect(repairedRes.items[0].topSuggestion?.reasons).toContain("checksum_repaired_code")
    expect(repairedRes.items[0].topSuggestion?.repairedFromToken).toBe(VALID_CODE_A.replace("Q", "O"))
    expect(repairedRes.items[0].batchEligible).toBe(true)

    // 3. Multi-character OCR confusable substitution (8->B, S->5, 2->Z, 6->G, U->V, V->U) -> ocr_code_hint
    const ocrHeavy = `GVB5ZGVU${VALID_CODE_B[8]}`
    const ocrRes = buildSmartUnmatchedSuggestions(
      [makeTx({ description: `FT99 ${ocrHeavy} UNG HO`, counterparty_name: null, amount: 350_000 })],
      [candB]
    )
    expect(ocrRes.items[0].topSuggestion?.reasons).toContain("ocr_code_hint")
    expect(ocrRes.items[0].topSuggestion?.reasons).toContain("exact_amount")
    expect(ocrRes.items[0].batchEligible).toBe(true)

    // 4. Glued synthetic 1-char typo -> ocr_code_hint
    const syntheticCand = makeCandidate({ id: "cand-syn", reference_code: "GVA7K3M9P", public_name: null })
    const gluedTypo = buildSmartUnmatchedSuggestions(
      [makeTx({ description: "UNGHOGVA7K3M9X", counterparty_name: null, amount: 150_000 })],
      [syntheticCand]
    )
    expect(gluedTypo.items[0].topSuggestion?.reasons).toContain("ocr_code_hint")
  })
})

describe("unmatched-assistant partial payments & 2-3 transaction split clusters", () => {
  it("detects 2-tx and 3-tx split clusters from the same counterparty and by GV hint, without self-pairing", () => {
    const cand1M = makeCandidate({
      id: "cand-1m",
      reference_code: VALID_CODE_A,
      intended_amount: 1_000_000,
      public_name: "Nguyễn Văn An",
    })
    const cand500k = makeCandidate({
      id: "cand-500k",
      reference_code: VALID_CODE_B,
      intended_amount: 500_000,
      public_name: "Trần Thị Bình",
    })

    // 2-tx split from same counterparty: 400k + 600k = 1,000,000
    const txA1 = makeTx({
      id: "tx-a1",
      amount: 400_000,
      description: "UNG HO DOT 1",
      counterparty_name: "NGUYEN VAN AN",
      booked_at: "2026-11-10T03:00:00.000Z",
    })
    const txA2 = makeTx({
      id: "tx-a2",
      amount: 600_000,
      description: "UNG HO DOT 2",
      counterparty_name: "NGUYEN VAN AN",
      booked_at: "2026-11-10T05:00:00.000Z",
    })

    // 3-tx split with duplicate amounts from same counterparty: 200k + 200k + 100k = 500,000
    const txB1 = makeTx({
      id: "tx-b1",
      amount: 200_000,
      description: "CHUYEN LAN 1",
      counterparty_name: "TRAN THI BINH",
      booked_at: "2026-11-10T03:00:00.000Z",
    })
    const txB2 = makeTx({
      id: "tx-b2",
      amount: 200_000,
      description: "CHUYEN LAN 2",
      counterparty_name: "TRAN THI BINH",
      booked_at: "2026-11-10T03:30:00.000Z",
    })
    const txB3 = makeTx({
      id: "tx-b3",
      amount: 100_000,
      description: "CHUYEN LAN 3",
      counterparty_name: "TRAN THI BINH",
      booked_at: "2026-11-10T04:00:00.000Z",
    })

    const res = buildSmartUnmatchedSuggestions([txA1, txA2, txB1, txB2, txB3], [cand1M, cand500k])

    const itemA1 = res.items.find((i) => i.transactionId === "tx-a1")!
    expect(itemA1.topSuggestion?.contributionId).toBe("cand-1m")
    expect(itemA1.topSuggestion?.reasons).toContain("split_cluster")
    expect(itemA1.topSuggestion?.reasons).toContain("partial_amount")
    expect(itemA1.topSuggestion?.deltaVnd).toBe(-600_000n)
    expect(itemA1.topSuggestion?.splitCluster).toEqual({
      transactionIds: ["tx-a1", "tx-a2"],
      peerTransactionIds: ["tx-a2"],
      clusterTotalVnd: 1_000_000n,
      clusterSize: 2,
      basis: "counterparty_name",
    })
    // Split clusters NEVER auto-qualify for batchEligible
    expect(itemA1.batchEligible).toBe(false)

    const itemB2 = res.items.find((i) => i.transactionId === "tx-b2")!
    expect(itemB2.topSuggestion?.contributionId).toBe("cand-500k")
    expect(itemB2.topSuggestion?.splitCluster).toEqual({
      transactionIds: ["tx-b1", "tx-b2", "tx-b3"],
      peerTransactionIds: ["tx-b1", "tx-b3"],
      clusterTotalVnd: 500_000n,
      clusterSize: 3,
      basis: "counterparty_name",
    })
    expect(itemB2.batchEligible).toBe(false)
    expect(res.summary.splitClusterCount).toBe(5)

    // GV-hint split cluster across two different family accounts
    const gvSplit = buildSmartUnmatchedSuggestions(
      [
        makeTx({ id: "tx-gv-1", amount: 500_000, counterparty_name: "VO VAN A", description: VALID_CODE_A }),
        makeTx({ id: "tx-gv-2", amount: 500_000, counterparty_name: "LE THI B", description: VALID_CODE_A }),
      ],
      [cand1M]
    )
    expect(gvSplit.items[0].topSuggestion?.splitCluster?.basis).toBe("gv_code_hint")
    expect(gvSplit.items[0].topSuggestion?.splitCluster?.clusterTotalVnd).toBe(1_000_000n)
    expect(gvSplit.items[0].batchEligible).toBe(false)

    // Small anonymous transfer with NO code/name/cluster MUST NOT spuriously match larger donations
    const anonSmall = buildSmartUnmatchedSuggestions(
      [makeTx({ id: "tx-small", amount: 50_000, counterparty_name: "PHAM VAN LA", description: "UNG HO" })],
      [cand1M]
    )
    expect(anonSmall.items[0].suggestions).toEqual([])
  })

  it("handles 100 transactions from the same counterparty deterministically without combinatorial explosion", () => {
    const cand = makeCandidate({ id: "cand-cap", intended_amount: 300_000, public_name: null })
    const txs = Array.from({ length: 100 }, (_, idx) =>
      makeTx({
        id: `tx-${String(idx).padStart(3, "0")}`,
        amount: idx % 2 === 0 ? 100_000 : 200_000,
        description: null,
        counterparty_name: "NGUYEN VAN AN",
        booked_at: new Date(Date.parse("2026-11-10T02:00:00.000Z") + idx * 60_000).toISOString(),
      })
    )
    const first = buildSmartUnmatchedSuggestions(txs, [cand])
    const second = buildSmartUnmatchedSuggestions(txs, [cand])
    expect(first.items).toHaveLength(100)
    expect(first.items.map((i) => i.topSuggestion?.splitCluster?.transactionIds)).toEqual(
      second.items.map((i) => i.topSuggestion?.splitCluster?.transactionIds)
    )
  })
})

describe("unmatched-assistant 1-to-1 collision detection & strict batchEligible gating", () => {
  it("flags colliding top candidates, gates batchEligible strictly, and suppresses blocked transactions", () => {
    const candShared = makeCandidate({
      id: "cand-shared",
      reference_code: VALID_CODE_A,
      intended_amount: 200_000,
      public_name: "Nguyễn Văn An",
    })
    const candUnique = makeCandidate({
      id: "cand-unique",
      reference_code: VALID_CODE_B,
      intended_amount: 300_000,
      public_name: "Lê Thị Mai",
    })
    const candFarDate = makeCandidate({
      id: "cand-far",
      reference_code: makeReferenceCode("4P8N3R"),
      intended_amount: 450_000,
      public_name: null,
      created_at: "2026-09-01T00:00:00.000Z",
    })

    // Two non-blocked txs colliding on cand-shared
    const txCol1 = makeTx({
      id: "tx-col-1",
      amount: 200_000,
      description: `UNG HO ${VALID_CODE_A}`,
      counterparty_name: "NGUYEN VAN AN",
    })
    const txCol2 = makeTx({
      id: "tx-col-2",
      amount: 200_000,
      description: `CK ${VALID_CODE_A}`,
      counterparty_name: "NGUYEN VAN AN",
    })

    // Clean 1-to-1 high-confidence exact-amount match -> batchEligible: true
    const txBatchOk = makeTx({
      id: "tx-batch-ok",
      amount: 300_000,
      description: "UNG HO",
      counterparty_name: "LE THI MAI",
    })

    // Blocked via #119/#148 owner mismatch -> suggestions suppressed, NEVER causes collision with tx-batch-ok
    const txBlocked = makeTx({
      id: "tx-blocked",
      amount: 300_000,
      description: VALID_CODE_B,
      counterparty_name: "LE THI MAI",
      account_owner_id: OTHER,
    })

    // Medium confidence only (exact_amount + far date, score = 50 < 60) -> batchEligible: false
    const txMedium = makeTx({
      id: "tx-medium",
      amount: 450_000,
      description: "CHUYEN TIEN",
      counterparty_name: "KHACH HANG",
    })

    // High confidence exact_code but wrong amount (delta !== 0n) -> batchEligible: false
    const candMismatchAmt = makeCandidate({
      id: "cand-mismatch",
      reference_code: makeReferenceCode("9W5T6X"),
      intended_amount: 500_000,
      public_name: null,
    })
    const txWrongAmt = makeTx({
      id: "tx-wrong-amt",
      amount: 490_000,
      description: candMismatchAmt.reference_code,
      counterparty_name: null,
    })

    // Non-VND asset -> skips VND amount matching & never batchEligible
    const txUsdc = makeTx({
      id: "tx-usdc",
      asset: "USDC",
      amount: 300_000,
      description: null,
      counterparty_name: null,
    })

    const result = buildSmartUnmatchedSuggestions(
      [txCol1, txCol2, txBatchOk, txBlocked, txMedium, txWrongAmt, txUsdc],
      [candShared, candUnique, candFarDate, candMismatchAmt],
      { organizerId: OWNER, viewerId: OWNER }
    )

    const col1 = result.items.find((i) => i.transactionId === "tx-col-1")!
    const col2 = result.items.find((i) => i.transactionId === "tx-col-2")!
    expect(col1.candidateCollision).toEqual({
      contributionId: "cand-shared",
      referenceCode: VALID_CODE_A,
      transactionIds: ["tx-col-1", "tx-col-2"],
      conflictingTransactionIds: ["tx-col-2"],
    })
    expect(col2.candidateCollision?.conflictingTransactionIds).toEqual(["tx-col-1"])
    expect(col1.batchEligible).toBe(false)
    expect(col2.batchEligible).toBe(false)
    expect(result.collisions).toHaveLength(1)

    const batchOk = result.items.find((i) => i.transactionId === "tx-batch-ok")!
    expect(batchOk.candidateCollision).toBeNull()
    expect(batchOk.topConfidence).toBe("high")
    expect(batchOk.batchEligible).toBe(true)

    const blocked = result.items.find((i) => i.transactionId === "tx-blocked")!
    expect(blocked.matchBlocked).toContain("hi@give.vn")
    expect(blocked.suggestions).toEqual([])
    expect(blocked.batchEligible).toBe(false)

    const medium = result.items.find((i) => i.transactionId === "tx-medium")!
    expect(medium.topConfidence).toBe("medium")
    expect(medium.batchEligible).toBe(false)

    const wrongAmt = result.items.find((i) => i.transactionId === "tx-wrong-amt")!
    expect(wrongAmt.topConfidence).toBe("high")
    expect(wrongAmt.topSuggestion?.deltaVnd).toBe(-10_000n)
    expect(wrongAmt.batchEligible).toBe(false)

    const usdc = result.items.find((i) => i.transactionId === "tx-usdc")!
    expect(usdc.txAmountVnd).toBeNull()
    expect(usdc.batchEligible).toBe(false)

    expect(result.batchEligibleTransactionIds).toEqual(["tx-batch-ok"])
    expect(result.summary.batchEligibleCount).toBe(1)
    expect(result.summary.batchEligibleAmountVnd).toBe(300_000n)
    expect(result.summary.blockedCount).toBe(1)
    expect(result.summary.collisionCount).toBe(2)
  })

  it("blocks batchEligible for non-VND, zero, and negative txs with exact_code against settled candidates", () => {
    const settledDonation = makeCandidate({
      id: "cand-settled-donation",
      kind: "donation",
      status: "received",
      reference_code: VALID_CODE_A,
      intended_amount: 500_000,
      received_amount: 500_000,
      refunded_amount: 0,
      public_name: null,
    })
    const settledPledge = makeCandidate({
      id: "cand-settled-pledge",
      kind: "pledge",
      status: "paid",
      reference_code: VALID_CODE_B,
      intended_amount: 300_000,
      received_amount: 300_000,
      refunded_amount: 0,
      public_name: null,
    })

    const txUsdc = makeTx({
      id: "tx-usdc-exact",
      asset: "USDC",
      amount: 500_000,
      description: `UNG HO ${VALID_CODE_A}`,
      counterparty_name: null,
    })
    const txZero = makeTx({
      id: "tx-zero-exact",
      asset: "VND",
      amount: 0,
      description: `UNG HO ${VALID_CODE_B}`,
      counterparty_name: null,
    })
    const txNegative: SmartUnmatchedTransactionInput = {
      ...makeTx({
        id: "tx-neg-exact",
        asset: "VND",
        description: `UNG HO ${VALID_CODE_A}`,
        counterparty_name: null,
      }),
      amount: -50_000,
    }

    const resUsdc = buildSmartUnmatchedSuggestions([txUsdc], [settledDonation])
    expect(resUsdc.items[0].txAmountVnd).toBeNull()
    expect(resUsdc.items[0].topSuggestion?.reasons).toContain("exact_code")
    expect(resUsdc.items[0].topSuggestion?.remainingDueVnd).toBe(0n)
    expect(resUsdc.items[0].topSuggestion?.exactAmount).toBe(false)
    expect(resUsdc.items[0].batchEligible).toBe(false)

    const resZero = buildSmartUnmatchedSuggestions([txZero], [settledPledge])
    expect(resZero.items[0].txAmountVnd).toBeNull()
    expect(resZero.items[0].topSuggestion?.reasons).toContain("exact_code")
    expect(resZero.items[0].topSuggestion?.remainingDueVnd).toBe(0n)
    expect(resZero.items[0].batchEligible).toBe(false)

    const resNeg = buildSmartUnmatchedSuggestions([txNegative], [settledDonation])
    expect(resNeg.items[0].txAmountVnd).toBeNull()
    expect(resNeg.items[0].topSuggestion?.reasons).toContain("exact_code")
    expect(resNeg.items[0].batchEligible).toBe(false)
  })

  it("rejects exact_amount + date_close alone from batchEligible without code or name identity", () => {
    const anonCand = makeCandidate({
      id: "cand-anon-close",
      reference_code: makeReferenceCode("6N4P8R"),
      intended_amount: 250_000,
      public_name: null,
      created_at: "2026-11-10T01:00:00.000Z",
    })
    const tx = makeTx({
      id: "tx-amt-date-only",
      amount: 250_000,
      booked_at: "2026-11-10T04:00:00.000Z",
      description: "CHUYEN TIEN",
      counterparty_name: "KHACH LA",
    })

    const res = buildSmartUnmatchedSuggestions([tx], [anonCand])
    expect(res.items[0].topConfidence).toBe("high")
    expect(res.items[0].topSuggestion?.exactAmount).toBe(true)
    expect(res.items[0].topSuggestion?.reasons).toEqual(["exact_amount", "date_close"])
    expect(res.items[0].batchEligible).toBe(false)
    expect(res.batchEligibleTransactionIds).toEqual([])
  })

  it("rejects 1-to-many tied or ambiguous high-confidence exact-amount candidates from batchEligible", () => {
    const cand1 = makeCandidate({
      id: "cand-tie-1",
      reference_code: VALID_CODE_A,
      intended_amount: 350_000,
      public_name: "Tran Van Nam",
      created_at: "2026-11-10T01:00:00.000Z",
    })
    const cand2 = makeCandidate({
      id: "cand-tie-2",
      reference_code: VALID_CODE_B,
      intended_amount: 350_000,
      public_name: "Tran Van Nam",
      created_at: "2026-11-10T01:00:00.000Z",
    })
    const tx = makeTx({
      id: "tx-tied",
      amount: 350_000,
      booked_at: "2026-11-10T04:00:00.000Z",
      description: "UNG HO",
      counterparty_name: "TRAN VAN NAM",
    })

    const res = buildSmartUnmatchedSuggestions([tx], [cand1, cand2])
    expect(res.items[0].suggestions).toHaveLength(2)
    expect(res.items[0].suggestions[0].score).toBe(res.items[0].suggestions[1].score)
    expect(res.items[0].topConfidence).toBe("high")
    expect(res.items[0].batchEligible).toBe(false)

    // Must remain ineligible even when maxSuggestionsPerTx is capped to 1
    const resCap1 = buildSmartUnmatchedSuggestions([tx], [cand1, cand2], { maxSuggestionsPerTx: 1 })
    expect(resCap1.items[0].suggestions).toHaveLength(1)
    expect(resCap1.items[0].batchEligible).toBe(false)

    // Untied high-confidence exact-amount runner-up without exact_code is also ambiguous
    const candSlightlyOlder = makeCandidate({
      id: "cand-tie-3",
      reference_code: makeReferenceCode("4P8N3R"),
      intended_amount: 350_000,
      public_name: "Tran Van Nam",
      created_at: "2026-11-05T01:00:00.000Z",
    })
    const resAmbiguous = buildSmartUnmatchedSuggestions([tx], [cand1, candSlightlyOlder])
    expect(resAmbiguous.items[0].suggestions[0].score).toBeGreaterThan(resAmbiguous.items[0].suggestions[1].score)
    expect(resAmbiguous.items[0].suggestions[1].confidence).toBe("high")
    expect(resAmbiguous.items[0].suggestions[1].exactAmount).toBe(true)
    expect(resAmbiguous.items[0].batchEligible).toBe(false)
  })

  it("excludes blocked txs and >30-day pairs from split_cluster, and hardens direction/prototype/bounds", () => {
    // 1. Blocked tx excluded from split_cluster
    const candSplit = makeCandidate({
      id: "cand-split-guard",
      reference_code: makeReferenceCode("3M8K4P"),
      intended_amount: 500_000,
      public_name: "Le Thi Hoa",
      created_at: "2026-11-10T00:00:00.000Z",
    })
    const txPartOk = makeTx({
      id: "tx-part-ok",
      amount: 200_000,
      booked_at: "2026-11-10T02:00:00.000Z",
      description: "UNG HO",
      counterparty_name: "LE THI HOA",
    })
    const txPartBlocked = makeTx({
      id: "tx-part-blocked",
      amount: 300_000,
      booked_at: "2026-11-10T03:00:00.000Z",
      description: "UNG HO",
      counterparty_name: "LE THI HOA",
      account_owner_id: OTHER,
    })
    const blockedRes = buildSmartUnmatchedSuggestions([txPartOk, txPartBlocked], [candSplit], {
      organizerId: OWNER,
      viewerId: OWNER,
    })
    expect(blockedRes.items[0].topSuggestion?.reasons).not.toContain("split_cluster")
    expect(blockedRes.items[0].topSuggestion?.splitCluster).toBeNull()
    expect(blockedRes.summary.splitClusterCount).toBe(0)

    // 2. Pair booked > 30 days apart rejected as split_cluster
    const txEarly = makeTx({
      id: "tx-span-1",
      amount: 200_000,
      booked_at: "2026-10-01T00:00:00.000Z",
      description: "UNG HO",
      counterparty_name: "LE THI HOA",
    })
    const txLate = makeTx({
      id: "tx-span-2",
      amount: 300_000,
      booked_at: "2026-11-01T00:00:01.000Z",
      description: "UNG HO",
      counterparty_name: "LE THI HOA",
    })
    const spanRes = buildSmartUnmatchedSuggestions([txEarly, txLate], [candSplit])
    expect(spanRes.items[0].topSuggestion?.splitCluster).toBeNull()
    expect(spanRes.items[1].topSuggestion?.splitCluster).toBeNull()
    expect(spanRes.summary.splitClusterCount).toBe(0)

    // 3. Negative candidate amounts return 0n remaining due
    expect(
      computeRemainingDueVnd({
        kind: "donation",
        status: "pending",
        intended_amount: -100_000,
        received_amount: 0,
        refunded_amount: 0,
      })
    ).toBe(0n)
    expect(
      computeRemainingDueVnd({
        kind: "pledge",
        status: "payment_due",
        intended_amount: 500_000,
        received_amount: -10_000,
        refunded_amount: 0,
      })
    ).toBe(0n)
    expect(
      computeRemainingDueVnd({
        kind: "pledge",
        status: "payment_due",
        intended_amount: 500_000,
        received_amount: 0,
        refunded_amount: -10_000,
      })
    ).toBe(0n)

    // 4. Non-inbound direction is automatically blocked
    const txOutbound: SmartUnmatchedTransactionInput = {
      ...makeTx({ id: "tx-out", amount: 500_000, description: candSplit.reference_code }),
      direction: "out",
    }
    const outRes = buildSmartUnmatchedSuggestions([txOutbound], [candSplit])
    expect(outRes.items[0].matchBlocked).not.toBeNull()
    expect(outRes.items[0].suggestions).toEqual([])
    expect(outRes.items[0].batchEligible).toBe(false)

    // 5. Plain blockedByTxId object ignores inherited Object.prototype keys
    const txProtoId = makeTx({ id: "toString", amount: 500_000, description: candSplit.reference_code })
    const protoRes = buildSmartUnmatchedSuggestions([txProtoId], [candSplit], { blockedByTxId: {} })
    expect(protoRes.items[0].matchBlocked).toBeNull()
    expect(protoRes.items[0].batchEligible).toBe(true)

    // 6. Adversarial multi-KB memo with > MAX_GV_TOKENS_PER_MEMO fake GV tokens stays fast & finds exact code
    expect(MAX_GV_TOKENS_PER_MEMO).toBe(64)
    const noisyPrefix = Array.from({ length: 120 }, (_, i) => `GV234567${String(i % 10)}`).join(" ")
    const txAdversarial = makeTx({
      id: "tx-large-memo",
      amount: 500_000,
      description: `${noisyPrefix} ${candSplit.reference_code}`,
      counterparty_name: null,
    })
    const advRes = buildSmartUnmatchedSuggestions([txAdversarial], [candSplit])
    expect(advRes.items[0].topSuggestion?.reasons).toContain("exact_code")
    expect(advRes.items[0].batchEligible).toBe(true)
  })
})

describe("unmatched-assistant Decree 13 memo redaction, RSC serialization & Vietnamese labels", () => {
  it("redacts Vietnamese phone, CCCD/CMND, and bank accounts while preserving GV codes, dates, and VND", () => {
    const raw = `${VALID_CODE_A} NGAY 15/11/2026 TIEN 1.500.000 SDT 0901234567 CCCD 001203045678 TK 19038844551234`
    const redacted = redactUnmatchedMemo(raw)

    expect(redacted.hasRedactions).toBe(true)
    expect(redacted.piiRedactions).toBe(3)
    expect(redacted.maskedDescription).toContain(VALID_CODE_A)
    expect(redacted.maskedDescription).toContain("15/11/2026")
    expect(redacted.maskedDescription).toContain("1.500.000")
    expect(redacted.maskedDescription).toContain("09****567")
    expect(redacted.maskedDescription).toContain("0012****5678")
    expect(redacted.maskedDescription).toContain("****1234")
    expect(redacted.maskedDescription).not.toContain("0901234567")
    expect(redacted.maskedDescription).not.toContain("001203045678")
    expect(redacted.maskedDescription).not.toContain("19038844551234")

    expect(redactUnmatchedMemo(null)).toEqual({ maskedDescription: "", piiRedactions: 0, hasRedactions: false })
    expect(redactUnmatchedMemo("")).toEqual({ maskedDescription: "", piiRedactions: 0, hasRedactions: false })
    expect(redactUnmatchedMemo("UNG HO XAY TRUONG CHO EM")).toEqual({
      maskedDescription: "UNG HO XAY TRUONG CHO EM",
      piiRedactions: 0,
      hasRedactions: false,
    })

    const intlPhone = redactUnmatchedMemo("UNG HO +84 912 345 678")
    expect(intlPhone).toEqual({
      maskedDescription: "UNG HO 09****678",
      piiRedactions: 1,
      hasRedactions: true,
    })

    const cmnd9 = redactUnmatchedMemo("UNG HO CMND 123456789")
    expect(cmnd9).toEqual({
      maskedDescription: "UNG HO CMND 12****789",
      piiRedactions: 1,
      hasRedactions: true,
    })
  })

  it("serializes batch results cleanly for Next.js RSC -> Client props with zero BigInt values", () => {
    const tx: SmartUnmatchedTransactionInput = {
      ...makeTx(),
      id: "tx-rsc",
      amount: "9007199254740995",
      description: `${VALID_CODE_A} SDT 0901234567`,
    }
    const cand: SmartMatchCandidateInput = {
      ...makeCandidate(),
      intended_amount: "9007199254740995",
      received_amount: "0",
      refunded_amount: "0",
    }

    const batch = buildSmartUnmatchedSuggestions([tx], [cand])
    const serialized = serializeSmartUnmatchedBatch(batch)

    // Must serialize cleanly via JSON.stringify (no TypeError: Do not know how to serialize a BigInt)
    const json = JSON.stringify(serialized)
    const parsed = JSON.parse(json) as ReturnType<typeof serializeSmartUnmatchedBatch>

    expect(parsed.items[0].txAmountVndStr).toBe("9007199254740995")
    expect(parsed.items[0].topSuggestion?.remainingDueVndStr).toBe("9007199254740995")
    expect(parsed.items[0].topSuggestion?.deltaVndStr).toBe("0")
    expect(parsed.items[0].redactedMemo.hasRedactions).toBe(true)
    expect(parsed.items[0].redactedMemo.maskedDescription).not.toContain("0901234567")
    expect(parsed.summary.batchEligibleAmountVndStr).toBe("9007199254740995")
    expect(parsed.summary.piiRedactedMemoCount).toBe(1)
    expect(toBigIntVnd(parsed.summary.batchEligibleAmountVndStr)).toBe(9007199254740995n)
  })

  it("serializes non-null splitCluster and candidateCollision with zero BigInt values left", () => {
    const cand = makeCandidate({
      id: "cand-rsc-split",
      reference_code: VALID_CODE_B,
      intended_amount: 500_000,
      public_name: "Pham Thi Lan",
      created_at: "2026-11-10T00:00:00.000Z",
    })
    const tx1 = makeTx({
      id: "tx-rsc-split-1",
      amount: 150_000,
      booked_at: "2026-11-10T02:00:00.000Z",
      description: "UNG HO DOT 1",
      counterparty_name: "PHAM THI LAN",
    })
    const tx2 = makeTx({
      id: "tx-rsc-split-2",
      amount: 350_000,
      booked_at: "2026-11-10T03:00:00.000Z",
      description: "UNG HO DOT 2",
      counterparty_name: "PHAM THI LAN",
    })

    const batch = buildSmartUnmatchedSuggestions([tx1, tx2], [cand])
    const serialized = serializeSmartUnmatchedBatch(batch)
    const parsed = JSON.parse(JSON.stringify(serialized)) as ReturnType<typeof serializeSmartUnmatchedBatch>

    expect(parsed.collisions).toHaveLength(1)
    expect(parsed.collisions[0].conflictingTransactionIds).toEqual(["tx-rsc-split-1", "tx-rsc-split-2"])

    const item1 = parsed.items.find((i) => i.transactionId === "tx-rsc-split-1")!
    expect(item1.candidateCollision?.conflictingTransactionIds).toEqual(["tx-rsc-split-2"])
    expect(item1.topSuggestion?.splitCluster).toEqual({
      transactionIds: ["tx-rsc-split-1", "tx-rsc-split-2"],
      peerTransactionIds: ["tx-rsc-split-2"],
      clusterTotalVndStr: "500000",
      clusterSize: 2,
      basis: "counterparty_name",
    })
    expect(item1.batchEligible).toBe(false)
  })

  it("exports non-empty Vietnamese labels for every match reason and confidence tier", () => {
    for (const reason of SMART_MATCH_REASONS) {
      expect(SMART_MATCH_REASON_LABELS[reason].length).toBeGreaterThan(0)
    }
    for (const tier of SMART_CONFIDENCES) {
      expect(SMART_CONFIDENCE_LABELS[tier].length).toBeGreaterThan(0)
    }
  })
})
