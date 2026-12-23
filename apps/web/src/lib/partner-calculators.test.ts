import { describe, expect, it } from "vitest"

import {
  CIT_TAX_DEDUCTION_ADVISORY_NOTE,
  CIT_TAX_DEDUCTION_LEGAL_BASIS,
  computeCorporateMatchSimulation,
  computeOrganizerFeeComparison,
  DEFAULT_AVG_DONOR_GIFT_VND,
  DEFAULT_ORGANIZER_GOAL_VND,
  DEFAULT_SPONSOR_CAP_VND,
  DONOR_AVG_GIFT_PRESETS,
  estimateCitTaxBenefit,
  formatViCount,
  ORGANIZER_GOAL_PRESETS,
  SPONSOR_CAP_PRESETS,
  VIETNAM_STANDARD_CIT_RATE_PERCENT,
} from "@/lib/partner-calculators"

describe("partner-calculators (DOS/Give#512)", () => {
  describe("computeCorporateMatchSimulation", () => {
    it("computes exact 1:1 2x total impact and donor count for the default presets", () => {
      const result = computeCorporateMatchSimulation(DEFAULT_SPONSOR_CAP_VND, DEFAULT_AVG_DONOR_GIFT_VND)
      expect(result.sponsorCapVnd).toBe(100_000_000)
      expect(result.communityRaisedVnd).toBe(100_000_000)
      expect(result.sponsorMatchVnd).toBe(100_000_000)
      expect(result.totalImpactVnd).toBe(200_000_000)
      expect(result.avgDonorGiftVnd).toBe(200_000)
      expect(result.estimatedDonors).toBe(500)
      expect(result.communitySharePercent).toBe(50)
      expect(result.sponsorSharePercent).toBe(50)
      expect(result.singleDonorPreview).toEqual({
        donationVnd: 200_000,
        sponsorMatchVnd: 200_000,
        totalImpactVnd: 400_000,
        cappedByRemaining: false,
      })
    })

    it("produces exact 2x impact and rounded-up donor counts across all preset combinations", () => {
      for (const cap of SPONSOR_CAP_PRESETS) {
        for (const avgGift of DONOR_AVG_GIFT_PRESETS) {
          const sim = computeCorporateMatchSimulation(cap, avgGift)
          expect(sim.communityRaisedVnd).toBe(cap)
          expect(sim.sponsorMatchVnd).toBe(cap)
          expect(sim.totalImpactVnd).toBe(cap * 2)
          expect(sim.estimatedDonors).toBe(Math.ceil(cap / avgGift))
          expect(sim.communitySharePercent + sim.sponsorSharePercent).toBe(100)
        }
      }
    })

    it("clamps zero, negative, and non-finite inputs safely", () => {
      expect(computeCorporateMatchSimulation(0, 200_000)).toMatchObject({
        sponsorCapVnd: 0,
        communityRaisedVnd: 0,
        sponsorMatchVnd: 0,
        totalImpactVnd: 0,
        estimatedDonors: 0,
        communitySharePercent: 0,
        sponsorSharePercent: 0,
      })
      expect(computeCorporateMatchSimulation(-50_000_000, Number.NaN)).toMatchObject({
        sponsorCapVnd: 0,
        totalImpactVnd: 0,
        estimatedDonors: 0,
      })
      expect(computeCorporateMatchSimulation(100_000_000, 0).estimatedDonors).toBe(0)
    })
  })

  describe("computeOrganizerFeeComparison", () => {
    it("computes exact 0% Give.vn vs 5% and 8% benchmark rows at the default 200M goal", () => {
      const comparison = computeOrganizerFeeComparison(DEFAULT_ORGANIZER_GOAL_VND)
      expect(comparison.goalVnd).toBe(200_000_000)
      expect(comparison.minSavedVnd).toBe(10_000_000)
      expect(comparison.maxSavedVnd).toBe(16_000_000)
      expect(comparison.rows).toHaveLength(3)

      const [giveRow, row5, row8] = comparison.rows
      expect(giveRow).toMatchObject({
        id: "give",
        isGive: true,
        platformFeeVnd: 0,
        netToBeneficiaryVnd: 200_000_000,
        savedWithGiveVnd: 0,
      })
      expect(row5).toMatchObject({
        id: "custodial_5",
        isGive: false,
        platformFeeVnd: 10_000_000,
        netToBeneficiaryVnd: 190_000_000,
        savedWithGiveVnd: 10_000_000,
      })
      expect(row8).toMatchObject({
        id: "custodial_8",
        isGive: false,
        platformFeeVnd: 16_000_000,
        netToBeneficiaryVnd: 184_000_000,
        savedWithGiveVnd: 16_000_000,
      })
    })

    it("preserves exact VND conservation (fee + net === goal) for every goal preset", () => {
      for (const goal of ORGANIZER_GOAL_PRESETS) {
        const result = computeOrganizerFeeComparison(goal)
        expect(result.goalVnd).toBe(goal)
        for (const row of result.rows) {
          expect(row.platformFeeVnd + row.netToBeneficiaryVnd).toBe(goal)
        }
      }
      const oneBillion = computeOrganizerFeeComparison(1_000_000_000)
      expect(oneBillion.minSavedVnd).toBe(50_000_000)
      expect(oneBillion.maxSavedVnd).toBe(80_000_000)
    })

    it("clamps invalid goal inputs to zero", () => {
      const result = computeOrganizerFeeComparison(-100)
      expect(result.goalVnd).toBe(0)
      expect(result.minSavedVnd).toBe(0)
      expect(result.maxSavedVnd).toBe(0)
      expect(result.rows.every((r) => r.platformFeeVnd === 0 && r.netToBeneficiaryVnd === 0)).toBe(true)
    })
  })

  describe("formatViCount", () => {
    it("formats Vietnamese integer counts with dot thousands separators", () => {
      expect(formatViCount(500)).toBe("500")
      expect(formatViCount(1250)).toBe("1.250")
      expect(formatViCount(-5)).toBe("0")
    })
  })

  describe("estimateCitTaxBenefit (TT 96/2015/TT-BTC, DOS/Give#1176)", () => {
    it("computes exact 20% CIT tax savings and net after-tax CSR cost with BigInt conservation", () => {
      expect(VIETNAM_STANDARD_CIT_RATE_PERCENT).toBe(20)
      expect(CIT_TAX_DEDUCTION_LEGAL_BASIS).toContain("96/2015/TT-BTC")
      expect(CIT_TAX_DEDUCTION_ADVISORY_NOTE).toContain("96/2015/TT-BTC")
      expect(CIT_TAX_DEDUCTION_ADVISORY_NOTE).toContain("không phải tư vấn thuế")

      for (const cap of SPONSOR_CAP_PRESETS) {
        const res = estimateCitTaxBenefit(cap)
        expect(res.sponsorshipVnd).toBe(BigInt(cap))
        expect(res.citRatePercent).toBe(20)
        expect(res.estimatedTaxSavingsVnd).toBe((BigInt(cap) * 20n) / 100n)
        expect(res.netAfterTaxCostVnd).toBe(BigInt(cap) - res.estimatedTaxSavingsVnd)
        expect(res.estimatedTaxSavingsVnd + res.netAfterTaxCostVnd).toBe(res.sponsorshipVnd)
      }
    })

    it("handles multi-trillion BigInt values above Number.MAX_SAFE_INTEGER and odd VND floor conservation", () => {
      const huge = 10_000_000_000_000_000_000n
      const hugeResult = estimateCitTaxBenefit(huge)
      expect(hugeResult.estimatedTaxSavingsVnd).toBe(2_000_000_000_000_000_000n)
      expect(hugeResult.netAfterTaxCostVnd).toBe(8_000_000_000_000_000_000n)
      expect(hugeResult.estimatedTaxSavingsVnd + hugeResult.netAfterTaxCostVnd).toBe(huge)

      // Conservative floor on odd VND so savings are never overstated
      const odd = estimateCitTaxBenefit(101n)
      expect(odd.estimatedTaxSavingsVnd).toBe(20n)
      expect(odd.netAfterTaxCostVnd).toBe(81n)
      expect(odd.estimatedTaxSavingsVnd + odd.netAfterTaxCostVnd).toBe(101n)
    })

    it("supports numeric strings, custom clamped rates, and safely clamps invalid/negative inputs to 0n", () => {
      expect(estimateCitTaxBenefit("250000000")).toEqual({
        sponsorshipVnd: 250_000_000n,
        citRatePercent: 20,
        estimatedTaxSavingsVnd: 50_000_000n,
        netAfterTaxCostVnd: 200_000_000n,
      })

      expect(estimateCitTaxBenefit(-100_000_000)).toEqual({
        sponsorshipVnd: 0n,
        citRatePercent: 20,
        estimatedTaxSavingsVnd: 0n,
        netAfterTaxCostVnd: 0n,
      })

      expect(estimateCitTaxBenefit("not-a-number")).toEqual({
        sponsorshipVnd: 0n,
        citRatePercent: 20,
        estimatedTaxSavingsVnd: 0n,
        netAfterTaxCostVnd: 0n,
      })

      expect(estimateCitTaxBenefit(Number.NaN, Number.NaN)).toEqual({
        sponsorshipVnd: 0n,
        citRatePercent: 0,
        estimatedTaxSavingsVnd: 0n,
        netAfterTaxCostVnd: 0n,
      })

      expect(estimateCitTaxBenefit(100_000_000n, 150)).toEqual({
        sponsorshipVnd: 100_000_000n,
        citRatePercent: 100,
        estimatedTaxSavingsVnd: 100_000_000n,
        netAfterTaxCostVnd: 0n,
      })
    })
  })
})
