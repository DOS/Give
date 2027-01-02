import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { SAMPLE_PROJECT_COVERS } from "@/components/demo/SampleProjectCover"

import {
  countStatementRowsByFilter,
  createInitialDemoSimulationState,
  DEMO_BANK_ACCOUNT,
  DEMO_CAMPAIGN,
  DEMO_CAMPAIGN_SLUGS,
  DEMO_DISCLAIMER_BODY,
  DEMO_MAX_SIMULATED_STEPS,
  DEMO_SAMPLE_BADGE,
  DEMO_SAMPLE_SAFE_NOTICE,
  demoCampaignHref,
  filterDemoStatementRows,
  filterSampleCampaigns,
  findDemoCampaignBySlug,
  getDemoCampaignBySlug,
  getDemoRecentDonors,
  getDemoTopDonors,
  normalizeVietnameseSearch,
  resetDemoSimulationState,
  resolveDemoCampaignSlug,
  SAMPLE_CAMPAIGNS,
  SAMPLE_CAMPAIGN_SLUGS,
  simulateDemoContribution,
} from "./demo-campaign"

const MODULE_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "demo-campaign.ts")
const DEMO_IMAGES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../public/images/demo")

describe("demo-campaign dataset & safety invariants (DOS/Give#520 & #536)", () => {
  it("exports 6 sample projects (4 give + 2 back) with DEMO_CAMPAIGN as project #1", () => {
    expect(SAMPLE_CAMPAIGNS).toHaveLength(6)
    expect(SAMPLE_CAMPAIGNS[0]).toBe(DEMO_CAMPAIGN)
    expect(SAMPLE_CAMPAIGN_SLUGS).toEqual(DEMO_CAMPAIGN_SLUGS)
    expect(SAMPLE_CAMPAIGN_SLUGS).toEqual([
      "nuoc-sach-ban-may",
      "bua-com-vung-cao",
      "nhip-cau-dan-sinh",
      "anh-sang-hoc-duong",
      "ky-su-dai-viet",
      "lang-gom-cham",
    ])
    expect(SAMPLE_CAMPAIGNS.filter((c) => c.overview.type === "give")).toHaveLength(4)
    expect(SAMPLE_CAMPAIGNS.filter((c) => c.overview.type === "back")).toHaveLength(2)
  })

  it("places (Dự án mẫu) cleanly at the end of every project title without UI/organizer clutter and maps every slug to a real local cover photo (DOS/Give#671)", () => {
    for (const dataset of SAMPLE_CAMPAIGNS) {
      const { slug, title, shortTitle, organizerName, organizerKindLabel, locationLabel } = dataset.overview

      expect(title.endsWith("(Dự án mẫu)"), `${slug}:title`).toBe(true)
      expect(shortTitle.endsWith("(Dự án mẫu)"), `${slug}:shortTitle`).toBe(true)
      expect(title, `${slug}:title no em-dash`).not.toContain("\u2014")
      expect(shortTitle, `${slug}:shortTitle no em-dash`).not.toContain("\u2014")
      for (const tier of dataset.rewardTiers) {
        expect(tier.title, `${slug}:${tier.id}:title no em-dash`).not.toContain("\u2014")
      }
      expect(title, `${slug}:title`).not.toMatch(/^(?:Chiến dịch mẫu|Dự án mẫu):/)
      expect(shortTitle, `${slug}:shortTitle`).not.toMatch(/^(?:Chiến dịch mẫu|Dự án mẫu):/)

      for (const field of [organizerName, organizerKindLabel, locationLabel]) {
        expect(field, slug).not.toContain("(Tổ chức mẫu)")
        expect(field, slug).not.toContain("(Nhóm sáng tạo mẫu)")
        expect(field, slug).not.toContain("(Địa danh minh họa)")
        expect(field, slug).not.toContain("(Minh họa)")
      }

      const cover = SAMPLE_PROJECT_COVERS[slug]
      expect(cover.src, slug).toBe(`/images/demo/${slug}.jpg`)
      expect(cover.alt.trim().length, slug).toBeGreaterThan(10)
      expect(existsSync(resolve(DEMO_IMAGES_DIR, `${slug}.jpg`)), `${slug}.jpg`).toBe(true)

      expect(
        dataset.overview.daysRemainingLabel.trim().toLocaleLowerCase("vi-VN"),
        `${slug}:daysRemainingLabel!=badgeHighlight`
      ).not.toBe(dataset.overview.badgeHighlight.trim().toLocaleLowerCase("vi-VN"))
    }
  })

  it("reconciles every integer VND figure to the exact dong across all 6 sample projects", () => {
    for (const dataset of SAMPLE_CAMPAIGNS) {
      const { overview, statementRows, milestones, fulfilledSponsorMatch, simulatorMatch, rewardTiers } = dataset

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
        expect(Number.isSafeInteger(value), overview.slug).toBe(true)
        expect(value, overview.slug).toBeGreaterThanOrEqual(0)
      }

      expect(overview.communityMatchedVnd + overview.communityUnmatchedVnd, overview.slug).toBe(
        overview.communityRaisedVnd
      )
      expect(overview.totalResourcesVnd, overview.slug).toBe(overview.communityRaisedVnd + overview.sponsorMatchedVnd)
      expect(overview.remainingVnd, overview.slug).toBe(overview.totalResourcesVnd - overview.disbursedVnd)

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

      expect(communityInSum, overview.slug).toBe(overview.communityRaisedVnd)
      expect(communityMatchedSum, overview.slug).toBe(overview.communityMatchedVnd)
      expect(communityUnmatchedSum, overview.slug).toBe(overview.communityUnmatchedVnd)
      expect(sponsorInSum, overview.slug).toBe(overview.sponsorMatchedVnd)
      expect(totalInSum, overview.slug).toBe(overview.totalResourcesVnd)
      expect(totalOutSum, overview.slug).toBe(overview.disbursedVnd)
      expect(totalInSum - totalOutSum, overview.slug).toBe(overview.remainingVnd)

      if (fulfilledSponsorMatch) {
        expect(fulfilledSponsorMatch.status, overview.slug).toBe("fulfilled")
        expect(fulfilledSponsorMatch.verified_amount_vnd, overview.slug).toBe(overview.sponsorMatchedVnd)
      } else {
        expect(overview.sponsorMatchedVnd, overview.slug).toBe(0)
      }

      if (simulatorMatch) {
        expect(simulatorMatch.status, overview.slug).toBe("active")
        expect(simulatorMatch.verified_amount_vnd, overview.slug).toBeNull()
        expect(simulatorMatch.matched_commitment_vnd + simulatorMatch.remaining_cap_vnd, overview.slug).toBe(
          simulatorMatch.match_cap_vnd
        )
      }

      if (overview.type === "back") {
        expect(rewardTiers.length, overview.slug).toBeGreaterThanOrEqual(2)
        for (const tier of rewardTiers) {
          expect(Number.isSafeInteger(tier.amountVnd)).toBe(true)
          expect(tier.amountVnd).toBeGreaterThan(0)
        }
      } else {
        expect(rewardTiers, overview.slug).toEqual([])
      }

      const milestoneBudgetSum = milestones.reduce((sum, ms) => sum + ms.budgetVnd, 0)
      const milestoneDisbursedSum = milestones.reduce((sum, ms) => sum + ms.disbursedVnd, 0)
      const milestoneProofSum = milestones.reduce((sum, ms) => sum + ms.proof.amountVnd, 0)
      const milestoneShareSum = milestones.reduce((sum, ms) => sum + ms.shareOfDisbursedPercent, 0)
      const docCountSum = milestones.reduce((sum, ms) => sum + ms.proof.documentCount, 0)

      expect(milestoneBudgetSum, overview.slug).toBe(overview.goalVnd)
      expect(milestoneDisbursedSum, overview.slug).toBe(overview.disbursedVnd)
      expect(milestoneProofSum, overview.slug).toBe(overview.disbursedVnd)
      expect(milestoneShareSum, overview.slug).toBe(100)
      expect(docCountSum, overview.slug).toBe(overview.evidenceDocumentCount)

      for (const ms of milestones) {
        const tx = statementRows.find((r) => r.refCode === ms.proof.statementRefCode)
        expect(tx, `${overview.slug}:${ms.id}`).toBeDefined()
        expect(tx?.direction).toBe("out")
        expect(tx?.milestoneId).toBe(ms.id)
        expect(tx?.voucherCode).toBe(ms.proof.voucherCode)
        expect(tx?.amountVnd).toBe(ms.disbursedVnd)
      }

      const needsReviewRows = statementRows.filter((r) => r.reconciliationStatus === "needs_review")
      expect(needsReviewRows, overview.slug).toHaveLength(overview.needsReviewCount)
      expect(
        statementRows.filter((r) => r.direction === "out" && r.reconciliationStatus !== "reconciled"),
        overview.slug
      ).toHaveLength(overview.unexplainedOutCount)

      const refCodes = statementRows.map((r) => r.refCode)
      expect(new Set(refCodes).size, overview.slug).toBe(refCodes.length)
      for (const code of refCodes) {
        expect(code, overview.slug).toMatch(/^GV-DEMO-\d{3}$/)
      }
    }

    // Preserve exact DEMO_CAMPAIGN (#1) totals for backward compatibility
    expect(DEMO_CAMPAIGN.overview.communityRaisedVnd).toBe(180_000_000)
    expect(DEMO_CAMPAIGN.overview.sponsorMatchedVnd).toBe(120_000_000)
    expect(DEMO_CAMPAIGN.overview.totalResourcesVnd).toBe(300_000_000)
    expect(DEMO_CAMPAIGN.overview.disbursedVnd).toBe(210_000_000)
    expect(DEMO_CAMPAIGN.overview.remainingVnd).toBe(90_000_000)
  })

  it("enforces strict fake bank details, GV-DEMO codes, and zero real bank/VietQR patterns across all 6 datasets", () => {
    expect(DEMO_BANK_ACCOUNT.bankName).toBe("Ngân hàng Minh họa (Demo Bank)")
    expect(DEMO_BANK_ACCOUNT.accountNumber).toBe("DEMO-93-GIVE-2026")
    expect(DEMO_BANK_ACCOUNT.accountHolder).toBe("CHIẾN DỊCH MẪU — KHÔNG CHUYỂN TIỀN")
    expect(DEMO_BANK_ACCOUNT.sampleTransferMemo).toBe("GV-DEMO-204")
    expect(DEMO_BANK_ACCOUNT.qrStampText).toBe("MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
    expect(DEMO_DISCLAIMER_BODY).toContain("không chuyển tiền")
    expect(DEMO_SAMPLE_SAFE_NOTICE).toContain("Không nhận chuyển khoản thật")

    for (const dataset of SAMPLE_CAMPAIGNS) {
      expect(dataset.bankAccount.bankName).toBe("Ngân hàng Minh họa (Demo Bank)")
      expect(dataset.bankAccount.accountNumber).toBe("DEMO-93-GIVE-2026")
      expect(dataset.bankAccount.accountHolder).toBe("CHIẾN DỊCH MẪU — KHÔNG CHUYỂN TIỀN")
      expect(dataset.bankAccount.qrStampText).toBe("MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
      expect(dataset.bankAccount.accountNumber).not.toMatch(/^\d{8,16}$/)
    }

    // Serialize all 6 datasets and verify ZERO real bank BINs, EMVCo QR strings, or real bank names
    const serialized = JSON.stringify(SAMPLE_CAMPAIGNS)
    expect(serialized).not.toMatch(/000201/) // EMVCo VietQR payload header
    expect(serialized).not.toMatch(/\b9704\d{2}\b/) // Napas / VietQR bank BIN
    expect(serialized).not.toMatch(
      /\b(?:Vietcombank|Techcombank|MBBank|BIDV|VietinBank|Agribank|VPBank|ACB|TPBank|Sacombank|HDBank|VIB|MSB|OCB|SHB)\b/i
    )

    // Zero Supabase or server imports in demo-campaign.ts
    const source = readFileSync(MODULE_PATH, "utf8")
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
  })

  it("resolves sample projects by slug (including legacy alias) and builds clean /trai-nghiem/<slug> URLs", () => {
    expect(getDemoCampaignBySlug(undefined)).toBe(DEMO_CAMPAIGN)
    expect(getDemoCampaignBySlug("")).toBe(DEMO_CAMPAIGN)
    expect(getDemoCampaignBySlug("nuoc-sach-ban-may")).toBe(DEMO_CAMPAIGN)
    expect(getDemoCampaignBySlug("nuoc-sach-vung-cao-ban-may-demo")).toBe(DEMO_CAMPAIGN)
    expect(getDemoCampaignBySlug("ky-su-dai-viet").overview.slug).toBe("ky-su-dai-viet")
    expect(getDemoCampaignBySlug("lang-gom-cham").overview.type).toBe("back")
    expect(getDemoCampaignBySlug("khong-ton-tai")).toBe(DEMO_CAMPAIGN)

    expect(resolveDemoCampaignSlug("bua-com-vung-cao")).toBe("bua-com-vung-cao")
    expect(resolveDemoCampaignSlug("nuoc-sach-vung-cao-ban-may-demo")).toBe("nuoc-sach-ban-may")
    expect(resolveDemoCampaignSlug("khong-ton-tai")).toBeNull()
    expect(resolveDemoCampaignSlug("")).toBeNull()
    expect(resolveDemoCampaignSlug("__proto__")).toBeNull()
    expect(resolveDemoCampaignSlug("constructor")).toBeNull()
    expect(resolveDemoCampaignSlug("toString")).toBeNull()

    expect(findDemoCampaignBySlug("ky-su-dai-viet")?.overview.slug).toBe("ky-su-dai-viet")
    expect(findDemoCampaignBySlug("nuoc-sach-vung-cao-ban-may-demo")).toBeNull()
    expect(findDemoCampaignBySlug("khong-ton-tai")).toBeNull()

    expect(demoCampaignHref("nhip-cau-dan-sinh")).toBe("/trai-nghiem/nhip-cau-dan-sinh")
    expect(demoCampaignHref("nuoc-sach-ban-may")).toBe("/trai-nghiem/nuoc-sach-ban-may")
  })

  it("provides rich, distinct Story, Updates, FAQ, and Comments content for all 6 sample projects and derives Recent/Top Donors strictly from reconciled statementRows (DOS/Give#984)", () => {
    const firstStoryHeadings = new Set<string>()
    const firstUpdateTitles = new Set<string>()
    const firstFaqQuestions = new Set<string>()

    for (const dataset of SAMPLE_CAMPAIGNS) {
      const { slug, type, totalResourcesVnd } = dataset.overview

      // 4-5 rich story sections per project with unique section IDs & non-empty prose
      expect(dataset.storySections.length, `${slug}:storySections`).toBeGreaterThanOrEqual(4)
      expect(dataset.storySections.length, `${slug}:storySections`).toBeLessThanOrEqual(5)
      const sectionIds = dataset.storySections.map((s) => s.id)
      expect(new Set(sectionIds).size, `${slug}:storyIds`).toBe(sectionIds.length)
      firstStoryHeadings.add(dataset.storySections[0].heading)
      for (const section of dataset.storySections) {
        expect(section.tocLabel.trim().length, `${slug}:${section.id}:tocLabel`).toBeGreaterThan(2)
        expect(section.heading.trim().length, `${slug}:${section.id}:heading`).toBeGreaterThan(5)
        expect(section.paragraphs.length, `${slug}:${section.id}:paragraphs`).toBeGreaterThanOrEqual(2)
      }

      // 3-4 timestamped updates per project, with supporters_only preview on back projects
      expect(dataset.updates.length, `${slug}:updates`).toBeGreaterThanOrEqual(3)
      expect(dataset.updates.length, `${slug}:updates`).toBeLessThanOrEqual(4)
      firstUpdateTitles.add(dataset.updates[0].title)
      if (type === "back") {
        expect(
          dataset.updates.some((u) => u.audience === "supporters_only"),
          `${slug}:supporters_only`
        ).toBe(true)
      }
      for (const update of dataset.updates) {
        expect(Number.isFinite(Date.parse(update.publishedAt)), `${slug}:${update.id}:publishedAt`).toBe(true)
        expect(update.body.length, `${slug}:${update.id}:body`).toBeGreaterThanOrEqual(2)
      }

      // 4-5 project-specific FAQs
      expect(dataset.faqs.length, `${slug}:faqs`).toBeGreaterThanOrEqual(4)
      expect(dataset.faqs.length, `${slug}:faqs`).toBeLessThanOrEqual(5)
      firstFaqQuestions.add(dataset.faqs[0].question)

      // 4-6 realistic community comments with at least 2 organizer replies
      expect(dataset.comments.length, `${slug}:comments`).toBeGreaterThanOrEqual(4)
      expect(dataset.comments.length, `${slug}:comments`).toBeLessThanOrEqual(6)
      expect(dataset.comments.filter((c) => Boolean(c.reply)).length, `${slug}:commentReplies`).toBeGreaterThanOrEqual(
        2
      )

      // Recent & Top Donors derive strictly from inbound statementRows and sum to exact totalResourcesVnd
      const recent = getDemoRecentDonors(dataset)
      const top = getDemoTopDonors(dataset)
      const inboundCount = dataset.statementRows.filter((r) => r.direction === "in").length
      expect(recent, `${slug}:recentLen`).toHaveLength(inboundCount)
      expect(top, `${slug}:topLen`).toHaveLength(inboundCount)
      expect(
        recent.reduce((sum, d) => sum + d.amountVnd, 0),
        `${slug}:recentSum`
      ).toBe(totalResourcesVnd)
      expect(
        top.reduce((sum, d) => sum + d.amountVnd, 0),
        `${slug}:topSum`
      ).toBe(totalResourcesVnd)

      // Verify descending timestamp order for recent and descending VND order for top
      for (let i = 1; i < recent.length; i += 1) {
        expect(Date.parse(recent[i - 1].bookedAt), `${slug}:recentOrder-${i}`).toBeGreaterThanOrEqual(
          Date.parse(recent[i].bookedAt)
        )
      }
      for (let i = 1; i < top.length; i += 1) {
        expect(top[i - 1].amountVnd, `${slug}:topOrder-${i}`).toBeGreaterThanOrEqual(top[i].amountVnd)
      }
      expect(getDemoRecentDonors(dataset, 3)).toHaveLength(3)
      expect(getDemoTopDonors(dataset, 2)).toHaveLength(2)
    }

    // All 6 projects have completely distinct lead story headings, update titles, and FAQ questions
    expect(firstStoryHeadings.size).toBe(6)
    expect(firstUpdateTitles.size).toBe(6)
    expect(firstFaqQuestions.size).toBe(6)
  })

  it("filters sample projects by type and Vietnamese diacritic-insensitive query", () => {
    expect(filterSampleCampaigns()).toHaveLength(6)
    expect(filterSampleCampaigns({ type: "all" })).toHaveLength(6)
    expect(filterSampleCampaigns({ type: "give" })).toHaveLength(4)
    expect(filterSampleCampaigns({ type: "back" })).toHaveLength(2)

    expect(filterSampleCampaigns({ q: "muong te" }).map((c) => c.overview.slug)).toEqual(["bua-com-vung-cao"])
    expect(filterSampleCampaigns({ q: "boardgame" }).map((c) => c.overview.slug)).toEqual(["ky-su-dai-viet"])
    expect(filterSampleCampaigns({ type: "give", q: "boardgame" })).toEqual([])
    expect(filterSampleCampaigns({ q: "khong-khop-gi-het" })).toEqual([])
  })

  it("supports Vietnamese diacritic-insensitive search (including đ/Đ) and accurate filter counts on statement rows", () => {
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

    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "sponsor_match", "")).toHaveLength(1)
    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "disbursement", "")).toHaveLength(3)
    expect(filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "needs_review", "")).toHaveLength(1)

    const linhResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "do khanh linh")
    expect(linhResults.map((r) => r.refCode)).toEqual(["GV-DEMO-007"])

    const sponsorResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "nang luong xanh")
    expect(sponsorResults.map((r) => r.refCode)).toEqual(["GV-DEMO-008"])

    const voucherResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "disbursement", "ct-demo-02")
    expect(voucherResults.map((r) => r.refCode)).toEqual(["GV-DEMO-010"])

    const emptyResults = filterDemoStatementRows(DEMO_CAMPAIGN.statementRows, "all", "khong-ton-tai-xyz")
    expect(emptyResults).toEqual([])
  })

  it("simulates client-only <60s contributions & 1:1 CSR match commitments with exact reconciliation and clean reset (DOS/Give#912)", () => {
    const initial = createInitialDemoSimulationState(DEMO_CAMPAIGN)
    expect(initial.entries).toEqual([])
    expect(initial.statementRows).toHaveLength(DEMO_CAMPAIGN.statementRows.length)
    expect(initial.overview.totalResourcesVnd).toBe(300_000_000)
    expect(initial.simulatorMatch?.remaining_cap_vnd).toBe(30_000_000)

    // Step 1: 500.000 ₫ -> +500.000 ₫ community, +500.000 ₫ CSR commitment (NOT double-counted in sponsorMatchedVnd)
    const afterStep1 = simulateDemoContribution(initial, 500_000)
    expect(afterStep1.entries).toHaveLength(1)
    expect(afterStep1.entries[0].refCode).toBe("GV-DEMO-901")
    expect(afterStep1.entries[0].reconciledInSeconds).toBeLessThan(60)
    expect(afterStep1.entries[0].donationVnd).toBe(500_000)
    expect(afterStep1.entries[0].sponsorMatchVnd).toBe(500_000)
    expect(afterStep1.entries[0].totalImpactVnd).toBe(1_000_000)
    expect(afterStep1.entries[0].cappedByRemaining).toBe(false)
    expect(afterStep1.entries[0].row.isSimulated).toBe(true)
    expect(afterStep1.entries[0].row.counterpartyLabel).toContain(DEMO_SAMPLE_BADGE)

    // Totals reconcile to the exact dong without double-counting un-transferred 1:1 commitment
    expect(afterStep1.overview.communityRaisedVnd).toBe(180_500_000)
    expect(afterStep1.overview.communityMatchedVnd).toBe(175_500_000)
    expect(afterStep1.overview.sponsorMatchedVnd).toBe(120_000_000)
    expect(afterStep1.overview.totalResourcesVnd).toBe(300_500_000)
    expect(afterStep1.overview.remainingVnd).toBe(90_500_000)
    expect(afterStep1.overview.supportersCount).toBe(DEMO_CAMPAIGN.overview.supportersCount + 1)
    expect(afterStep1.statementRows).toHaveLength(DEMO_CAMPAIGN.statementRows.length + 1)
    expect(afterStep1.statementRows[0].refCode).toBe("GV-DEMO-901")

    const inSum = afterStep1.statementRows.filter((r) => r.direction === "in").reduce((s, r) => s + r.amountVnd, 0)
    const outSum = afterStep1.statementRows.filter((r) => r.direction === "out").reduce((s, r) => s + r.amountVnd, 0)
    expect(inSum).toBe(afterStep1.overview.totalResourcesVnd)
    expect(inSum - outSum).toBe(afterStep1.overview.remainingVnd)

    // Simulator 1:1 match cap decrements accurately
    expect(afterStep1.simulatorMatch?.matched_commitment_vnd).toBe(20_500_000)
    expect(afterStep1.simulatorMatch?.remaining_cap_vnd).toBe(29_500_000)
    expect(afterStep1.simulatorMatch?.eligible_community_vnd).toBe(20_500_000)

    // Step 2: amount exceeding remaining cap (40.000.000 ₫ > 29.500.000 ₫) caps cleanly at 29.500.000 ₫
    const afterStep2 = simulateDemoContribution(afterStep1, 40_000_000)
    expect(afterStep2.entries[0].refCode).toBe("GV-DEMO-902")
    expect(afterStep2.entries[0].sponsorMatchVnd).toBe(29_500_000)
    expect(afterStep2.entries[0].cappedByRemaining).toBe(true)
    expect(afterStep2.simulatorMatch?.matched_commitment_vnd).toBe(50_000_000)
    expect(afterStep2.simulatorMatch?.remaining_cap_vnd).toBe(0)

    // Step 3: once cap is 0, donation still reconciles into statement while sponsorMatchVnd is 0
    const afterStep3 = simulateDemoContribution(afterStep2, 100_000)
    expect(afterStep3.entries[0].refCode).toBe("GV-DEMO-903")
    expect(afterStep3.entries[0].sponsorMatchVnd).toBe(0)
    expect(afterStep3.entries[0].cappedByRemaining).toBe(true)

    // Zero real bank names / BINs / EMVCo payloads in simulated rows
    const serialized = JSON.stringify(afterStep3.entries)
    expect(serialized).not.toMatch(/000201/)
    expect(serialized).not.toMatch(/\b9704\d{2}\b/)
    expect(serialized).not.toMatch(
      /\b(?:Vietcombank|Techcombank|MBBank|BIDV|VietinBank|Agribank|VPBank|ACB|TPBank|Sacombank|HDBank|VIB|MSB|OCB|SHB)\b/i
    )

    // Reset restores exact initial snapshot
    const reset = resetDemoSimulationState(afterStep3)
    expect(reset.entries).toEqual([])
    expect(reset.overview).toEqual(DEMO_CAMPAIGN.overview)
    expect(reset.simulatorMatch).toEqual(DEMO_CAMPAIGN.simulatorMatch)
    expect(reset.statementRows).toEqual(DEMO_CAMPAIGN.statementRows)

    // Invalid inputs, non-integer floats & overflow fail closed without mutating state
    expect(simulateDemoContribution(initial, 0)).toBe(initial)
    expect(simulateDemoContribution(initial, -50_000)).toBe(initial)
    expect(simulateDemoContribution(initial, 100_000.75)).toBe(initial)
    expect(simulateDemoContribution(initial, Number.NaN)).toBe(initial)
    expect(simulateDemoContribution(initial, Number.POSITIVE_INFINITY)).toBe(initial)
    expect(simulateDemoContribution(initial, Number.MAX_SAFE_INTEGER)).toBe(initial)

    // Step cap enforcement
    let stepped = initial
    for (let i = 0; i < DEMO_MAX_SIMULATED_STEPS; i += 1) {
      stepped = simulateDemoContribution(stepped, 10_000)
    }
    expect(stepped.entries).toHaveLength(DEMO_MAX_SIMULATED_STEPS)
    expect(simulateDemoContribution(stepped, 10_000)).toBe(stepped)

    // Back project (simulatorMatch === null) simulates cleanly with sponsorMatchVnd === 0
    const backInit = createInitialDemoSimulationState(getDemoCampaignBySlug("ky-su-dai-viet"))
    const backAfter = simulateDemoContribution(backInit, 450_000)
    expect(backAfter.entries[0].refCode).toBe("GV-DEMO-901")
    expect(backAfter.entries[0].sponsorMatchVnd).toBe(0)
    expect(backAfter.overview.totalResourcesVnd).toBe(backInit.overview.totalResourcesVnd + 450_000)
  })

  it("uses date-independent frozen-snapshot labels so no sample shows a contradictory 'Còn N ngày' countdown after its end date (DOS/Give#1137)", () => {
    vi.useFakeTimers()
    try {
      // Advance system clock well past every sample campaign's period end date (latest is 25/12/2026)
      vi.setSystemTime(new Date("2027-06-01T00:00:00Z"))
      const nowMs = Date.now()

      for (const dataset of SAMPLE_CAMPAIGNS) {
        const { slug, daysRemainingLabel, periodLabel } = dataset.overview
        const endDateMatch = periodLabel.match(/(\d{2})\/(\d{2})\/(\d{4})\s*$/)
        expect(endDateMatch, `${slug}:periodLabel`).not.toBeNull()
        const endDateStr = `${endDateMatch![1]}/${endDateMatch![2]}/${endDateMatch![3]}`
        const endMs = Date.UTC(Number(endDateMatch![3]), Number(endDateMatch![2]) - 1, Number(endDateMatch![1]))
        expect(nowMs, `${slug}:clockAfterEnd`).toBeGreaterThan(endMs)

        // Never claim relative remaining days ("Còn N ngày") that contradict a past period
        expect(daysRemainingLabel, `${slug}:noRelativeCountdown`).not.toMatch(/còn\s+\d+\s+ngày/i)

        if (slug === "anh-sang-hoc-duong") {
          expect(daysRemainingLabel).toBe("Đã kết thúc")
        } else {
          expect(daysRemainingLabel, `${slug}:periodEndDate`).toBe(`Đến ${endDateStr}`)
        }
      }
    } finally {
      vi.useRealTimers()
    }
  })
})
