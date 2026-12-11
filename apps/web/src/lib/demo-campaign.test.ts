import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  countStatementRowsByFilter,
  DEMO_BANK_ACCOUNT,
  DEMO_CAMPAIGN,
  DEMO_DISCLAIMER_BODY,
  filterDemoStatementRows,
  normalizeVietnameseSearch,
} from "./demo-campaign"

const MODULE_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "demo-campaign.ts")

describe("demo-campaign dataset & safety invariants (DOS/Give#520)", () => {
  it("reconciles every integer VND figure to the exact dong across overview, statement rows, milestones, and sponsor match", () => {
    const { overview, statementRows, milestones, fulfilledSponsorMatch, simulatorMatch } = DEMO_CAMPAIGN

    // Exact integer checks
    for (const value of [
      overview.goalVnd,
      overview.communityRaisedVnd,
      overview.communityMatchedVnd,
      overview.communityUnmatchedVnd,
      overview.sponsorMatchedVnd,
      overview.totalResourcesVnd,
      overview.disbursedVnd,
      overview.remainingVnd,
    ]) {
      expect(Number.isSafeInteger(value)).toBe(true)
      expect(value).toBeGreaterThanOrEqual(0)
    }

    // Overview headline invariants
    expect(overview.communityRaisedVnd).toBe(180_000_000)
    expect(overview.communityMatchedVnd + overview.communityUnmatchedVnd).toBe(overview.communityRaisedVnd)
    expect(overview.sponsorMatchedVnd).toBe(120_000_000)
    expect(overview.totalResourcesVnd).toBe(overview.communityRaisedVnd + overview.sponsorMatchedVnd)
    expect(overview.totalResourcesVnd).toBe(300_000_000)
    expect(overview.disbursedVnd).toBe(210_000_000)
    expect(overview.remainingVnd).toBe(overview.totalResourcesVnd - overview.disbursedVnd)
    expect(overview.remainingVnd).toBe(90_000_000)

    // Statement rows sum reconciliation
    const communityInSum = statementRows
      .filter((r) => r.category === "community_in")
      .reduce((sum, r) => sum + r.amountVnd, 0)
    const communityMatchedSum = statementRows
      .filter((r) => r.category === "community_in" && r.reconciliationStatus === "reconciled")
      .reduce((sum, r) => sum + r.amountVnd, 0)
    const communityUnmatchedSum = statementRows
      .filter((r) => r.category === "community_in" && r.reconciliationStatus === "needs_review")
      .reduce((sum, r) => sum + r.amountVnd, 0)
    const sponsorInSum = statementRows
      .filter((r) => r.category === "sponsor_match")
      .reduce((sum, r) => sum + r.amountVnd, 0)
    const totalInSum = statementRows.filter((r) => r.direction === "in").reduce((sum, r) => sum + r.amountVnd, 0)
    const totalOutSum = statementRows.filter((r) => r.direction === "out").reduce((sum, r) => sum + r.amountVnd, 0)

    expect(communityInSum).toBe(overview.communityRaisedVnd)
    expect(communityMatchedSum).toBe(overview.communityMatchedVnd)
    expect(communityUnmatchedSum).toBe(overview.communityUnmatchedVnd)
    expect(sponsorInSum).toBe(overview.sponsorMatchedVnd)
    expect(totalInSum).toBe(overview.totalResourcesVnd)
    expect(totalOutSum).toBe(overview.disbursedVnd)
    expect(totalInSum - totalOutSum).toBe(overview.remainingVnd)

    // Fulfilled sponsor match reconciles to bank statement
    expect(fulfilledSponsorMatch.status).toBe("fulfilled")
    expect(fulfilledSponsorMatch.verified_amount_vnd).toBe(overview.sponsorMatchedVnd)

    // Active simulator round is separate (zero-custody: not double-counted in ledger)
    expect(simulatorMatch.status).toBe("active")
    expect(simulatorMatch.verified_amount_vnd).toBeNull()
    expect(simulatorMatch.matched_commitment_vnd + simulatorMatch.remaining_cap_vnd).toBe(simulatorMatch.match_cap_vnd)

    // Milestone disbursement breakdown reconciles to exact disbursedVnd and budgetVnd === goalVnd
    const milestoneBudgetSum = milestones.reduce((sum, ms) => sum + ms.budgetVnd, 0)
    const milestoneDisbursedSum = milestones.reduce((sum, ms) => sum + ms.disbursedVnd, 0)
    const milestoneProofSum = milestones.reduce((sum, ms) => sum + ms.proof.amountVnd, 0)
    const milestoneShareSum = milestones.reduce((sum, ms) => sum + ms.shareOfDisbursedPercent, 0)
    const docCountSum = milestones.reduce((sum, ms) => sum + ms.proof.documentCount, 0)

    expect(milestoneBudgetSum).toBe(overview.goalVnd)
    expect(milestoneDisbursedSum).toBe(overview.disbursedVnd)
    expect(milestoneProofSum).toBe(overview.disbursedVnd)
    expect(milestoneShareSum).toBe(100)
    expect(docCountSum).toBe(overview.evidenceDocumentCount)

    // Every milestone proof links to an existing disbursement statement row with exact matching amount
    for (const ms of milestones) {
      const tx = statementRows.find((r) => r.refCode === ms.proof.statementRefCode)
      expect(tx).toBeDefined()
      expect(tx?.direction).toBe("out")
      expect(tx?.milestoneId).toBe(ms.id)
      expect(tx?.voucherCode).toBe(ms.proof.voucherCode)
      expect(tx?.amountVnd).toBe(ms.disbursedVnd)
    }

    // Counts reconciliation
    const needsReviewRows = statementRows.filter((r) => r.reconciliationStatus === "needs_review")
    expect(needsReviewRows).toHaveLength(overview.needsReviewCount)
    expect(statementRows.filter((r) => r.direction === "out" && r.reconciliationStatus !== "reconciled")).toHaveLength(
      overview.unexplainedOutCount
    )
  })

  it("enforces strict fake bank details, GV-DEMO codes, and zero real bank/VietQR patterns", () => {
    expect(DEMO_BANK_ACCOUNT.bankName).toBe("Ngân hàng Minh họa (Demo Bank)")
    expect(DEMO_BANK_ACCOUNT.accountNumber).toBe("DEMO-93-GIVE-2026")
    expect(DEMO_BANK_ACCOUNT.accountHolder).toBe("CHIẾN DỊCH MẪU — KHÔNG CHUYỂN TIỀN")
    expect(DEMO_BANK_ACCOUNT.sampleTransferMemo).toBe("GV-DEMO-204")
    expect(DEMO_BANK_ACCOUNT.qrStampText).toBe("MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
    expect(DEMO_DISCLAIMER_BODY).toContain("không chuyển tiền")

    // Every statement row uses GV-DEMO-001 .. GV-DEMO-012 without duplicates
    const refCodes = DEMO_CAMPAIGN.statementRows.map((r) => r.refCode)
    expect(refCodes).toHaveLength(12)
    expect(new Set(refCodes).size).toBe(12)
    for (const code of refCodes) {
      expect(code).toMatch(/^GV-DEMO-(?:00[1-9]|01[0-2])$/)
    }

    // Serialize entire dataset and verify ZERO real bank BINs, EMVCo QR strings, or real bank names
    const serialized = JSON.stringify(DEMO_CAMPAIGN)
    expect(serialized).not.toMatch(/000201/) // EMVCo VietQR payload header
    expect(serialized).not.toMatch(/\b9704\d{2}\b/) // Napas / VietQR bank BIN
    expect(serialized).not.toMatch(
      /\b(?:Vietcombank|Techcombank|MBBank|BIDV|VietinBank|Agribank|VPBank|ACB|TPBank|Sacombank|HDBank|VIB|MSB|OCB|SHB)\b/i
    )
    // Account number must not look like a real 8-16 digit bank account number
    expect(DEMO_BANK_ACCOUNT.accountNumber).not.toMatch(/^\d{8,16}$/)

    // Zero Supabase or server imports in demo-campaign.ts
    const source = readFileSync(MODULE_PATH, "utf8")
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
  })

  it("supports Vietnamese diacritic-insensitive search (including đ/Đ) and accurate filter counts", () => {
    expect(normalizeVietnameseSearch("Tài trợ đối ứng 1:1 — Đỗ Khánh Linh")).toBe("tai tro doi ung 1:1 — do khanh linh")
    expect(normalizeVietnameseSearch("  NGUYỄN   MINH  ANH  ")).toBe("nguyen minh anh")

    const counts = countStatementRowsByFilter(DEMO_CAMPAIGN.statementRows)
    expect(counts).toEqual({
      all: 12,
      community_in: 8,
      sponsor_match: 1,
      disbursement: 3,
      needs_review: 1,
    })

    // Filter by category
    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "sponsor_match", "")).toHaveLength(1)
    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "disbursement", "")).toHaveLength(3)
    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "needs_review", "")).toHaveLength(1)

    // Diacritic-insensitive search across counterparty, refCode, voucherCode, and memo
    const linhResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "do khanh linh")
    expect(linhResults.map((r) => r.refCode)).toEqual(["GV-DEMO-007"])

    const sponsorResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "nang luong xanh")
    expect(sponsorResults.map((r) => r.refCode)).toEqual(["GV-DEMO-008"])

    const voucherResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "disbursement", "ct-demo-02")
    expect(voucherResults.map((r) => r.refCode)).toEqual(["GV-DEMO-010"])

    const emptyResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "khong-ton-tai-xyz")
    expect(emptyResults).toEqual([])
  })
})
