import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { getCampaignStarterTemplate } from "@/lib/campaign-starter-templates"
import { calculateCrowdfundingBudget, CROWDFUNDING_PROJECT_PRESETS } from "@/lib/crowdfunding-calculator"
import {
  buildVerticalCalculatorHref,
  buildVerticalDraftHref,
  COHORT_1_COMPARISON_ROWS,
  COHORT_1_QUALIFICATION_CHECKLIST,
  DEFAULT_FOUNDING_CREATOR_VERTICAL,
  FOUNDING_CREATOR_MARKET_DISCLAIMER,
  FOUNDING_CREATOR_VERTICAL_SLUGS,
  FOUNDING_CREATOR_VERTICALS,
  getFoundingCreatorVertical,
  parseFoundingCreatorVertical,
  parseOptionalFoundingCreatorVertical,
} from "@/lib/founding-creator-verticals"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const BANNED_JARGON_REGEX = /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|supabase|vercel|postgres)\b/i

describe("founding-creator-verticals (Give v142D, DOS/Give#1851)", () => {
  it("defines the 3 canonical verticals with realistic Vietnamese benchmarks, 3-tier rewards, 4-week checklist, and valid preset/template links", () => {
    expect(FOUNDING_CREATOR_VERTICAL_SLUGS).toEqual(["indie-game", "sach-truyen", "san-pham-sang-tao"])
    expect(DEFAULT_FOUNDING_CREATOR_VERTICAL).toBe("indie-game")
    expect(FOUNDING_CREATOR_VERTICALS).toHaveLength(3)

    for (const vertical of FOUNDING_CREATOR_VERTICALS) {
      expect(vertical.rewardTiers).toHaveLength(3)
      expect(vertical.preLaunchChecklist).toHaveLength(4)
      expect(vertical.preLaunchChecklist.map((w) => w.week)).toEqual([1, 2, 3, 4])

      // Calculator preset alignment: defaults must align with the matching crowdfunding preset
      const calcPreset = CROWDFUNDING_PROJECT_PRESETS.find((p) => p.id === vertical.calculatorPresetId)
      expect(calcPreset, `Missing calculator preset for ${vertical.slug}`).toBeDefined()
      expect(vertical.calculatorDefaults.moq).toBe(calcPreset!.input.moq)
      expect(vertical.calculatorDefaults.unitCostVnd).toBe(calcPreset!.input.unitProductionCostVnd)

      const computed = calculateCrowdfundingBudget(calcPreset!.input)
      expect(vertical.calculatorDefaults.shippingVnd).toBe(computed.blendedShippingPerUnitVnd)
      expect(vertical.calculatorDefaults.avgPledgeVnd).toBeGreaterThanOrEqual(300_000)
      expect(vertical.calculatorDefaults.avgPledgeVnd).toBeLessThanOrEqual(500_000)

      // Starter template alignment: targetTemplate must be a valid creative ("back") template
      const starter = getCampaignStarterTemplate(vertical.calculatorDefaults.targetTemplate)
      expect(starter, `Missing starter template for ${vertical.slug}`).not.toBeNull()
      expect(starter?.type).toBe("back")

      // Deep-link builders
      expect(buildVerticalCalculatorHref(vertical.slug)).toBe(`/du-toan-goi-von?vertical=${vertical.slug}`)
      expect(buildVerticalDraftHref(vertical.slug)).toBe(
        `/tao-chien-dich?kind=creative&template=${vertical.calculatorDefaults.targetTemplate}`
      )
    }
  })

  it("enforces strict allowlist parsing and fails closed on missing, invalid, XSS, or prototype-pollution inputs", () => {
    expect(parseFoundingCreatorVertical("indie-game")).toBe("indie-game")
    expect(parseFoundingCreatorVertical("sach-truyen")).toBe("sach-truyen")
    expect(parseFoundingCreatorVertical("san-pham-sang-tao")).toBe("san-pham-sang-tao")
    expect(parseFoundingCreatorVertical("  SACH-TRUYEN  ")).toBe("sach-truyen")
    expect(parseFoundingCreatorVertical(["san-pham-sang-tao", "indie-game"])).toBe("san-pham-sang-tao")

    expect(parseOptionalFoundingCreatorVertical("sach-truyen")).toBe("sach-truyen")
    expect(parseOptionalFoundingCreatorVertical("  INDIE-GAME ")).toBe("indie-game")

    const invalidInputs: unknown[] = [
      undefined,
      null,
      "",
      "   ",
      [],
      [123],
      42,
      {},
      "unknown-vertical",
      "__proto__",
      "constructor",
      "toString",
      "valueOf",
      "<script>alert(1)</script>",
      "indie-game&evil=1",
      "../etc/passwd",
    ]
    for (const raw of invalidInputs) {
      expect(parseOptionalFoundingCreatorVertical(raw)).toBeNull()
      expect(parseFoundingCreatorVertical(raw)).toBe(DEFAULT_FOUNDING_CREATOR_VERTICAL)
      expect(getFoundingCreatorVertical(raw).slug).toBe(DEFAULT_FOUNDING_CREATOR_VERTICAL)
      expect(buildVerticalCalculatorHref(raw)).toBe("/du-toan-goi-von?vertical=indie-game")
      expect(buildVerticalDraftHref(raw)).toBe("/tao-chien-dich?kind=creative&template=vn_indie_game_saas")
    }
  })

  it("keeps honest neutral Vietnamese copy with zero U+2014 em-dashes, zero lookbehind regexes, zero PII, and zero unverified third-party fee percentages", () => {
    const source = readFileSync(resolve(__dirname, "founding-creator-verticals.ts"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[=!]/)

    const allCopy = [
      FOUNDING_CREATOR_MARKET_DISCLAIMER,
      ...FOUNDING_CREATOR_VERTICALS.flatMap((v) => [
        v.label,
        v.shortLabel,
        v.headline,
        v.description,
        ...v.examples,
        v.marketScaleLabel,
        v.avgPledgeLabel,
        v.moqGuidanceLabel,
        v.leadTimeLabel,
        v.marketContextNote,
        v.moqLeadTimeNote,
        ...v.rewardTiers.flatMap((t) => [t.name, t.priceRangeLabel, t.summary, t.deliverables]),
        ...v.preLaunchChecklist.flatMap((w) => [w.title, w.action]),
      ]),
      ...COHORT_1_COMPARISON_ROWS.flatMap((r) => [r.criterion, r.giveBack, r.international, r.manualPreorder]),
      ...COHORT_1_QUALIFICATION_CHECKLIST.flatMap((item) => [item.title, item.detail]),
    ].join("\n")

    expect(allCopy).not.toContain("\u2014")
    expect(allCopy).not.toMatch(BANNED_JARGON_REGEX)
    expect(detectTextPiiKinds(allCopy)).toEqual([])
    expect(FOUNDING_CREATOR_MARKET_DISCLAIMER).toContain("150 triệu đến 1,5 tỷ")
    expect(FOUNDING_CREATOR_MARKET_DISCLAIMER).toContain("300.000 đến 500.000")
    expect(FOUNDING_CREATOR_MARKET_DISCLAIMER).toContain("25 quốc gia")

    const comparisonText = COHORT_1_COMPARISON_ROWS.map(
      (r) => `${r.criterion} ${r.giveBack} ${r.international} ${r.manualPreorder}`
    ).join(" ")
    expect(comparisonText).not.toMatch(/\b(?:5%|8%|10%|3-5%|8-10%)\b/)
    expect(COHORT_1_QUALIFICATION_CHECKLIST.length).toBeGreaterThanOrEqual(4)
  })
})
