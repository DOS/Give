import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import type { MatchCandidate, PaidBreakdown, UnmatchedRow } from "./reconciliation"
import { makeReferenceCode } from "./statement-checker/reconciliation-matcher"
import { buildSmartUnmatchedSuggestions, SMART_MATCH_REASON_LABELS, SMART_MATCH_REASONS } from "./unmatched-assistant"
import {
  anonymizeCandidatesForExport,
  buildUnmatchedAuditCsv,
  buildUnmatchedWorkbenchItems,
  CANDIDATE_CONFIDENCE_LABELS,
  CANDIDATE_REASON_LABELS,
  computeUnmatchedHealth,
  countActiveUnmatchedFilters,
  filterAndSortUnmatchedItems,
  hasActiveUnmatchedFilters,
  listUnmatchedPaginated,
  parseUnmatchedWorkbenchFilters,
  rankCandidatesForTransaction,
  UNMATCHED_AUDIT_CSV_HEADERS,
  UNMATCHED_QUERY_MAX_LENGTH,
  unmatchedExportFilename,
  unmatchedExportHref,
  unmatchedWorkbenchHref,
} from "./unmatched-workbench"
import { fakeDb, op, type Call } from "@/test/fake-db"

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
    reference_code: "GVA7K3M9P",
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

describe("unmatched workbench URL filters & href helpers", () => {
  it("validates filter and sort strictly against allowlists and trims/caps search query", () => {
    expect(parseUnmatchedWorkbenchFilters({})).toEqual({ filter: "all", q: "", sort: "newest" })
    expect(
      parseUnmatchedWorkbenchFilters({
        filter: "invalid",
        sort: "drop_table",
        q: ["  " + "a".repeat(UNMATCHED_QUERY_MAX_LENGTH + 25), "ignored"],
      })
    ).toEqual({
      filter: "all",
      sort: "newest",
      q: "a".repeat(UNMATCHED_QUERY_MAX_LENGTH),
    })

    expect(
      parseUnmatchedWorkbenchFilters({
        filter: ["suggested", "returned"],
        sort: ["amount_desc", "oldest"],
        q: "  GVA7K3M9P  ",
      })
    ).toEqual({
      filter: "suggested",
      sort: "amount_desc",
      q: "GVA7K3M9P",
    })

    // Invisible-only query normalizes to empty search without affecting PII search strings.
    const invisible = parseUnmatchedWorkbenchFilters({ q: "\u200b\u200c\uFEFF" })
    expect(invisible).toEqual({ filter: "all", q: "", sort: "newest" })
    expect(countActiveUnmatchedFilters(invisible)).toBe(0)
    expect(countActiveUnmatchedFilters({ filter: "all", q: "\u200b\u200c\uFEFF", sort: "newest" })).toBe(0)
    expect(parseUnmatchedWorkbenchFilters({ q: "0912\u200b345678" }).q).toBe("0912345678")
    // Caps search length by Unicode code points without splitting surrogate pairs (no lone surrogates).
    const emojiQuery = parseUnmatchedWorkbenchFilters({ q: "a" + "😀".repeat(UNMATCHED_QUERY_MAX_LENGTH + 5) }).q
    expect(Array.from(emojiQuery)).toHaveLength(UNMATCHED_QUERY_MAX_LENGTH)
    expect(emojiQuery).toBe("a" + "😀".repeat(UNMATCHED_QUERY_MAX_LENGTH - 1))
    expect(emojiQuery.isWellFormed()).toBe(true)
    const items = buildUnmatchedWorkbenchItems({
      transactions: [makeTx({ id: "tx-inv" })],
      candidates: [],
      organizerId: OWNER,
      viewerId: OWNER,
    })
    expect(filterAndSortUnmatchedItems(items, { filter: "all", q: "\u200b\u200c\uFEFF", sort: "newest" })).toHaveLength(
      1
    )
  })

  it("counts active filters and builds canonical workbench & zero-PII export URLs", () => {
    const defaults = parseUnmatchedWorkbenchFilters({})
    expect(countActiveUnmatchedFilters(defaults)).toBe(0)
    expect(hasActiveUnmatchedFilters(defaults)).toBe(false)
    expect(unmatchedWorkbenchHref(CAMPAIGN, defaults)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop`)
    expect(unmatchedExportHref(CAMPAIGN, defaults)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export`)

    const active = parseUnmatchedWorkbenchFilters({
      filter: "after_close",
      q: "Nguyễn Văn An 0901234567",
      sort: "amount_desc",
    })
    expect(countActiveUnmatchedFilters(active)).toBe(3)
    expect(hasActiveUnmatchedFilters(active)).toBe(true)
    expect(unmatchedWorkbenchHref(CAMPAIGN, active)).toContain("filter=after_close")
    expect(unmatchedWorkbenchHref(CAMPAIGN, active)).toContain("sort=amount_desc")
    expect(unmatchedWorkbenchHref(CAMPAIGN, active)).toContain("q=")

    // Export href strictly strips free-text `q` so names/memos never enter export URLs
    const expHref = unmatchedExportHref(CAMPAIGN, active)
    expect(expHref).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export?filter=after_close&sort=amount_desc`)
    expect(expHref).not.toContain("q=")
    expect(expHref).not.toContain("Nguyen")
  })

  it("builds safe ASCII Content-Disposition filenames", () => {
    expect(unmatchedExportFilename({ id: CAMPAIGN, slug: "Xây Trường Bản Mây!!!" })).toBe(
      "giao-dich-chua-khop-xay-truong-ban-may.csv"
    )
    expect(unmatchedExportFilename({ id: CAMPAIGN, slug: "quy-a" }, { filter: "after_close" })).toBe(
      "giao-dich-chua-khop-quy-a-after-close.csv"
    )
    expect(unmatchedExportFilename({ id: CAMPAIGN, slug: "" }, { filter: "all" })).toBe(
      `giao-dich-chua-khop-${CAMPAIGN}.csv`
    )
  })
})

describe("rankCandidatesForTransaction (deterministic ranking, no auto-match)", () => {
  it("scores exact GV code (direct, spaced, dashed, bank-concatenated), exact amount, Vietnamese name, and close date", () => {
    const cand = makeCandidate()
    const direct = rankCandidatesForTransaction(
      makeTx({ description: "UNG HO GVA7K3M9P CAM ON", counterparty_name: "NGUYEN VAN AN" }),
      [cand]
    )
    expect(direct).toHaveLength(1)
    expect(direct[0].confidence).toBe("high")
    expect(direct[0].reasons).toEqual(["exact_code", "exact_amount", "counterparty_name_match", "date_close"])
    expect(direct[0].score).toBe(65 + 50 + 35 + 15)

    // Spaced code followed by short word "OK" still matches exact_code
    const spaced = rankCandidatesForTransaction(
      makeTx({ description: "GV A7K3 M9P OK", counterparty_name: null, amount: 150_000 }),
      [cand]
    )
    expect(spaced[0].reasons).toContain("exact_code")
    expect(spaced[0].confidence).toBe("high")

    // Dashed code
    const dashed = rankCandidatesForTransaction(
      makeTx({ description: "CK GV-A7K3-M9P", counterparty_name: null, amount: 150_000 }),
      [cand]
    )
    expect(dashed[0].reasons).toContain("exact_code")

    // Bank-concatenated memo without spaces
    const smashed = rankCandidatesForTransaction(
      makeTx({ description: "NGUYENVANAGVA7K3M9P", counterparty_name: null, amount: 150_000 }),
      [cand]
    )
    expect(smashed[0].reasons).toContain("exact_code")
  })

  it("detects typo, truncated prefix, and missing-GV suffix hints as ocr_code_hint", () => {
    const cand = makeCandidate({ reference_code: "GVA7K3M9P", public_name: null, intended_amount: 500_000 })

    // 1-char typo (40 ocr_code_hint + 10 partial_amount + 15 date_close = 65 -> high)
    const typo = rankCandidatesForTransaction(
      makeTx({ description: "FT123 GVA7K3M9X UNG HO", counterparty_name: null, amount: 200_000 }),
      [cand]
    )
    expect(typo).toHaveLength(1)
    expect(typo[0].reasons).toContain("ocr_code_hint")
    expect(typo[0].confidence).toBe("high")

    // Bank-truncated prefix (GV + 4 chars) followed by words
    const truncated = rankCandidatesForTransaction(
      makeTx({ description: "GVA7K3 UNG HO", counterparty_name: null, amount: 200_000 }),
      [cand]
    )
    expect(truncated).toHaveLength(1)
    expect(truncated[0].reasons).toContain("ocr_code_hint")

    // Donor omitted GV prefix but wrote the 7-char suffix
    const omittedPrefix = rankCandidatesForTransaction(
      makeTx({ description: "UNG HO A7K3M9P", counterparty_name: null, amount: 200_000 }),
      [cand]
    )
    expect(omittedPrefix).toHaveLength(1)
    expect(omittedPrefix[0].reasons).toContain("ocr_code_hint")
  })

  it("recognizes OCR confusables (0/O, 1/I/L), adjacent transpositions, and mod-31 checksum repairs via smart engine", () => {
    const candA = makeCandidate({
      id: "cand-valid-a",
      reference_code: VALID_CODE_A,
      intended_amount: 200_000,
      public_name: null,
    })
    const candB = makeCandidate({
      id: "cand-valid-b",
      reference_code: VALID_CODE_B,
      intended_amount: 350_000,
      public_name: null,
    })

    // 0/O and 1/I/L OCR confusables repaired via mod-31 checksum even when amount differs
    for (const corrupted of [
      VALID_CODE_A.replace("Q", "O"),
      VALID_CODE_A.replace("Q", "0"),
      VALID_CODE_A.replace("7", "1"),
      VALID_CODE_A.replace("7", "I"),
      VALID_CODE_A.replace("7", "L"),
    ]) {
      const ranked = rankCandidatesForTransaction(
        makeTx({ description: `UNG HO ${corrupted} CAM ON`, counterparty_name: null, amount: 250_000 }),
        [candA]
      )
      expect(ranked).toHaveLength(1)
      expect(ranked[0].candidate.reference_code).toBe(VALID_CODE_A)
      expect(ranked[0].reasons).toContain("checksum_repaired_code")
      expect(ranked[0].repairedFromToken).toBe(corrupted)
      expect(ranked[0].confidence).toBe("high")
    }

    // Adjacent transposition repaired via mod-31 checksum
    const transposedA = VALID_CODE_A.slice(0, 6) + VALID_CODE_A[7] + VALID_CODE_A[6] + VALID_CODE_A[8]
    const transposedRanked = rankCandidatesForTransaction(
      makeTx({ description: `CK ${transposedA} UNG HO`, counterparty_name: null, amount: 250_000 }),
      [candA]
    )
    expect(transposedRanked).toHaveLength(1)
    expect(transposedRanked[0].candidate.reference_code).toBe(VALID_CODE_A)
    expect(transposedRanked[0].reasons).toContain("checksum_repaired_code")
    expect(transposedRanked[0].repairedFromToken).toBe(transposedA)
    expect(transposedRanked[0].confidence).toBe("high")

    // Multi-character OCR confusable substitution (8->B, S->5, 2->Z, 6->G, U->V, V->U)
    const ocrHeavyB = `GVB5ZGVU${VALID_CODE_B[8]}`
    const ocrRanked = rankCandidatesForTransaction(
      makeTx({ description: `FT99 ${ocrHeavyB} UNG HO`, counterparty_name: null, amount: 350_000 }),
      [candB]
    )
    expect(ocrRanked).toHaveLength(1)
    expect(ocrRanked[0].candidate.reference_code).toBe(VALID_CODE_B)
    expect(ocrRanked[0].reasons).toContain("ocr_code_hint")
    expect(ocrRanked[0].reasons).toContain("exact_amount")
    expect(ocrRanked[0].confidence).toBe("high")

    // Every Smart Engine reason has a non-empty Vietnamese label in CANDIDATE_REASON_LABELS
    for (const reason of SMART_MATCH_REASONS) {
      expect(CANDIDATE_REASON_LABELS[reason].length).toBeGreaterThan(0)
    }
  })

  it("respects waitsFor net amount rules for donations and pledges", () => {
    const partialPledge = makeCandidate({
      id: "pledge-due",
      kind: "pledge",
      status: "partially_paid",
      intended_amount: 500_000,
      received_amount: 400_000,
      refunded_amount: 100_000, // net due = 500k - (400k - 100k) = 200k
      public_name: null,
    })
    const settledPledge = makeCandidate({
      id: "pledge-paid",
      kind: "pledge",
      status: "paid",
      intended_amount: 500_000,
      received_amount: 500_000,
      refunded_amount: 200_000, // settled paid pledge does NOT wait for 200k
      public_name: null,
    })
    const refundedDonation = makeCandidate({
      id: "don-refunded",
      kind: "donation",
      status: "received",
      intended_amount: 200_000,
      received_amount: 0,
      refunded_amount: 50_000, // refunded donation never waits
      public_name: null,
    })

    const ranked = rankCandidatesForTransaction(
      makeTx({ amount: 200_000, description: null, counterparty_name: null }),
      [partialPledge, settledPledge, refundedDonation]
    )
    expect(ranked.map((r) => r.candidate.id)).toEqual(["pledge-due"])
    expect(ranked[0].exactAmount).toBe(true)
    expect(ranked[0].reasons).toContain("exact_amount")
  })

  it("folds Vietnamese accents/đ for name matching and guards against common single-word false matches", () => {
    const cand = makeCandidate({
      id: "cand-do",
      public_name: "Đỗ Thị Minh Châu",
      intended_amount: 999_000,
      created_at: "2026-10-01T00:00:00.000Z", // far date
    })

    // Exact counterparty name match with đ -> D folding (+ partial_amount since 200k < 999k)
    const cp = rankCandidatesForTransaction(makeTx({ counterparty_name: "DO THI MINH CHAU", description: null }), [
      cand,
    ])
    expect(cp[0].reasons).toEqual(["counterparty_name_match", "partial_amount"])

    // Name in transfer memo
    const memo = rankCandidatesForTransaction(
      makeTx({ counterparty_name: null, description: "CHUYEN TIEN TU DO THI MINH CHAU UNG HO" }),
      [cand]
    )
    expect(memo[0].reasons).toEqual(["memo_name_match", "partial_amount"])

    // Partial >=2 tokens & >=50% overlap (2/4 tokens)
    const partial = rankCandidatesForTransaction(makeTx({ counterparty_name: "DO CHAU", description: null }), [cand])
    expect(partial[0].reasons).toEqual(["name_tokens_match", "partial_amount"])

    // Single common surname alone MUST NOT match
    const singleSurname = rankCandidatesForTransaction(
      makeTx({ counterparty_name: "DO VAN HUNG", description: null }),
      [cand]
    )
    expect(singleSurname).toHaveLength(0)
  })

  it("never creates a suggestion on date proximity alone, caps results at 3, and tie-breaks deterministically", () => {
    const noSignal = makeCandidate({
      id: "no-signal",
      intended_amount: 999_000,
      public_name: "Trần Quốc Bảo",
      created_at: "2026-11-10T03:55:00.000Z",
    })
    expect(
      rankCandidatesForTransaction(makeTx({ description: "KHONG CO MA", counterparty_name: "LE HOANG NAM" }), [
        noSignal,
      ])
    ).toEqual([])

    const candidates = [
      makeCandidate({
        id: "c-4",
        reference_code: "GV4444444",
        public_name: null,
        created_at: "2026-11-01T00:00:00.000Z",
      }),
      makeCandidate({
        id: "c-2",
        reference_code: "GV2222222",
        public_name: null,
        created_at: "2026-11-09T00:00:00.000Z",
      }),
      makeCandidate({
        id: "c-3",
        reference_code: "GV3333333",
        public_name: null,
        created_at: "2026-11-06T00:00:00.000Z",
      }),
      makeCandidate({
        id: "c-1",
        reference_code: "GV1111111",
        public_name: null,
        created_at: "2026-11-10T03:00:00.000Z",
      }),
    ]
    const ranked = rankCandidatesForTransaction(
      makeTx({ description: null, counterparty_name: null, booked_at: "2026-11-10T04:00:00.000Z" }),
      candidates
    )
    expect(ranked).toHaveLength(3)
    expect(ranked.map((r) => r.candidate.id)).toEqual(["c-1", "c-2", "c-3"])
    expect(ranked[2].reasons).toContain("date_week")
  })
})

describe("buildUnmatchedWorkbenchItems, filtering, sorting & health KPIs", () => {
  it("suppresses suggestions for #119/#148 owner-mismatched transactions and computes accurate health KPIs", () => {
    const txSuggested = makeTx({ id: "tx-s", amount: 200_000, booked_at: "2026-11-10T04:00:00.000Z" })
    const txAfterClose = makeTx({
      id: "tx-ac",
      amount: 500_000,
      booked_at: "2026-11-11T04:00:00.000Z",
      after_close: true,
      description: null,
      counterparty_name: "LE THI BINH",
    })
    const txReturned = makeTx({
      id: "tx-ret",
      amount: 100_000,
      booked_at: "2026-11-08T04:00:00.000Z",
      description: null,
      counterparty_name: "PHAM VAN CUONG",
      returned_explanation: { kind: "bank_adjustment", reason: "", returned_at: "2026-11-09T02:00:00.000Z" },
    })
    const txBlocked = makeTx({
      id: "tx-blk",
      amount: 200_000,
      booked_at: "2026-11-12T04:00:00.000Z",
      account_owner_id: OTHER,
    })

    const items = buildUnmatchedWorkbenchItems({
      transactions: [txSuggested, txAfterClose, txReturned, txBlocked],
      candidates: [makeCandidate()],
      organizerId: OWNER,
      viewerId: OWNER,
    })

    const blockedItem = items.find((i) => i.tx.id === "tx-blk")!
    expect(blockedItem.matchBlocked).toContain("hi@give.vn")
    expect(blockedItem.suggestions).toEqual([])
    expect(blockedItem.topConfidence).toBeNull()

    const breakdown: PaidBreakdown = { received: 1_000_000, unmatched: 1_000_000, other: 0, paid: 2_000_000 }
    const health = computeUnmatchedHealth({ items, breakdown })
    expect(health).toMatchObject({
      unmatchedCount: 4,
      unmatchedAmountVnd: 1_000_000,
      suggestedReadyCount: 1,
      suggestedReadyAmountVnd: 200_000,
      afterCloseCount: 1,
      afterCloseAmountVnd: 500_000,
      returnedCount: 1,
      returnedAmountVnd: 100_000,
      blockedCount: 1,
      totalsSource: "ledger",
      isTruncated: false,
    })

    // Computed fallback when ledger breakdown is unavailable
    const computedHealth = computeUnmatchedHealth({ items, breakdown: null, isTruncated: true })
    expect(computedHealth.totalsSource).toBe("computed")
    expect(computedHealth.unmatchedAmountVnd).toBe(1_000_000)
    expect(computedHealth.isTruncated).toBe(true)

    // Filter modes
    expect(
      filterAndSortUnmatchedItems(items, { filter: "suggested", q: "", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-s"])
    expect(
      filterAndSortUnmatchedItems(items, { filter: "after_close", q: "", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-ac"])
    expect(
      filterAndSortUnmatchedItems(items, { filter: "returned", q: "", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-ret"])

    // Search by Vietnamese accent-folded name, suggested GV code, and amount digits
    expect(
      filterAndSortUnmatchedItems(items, { filter: "all", q: "lê thị bình", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-ac"])
    expect(
      filterAndSortUnmatchedItems(items, { filter: "all", q: "GVA7K3M9P", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-s"])
    expect(
      filterAndSortUnmatchedItems(items, { filter: "all", q: "500.000", sort: "newest" }).map((i) => i.tx.id)
    ).toEqual(["tx-ac"])

    // Sort modes
    expect(filterAndSortUnmatchedItems(items, { filter: "all", q: "", sort: "oldest" }).map((i) => i.tx.id)).toEqual([
      "tx-ret",
      "tx-s",
      "tx-ac",
      "tx-blk",
    ])
    expect(
      filterAndSortUnmatchedItems(items, { filter: "all", q: "", sort: "amount_desc" }).map((i) => i.tx.id)
    ).toEqual(["tx-ac", "tx-blk", "tx-s", "tx-ret"])
  })

  it("keeps KPI health counts in 100% parity with buildSmartUnmatchedSuggestions (OCR repair, split clusters, #119/#148 blocks) and stays JSON/RSC-safe", () => {
    const candOcr = makeCandidate({
      id: "cand-ocr",
      reference_code: VALID_CODE_A,
      intended_amount: 200_000,
      public_name: null,
    })
    const candSplit = makeCandidate({
      id: "cand-split",
      reference_code: VALID_CODE_B,
      intended_amount: 1_000_000,
      public_name: "Nguyễn Văn An",
    })
    const candMedium = makeCandidate({
      id: "cand-far",
      reference_code: makeReferenceCode("4P8N3R"),
      intended_amount: 450_000,
      public_name: null,
      created_at: "2026-09-01T00:00:00.000Z",
    })

    const transactions: UnmatchedRow[] = [
      makeTx({
        id: "tx-ocr",
        amount: 250_000,
        description: `UNG HO ${VALID_CODE_A.replace("Q", "O")}`,
        counterparty_name: "TRAN VAN HAI",
      }),
      makeTx({
        id: "tx-split-1",
        amount: 400_000,
        booked_at: "2026-11-10T03:00:00.000Z",
        description: "UNG HO DOT 1",
        counterparty_name: "NGUYEN VAN AN",
      }),
      makeTx({
        id: "tx-split-2",
        amount: 600_000,
        booked_at: "2026-11-10T05:00:00.000Z",
        description: "UNG HO DOT 2",
        counterparty_name: "NGUYEN VAN AN",
      }),
      makeTx({
        id: "tx-medium",
        amount: 450_000,
        description: "CHUYEN TIEN",
        counterparty_name: "KHACH HANG",
      }),
      makeTx({
        id: "tx-blocked",
        amount: 200_000,
        description: `UNG HO ${VALID_CODE_A}`,
        counterparty_name: "NGUYEN VAN AN",
        account_owner_id: OTHER,
      }),
    ]
    const candidates = [candOcr, candSplit, candMedium]

    const items = buildUnmatchedWorkbenchItems({
      transactions,
      candidates,
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const health = computeUnmatchedHealth({ items })
    const smart = buildSmartUnmatchedSuggestions(transactions, candidates, {
      organizerId: OWNER,
      viewerId: OWNER,
    })

    // Exact KPI parity with Smart Engine summary
    expect(health.suggestedReadyCount).toBe(smart.summary.highConfidenceCount)
    expect(health.suggestedReadyCount).toBe(3)
    expect(health.suggestedReadyAmountVnd).toBe(250_000 + 400_000 + 600_000)
    expect(health.blockedCount).toBe(smart.summary.blockedCount)
    expect(health.blockedCount).toBe(1)

    // Per-transaction ranking, confidence, and #119/#148 block parity
    for (let i = 0; i < items.length; i += 1) {
      expect(items[i].tx.id).toBe(smart.items[i].transactionId)
      expect(items[i].matchBlocked).toBe(smart.items[i].matchBlocked)
      expect(items[i].topConfidence).toBe(smart.items[i].topConfidence)
      expect(items[i].suggestions.map((s) => s.candidate.id)).toEqual(
        smart.items[i].suggestions.map((s) => s.contributionId)
      )
    }

    expect(items[0].suggestions[0].reasons).toContain("checksum_repaired_code")
    expect(items[1].suggestions[0].reasons).toContain("split_cluster")
    expect(items[2].suggestions[0].reasons).toContain("split_cluster")
    expect(items[3].topConfidence).toBe("medium")
    expect(items[4].matchBlocked).toContain("hi@give.vn")
    expect(items[4].suggestions).toEqual([])

    // RSC serialization safety: RankedCandidate / UnmatchedWorkbenchItem must contain zero BigInt values
    expect(() => JSON.stringify(items)).not.toThrow()
  })
})

describe("listUnmatchedPaginated (bounded, PGRST103-safe, zero-PII export mode)", () => {
  it("merges open + returned branches, omits private return reason, respects exportMinimal, and detects exact truncation", async () => {
    const calls: Call[] = []
    const openRows = Array.from({ length: 4 }, (_, i) => ({
      id: `open-${i + 1}`,
      campaign_id: CAMPAIGN,
      receiving_account_id: ACCOUNT,
      provider_tx_id: `FT-OPEN-${i + 1}`,
      asset: "VND",
      amount: 100_000,
      booked_at: `2026-11-10T0${i}:00:00.000Z`,
      booked_date_only: false,
      source: "statement_import",
      after_close: false,
      account: { owner_user_id: OWNER },
      binding: { receiving_account_id: ACCOUNT },
    }))
    const returnedRows = [
      {
        id: "ret-1",
        campaign_id: CAMPAIGN,
        receiving_account_id: ACCOUNT,
        provider_tx_id: "FT-RET-1",
        asset: "VND",
        amount: 250_000,
        booked_at: "2026-11-11T00:00:00.000Z",
        booked_date_only: false,
        source: "webhook",
        after_close: false,
        account: { owner_user_id: OWNER },
        binding: { receiving_account_id: ACCOUNT },
        explanation: { kind: "bank_adjustment", returned: { returned_at: "2026-11-12T00:00:00.000Z" } },
      },
    ]

    const db = fakeDb((call) => {
      const select = String(op(call, "select")?.[0] ?? "")
      const range = op(call, "range") as [number, number]
      const list = select.includes("inbound_explanation_returns!inner") ? returnedRows : openRows
      if (range[0] >= list.length) {
        return { error: { code: "PGRST103", message: "Range not satisfiable" } }
      }
      return { data: list.slice(range[0], range[1] + 1) }
    }, calls) as unknown as Db

    const exact = await listUnmatchedPaginated(db, CAMPAIGN, { pageSize: 2, maxRows: 5, exportMinimal: true })
    expect(exact.isTruncated).toBe(false)
    expect(exact.transactions).toHaveLength(5)
    expect(exact.transactions[0].id).toBe("ret-1")
    expect(exact.transactions[0].returned_explanation).toEqual({
      kind: "bank_adjustment",
      reason: "",
      returned_at: "2026-11-12T00:00:00.000Z",
    })

    // Data-layer minimization assertions
    for (const call of calls) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("counterparty_account_masked")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("account_number")
      expect(sel).not.toContain("reason")
    }

    // Combined 5 rows > maxRows 4 triggers truncation
    const capped = await listUnmatchedPaginated(db, CAMPAIGN, { pageSize: 2, maxRows: 4, exportMinimal: true })
    expect(capped.isTruncated).toBe(true)
    expect(capped.transactions).toHaveLength(4)
  })

  it("forces PII fields to null under exportMinimal even if an upstream payload returns them", async () => {
    const leakyRow = {
      id: "leaky-1",
      campaign_id: CAMPAIGN,
      receiving_account_id: ACCOUNT,
      provider_tx_id: "FT-LEAKY-1",
      asset: "VND",
      amount: 300_000,
      booked_at: "2026-11-10T04:00:00.000Z",
      booked_date_only: false,
      description: `UNG HO ${VALID_CODE_A} SDT 0901234567`,
      counterparty_name: "NGUYEN VAN LEAK",
      counterparty_account_masked: "****9999",
      source: "statement_import",
      after_close: false,
      account: { owner_user_id: OWNER },
      binding: { receiving_account_id: ACCOUNT },
    }
    const db = fakeDb((call) => {
      const select = String(op(call, "select")?.[0] ?? "")
      if (select.includes("inbound_explanation_returns!inner")) return { data: [] }
      return { data: [leakyRow] }
    }) as unknown as Db

    const minimal = await listUnmatchedPaginated(db, CAMPAIGN, { exportMinimal: true })
    expect(minimal.transactions).toHaveLength(1)
    expect(minimal.transactions[0].description).toBeNull()
    expect(minimal.transactions[0].counterparty_name).toBeNull()
    expect(minimal.transactions[0].counterparty_account_masked).toBeNull()

    const full = await listUnmatchedPaginated(db, CAMPAIGN, { exportMinimal: false })
    expect(full.transactions[0].description).toBe(leakyRow.description)
    expect(full.transactions[0].counterparty_name).toBe(leakyRow.counterparty_name)
    expect(full.transactions[0].counterparty_account_masked).toBe(leakyRow.counterparty_account_masked)
  })
})

describe("buildUnmatchedAuditCsv (zero-PII, UTF-8 BOM, DDE-safe)", () => {
  it("neutralizes spreadsheet formulas, strips all PII, and honors row cap", () => {
    const rawCandidate = makeCandidate({
      reference_code: "GVA7K3M9P",
      public_name: "SENSITIVE_DONOR_PUBLIC_NAME",
      guest_name: "SENSITIVE_GUEST_NAME",
    })
    const anon = anonymizeCandidatesForExport([rawCandidate])
    expect(anon[0].public_name).toBeNull()
    expect(anon[0].guest_name).toBeNull()

    const txNormal = makeTx({
      id: "tx-csv-1",
      provider_tx_id: "=cmd|'/C calc'!A0",
      counterparty_name: "SENSITIVE_COUNTERPARTY_NAME",
      counterparty_account_masked: "****9876",
      description: "SENSITIVE_RAW_MEMO_0909123456_STK_001122334455",
      returned_explanation: {
        kind: "organizer_top_up",
        reason: "PRIVATE_ADMIN_RETURN_REASON",
        returned_at: "2026-11-11T00:00:00.000Z",
      },
    })
    const txBlocked = makeTx({
      id: "tx-csv-2",
      provider_tx_id: " +SUM(1,2)",
      account_owner_id: OTHER,
      counterparty_name: "OTHER_SENSITIVE_NAME",
      description: "OTHER_MEMO",
    })

    const items = buildUnmatchedWorkbenchItems({
      transactions: [txNormal, txBlocked],
      candidates: anon,
      organizerId: OWNER,
      viewerId: OWNER,
    })

    const built = buildUnmatchedAuditCsv({ items })
    expect(built.truncated).toBe(false)
    expect(built.rowCount).toBe(2)
    expect(built.csv.startsWith("\uFEFF")).toBe(true)

    const lines = built.csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(UNMATCHED_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // DDE neutralized
    expect(built.csv).toContain("'=cmd|'/C calc'!A0")
    expect(built.csv).toContain("' +SUM(1,2)")

    // Explicit zero-PII assertions
    expect(built.csv).not.toContain("SENSITIVE_DONOR_PUBLIC_NAME")
    expect(built.csv).not.toContain("SENSITIVE_GUEST_NAME")
    expect(built.csv).not.toContain("SENSITIVE_COUNTERPARTY_NAME")
    expect(built.csv).not.toContain("OTHER_SENSITIVE_NAME")
    expect(built.csv).not.toContain("****9876")
    expect(built.csv).not.toContain("SENSITIVE_RAW_MEMO")
    expect(built.csv).not.toContain("001122334455")
    expect(built.csv).not.toContain("PRIVATE_ADMIN_RETURN_REASON")

    // Opaque GV code & confidence preserved for non-blocked row; suppressed for blocked row
    expect(lines[1]).toContain(`,GVA7K3M9P,${CANDIDATE_CONFIDENCE_LABELS.high}`)
    expect(lines[2]).toContain(",Có,0,,")

    // Bounded row cap
    const capped = buildUnmatchedAuditCsv({ items, maxRows: 1 })
    expect(capped.truncated).toBe(true)
    expect(capped.rowCount).toBe(1)
    expect(capped.csv.slice(1).split("\r\n")).toHaveLength(2)
  })

  it("surfaces OCR-repaired and transposed GV codes in audit CSV while keeping zero PII after anonymizeCandidatesForExport", () => {
    const rawCandidate = makeCandidate({
      id: "cand-csv-smart",
      reference_code: VALID_CODE_A,
      intended_amount: 900_000,
      public_name: "SENSITIVE_DONOR_PUBLIC_NAME",
      guest_name: "SENSITIVE_GUEST_NAME",
    })
    const anon = anonymizeCandidatesForExport([rawCandidate])
    expect(anon[0].public_name).toBeNull()
    expect(anon[0].guest_name).toBeNull()

    const ocrCorrupt = VALID_CODE_A.replace("Q", "0")
    const transposed = VALID_CODE_A.slice(0, 6) + VALID_CODE_A[7] + VALID_CODE_A[6] + VALID_CODE_A[8]

    const txOcr = makeTx({
      id: "tx-csv-ocr",
      amount: 250_000,
      counterparty_name: "SENSITIVE_CP_OCR",
      description: `UNG HO ${ocrCorrupt} SDT 0901234567 CCCD 001203045678`,
    })
    const txTransposed = makeTx({
      id: "tx-csv-swap",
      amount: 260_000,
      counterparty_name: "SENSITIVE_CP_SWAP",
      description: `CK ${transposed} EMAIL donor-secret@example.vn`,
    })

    const items = buildUnmatchedWorkbenchItems({
      transactions: [txOcr, txTransposed],
      candidates: anon,
      organizerId: OWNER,
      viewerId: OWNER,
    })

    const built = buildUnmatchedAuditCsv({ items })
    const lines = built.csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain(`,${VALID_CODE_A},${CANDIDATE_CONFIDENCE_LABELS.high}`)
    expect(lines[2]).toContain(`,${VALID_CODE_A},${CANDIDATE_CONFIDENCE_LABELS.high}`)

    // Strict zero-PII assertions
    expect(built.csv).not.toContain("SENSITIVE_DONOR_PUBLIC_NAME")
    expect(built.csv).not.toContain("SENSITIVE_GUEST_NAME")
    expect(built.csv).not.toContain("SENSITIVE_CP_OCR")
    expect(built.csv).not.toContain("SENSITIVE_CP_SWAP")
    expect(built.csv).not.toContain("0901234567")
    expect(built.csv).not.toContain("001203045678")
    expect(built.csv).not.toContain("donor-secret@example.vn")
    expect(built.csv).not.toContain(ocrCorrupt)
    expect(built.csv).not.toContain(transposed)
    expect(built.csv).not.toContain("UNG HO")
  })

  it("handles all-null minimal rows, near_amount, 3-tx split clusters, collisions, non-VND, and empty batches", () => {
    expect(CANDIDATE_REASON_LABELS.near_amount).toBe(SMART_MATCH_REASON_LABELS.near_amount)
    expect(CANDIDATE_REASON_LABELS.split_cluster).toBe(SMART_MATCH_REASON_LABELS.split_cluster)

    // 1. All-null description/counterparty/masked + anonymizeCandidatesForExport: exact_amount & near_amount
    const anonCandidates = anonymizeCandidatesForExport([
      makeCandidate({
        id: "cand-min-exact",
        reference_code: VALID_CODE_A,
        intended_amount: 500_000,
        created_at: "2026-11-10T03:00:00.000Z",
        public_name: "SENSITIVE_EXACT_NAME",
        guest_name: "SENSITIVE_EXACT_GUEST",
      }),
      makeCandidate({
        id: "cand-min-near",
        reference_code: VALID_CODE_B,
        intended_amount: 400_000,
        created_at: "2026-11-10T03:00:00.000Z",
        public_name: "SENSITIVE_NEAR_NAME",
      }),
    ])
    const txNullExact = makeTx({
      id: "tx-null-exact",
      amount: 500_000,
      booked_at: "2026-11-10T04:00:00.000Z",
      description: null,
      counterparty_name: null,
      counterparty_account_masked: null,
    })
    const txNullNear = makeTx({
      id: "tx-null-near",
      amount: 390_000,
      booked_at: "2026-11-10T04:00:00.000Z",
      description: null,
      counterparty_name: null,
      counterparty_account_masked: null,
    })
    const minimalItems = buildUnmatchedWorkbenchItems({
      transactions: [txNullExact, txNullNear],
      candidates: anonCandidates,
      organizerId: OWNER,
      viewerId: OWNER,
    })
    expect(minimalItems[0].suggestions[0]).toMatchObject({
      score: 65,
      confidence: "high",
      exactAmount: true,
      reasons: ["exact_amount", "date_close"],
    })
    expect(minimalItems[1].suggestions[0]).toMatchObject({
      score: 43,
      confidence: "medium",
      exactAmount: false,
      reasons: ["near_amount", "date_close"],
    })

    // 2. 3-tx split_cluster parity with buildSmartUnmatchedSuggestions
    const split3Candidate = makeCandidate({
      id: "cand-split-3",
      reference_code: VALID_CODE_A,
      intended_amount: 1_000_000,
      public_name: "Tran Thi Split",
      created_at: "2026-11-10T01:00:00.000Z",
    })
    const split3Txs = [
      makeTx({
        id: "tx-sp3-1",
        amount: 300_000,
        booked_at: "2026-11-10T02:00:00.000Z",
        counterparty_name: "TRAN THI SPLIT",
        description: null,
      }),
      makeTx({
        id: "tx-sp3-2",
        amount: 350_000,
        booked_at: "2026-11-10T03:00:00.000Z",
        counterparty_name: "TRAN THI SPLIT",
        description: null,
      }),
      makeTx({
        id: "tx-sp3-3",
        amount: 350_000,
        booked_at: "2026-11-10T04:00:00.000Z",
        counterparty_name: "TRAN THI SPLIT",
        description: null,
      }),
    ]
    const split3Smart = buildSmartUnmatchedSuggestions(split3Txs, [split3Candidate], {
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const split3Items = buildUnmatchedWorkbenchItems({
      transactions: split3Txs,
      candidates: [split3Candidate],
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const split3Health = computeUnmatchedHealth({ items: split3Items })
    expect(split3Smart.summary.splitClusterCount).toBe(3)
    expect(split3Health.suggestedReadyCount).toBe(split3Smart.summary.highConfidenceCount)
    expect(split3Health.suggestedReadyCount).toBe(3)
    for (const item of split3Items) {
      expect(item.suggestions[0]?.reasons).toContain("split_cluster")
    }

    // 3. 1-to-1 collision KPI parity (both remain high confidence in KPI strip while batchEligible is 0)
    const collisionCand = makeCandidate({
      id: "cand-collision",
      reference_code: VALID_CODE_B,
      intended_amount: 500_000,
      created_at: "2026-11-10T02:00:00.000Z",
    })
    const collisionTxs = [
      makeTx({ id: "tx-col-1", amount: 500_000, description: `CK ${VALID_CODE_B}` }),
      makeTx({ id: "tx-col-2", amount: 500_000, description: `CK ${VALID_CODE_B}` }),
    ]
    const collisionSmart = buildSmartUnmatchedSuggestions(collisionTxs, [collisionCand], {
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const collisionItems = buildUnmatchedWorkbenchItems({
      transactions: collisionTxs,
      candidates: [collisionCand],
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const collisionHealth = computeUnmatchedHealth({ items: collisionItems })
    expect(collisionSmart.summary.collisionCount).toBe(2)
    expect(collisionSmart.summary.batchEligibleCount).toBe(0)
    expect(collisionHealth.suggestedReadyCount).toBe(collisionSmart.summary.highConfidenceCount)
    expect(collisionHealth.suggestedReadyCount).toBe(2)

    // 4. Non-VND asset (USD): never false-matches VND amount; code match keeps exactAmount=false and VND totals=0
    const usdNoCode = makeTx({
      id: "tx-usd-plain",
      asset: "USD",
      amount: 500_000,
      description: null,
      counterparty_name: null,
    })
    const usdWithCode = makeTx({
      id: "tx-usd-code",
      asset: "USD",
      amount: 25,
      description: `DONATE ${VALID_CODE_A}`,
      counterparty_name: null,
    })
    const usdItems = buildUnmatchedWorkbenchItems({
      transactions: [usdNoCode, usdWithCode],
      candidates: anonCandidates,
      organizerId: OWNER,
      viewerId: OWNER,
    })
    expect(usdItems[0].suggestions).toEqual([])
    expect(usdItems[1].suggestions[0]).toMatchObject({
      confidence: "high",
      exactAmount: false,
      reasons: ["exact_code", "date_close"],
    })
    const usdHealth = computeUnmatchedHealth({ items: usdItems })
    expect(usdHealth.unmatchedCount).toBe(2)
    expect(usdHealth.unmatchedAmountVnd).toBe(0)
    expect(usdHealth.suggestedReadyCount).toBe(1)
    expect(usdHealth.suggestedReadyAmountVnd).toBe(0)
    const usdCsv = buildUnmatchedAuditCsv({ items: usdItems })
    const usdCodeRow = usdCsv.csv.slice(1).split("\r\n")[2]
    expect(usdCodeRow).toContain(",USD,,")
    expect(usdCodeRow).toContain(`,${VALID_CODE_A},${CANDIDATE_CONFIDENCE_LABELS.high}`)

    // 5. Empty batch parity
    const emptySmart = buildSmartUnmatchedSuggestions([], anonCandidates, { organizerId: OWNER, viewerId: OWNER })
    const emptyItems = buildUnmatchedWorkbenchItems({
      transactions: [],
      candidates: anonCandidates,
      organizerId: OWNER,
      viewerId: OWNER,
    })
    const emptyHealth = computeUnmatchedHealth({ items: emptyItems })
    expect(emptyItems).toEqual([])
    expect(emptyHealth.unmatchedCount).toBe(emptySmart.summary.totalCount)
    expect(emptyHealth.suggestedReadyCount).toBe(emptySmart.summary.highConfidenceCount)
    expect(emptyHealth.blockedCount).toBe(emptySmart.summary.blockedCount)
    expect(emptyHealth.unmatchedAmountVnd).toBe(0)
  })
})
