import { describe, expect, it } from "vitest"

import {
  balanceLastMilestone,
  BUDGET_CATEGORIES,
  BUDGET_DECREE93_REMINDERS,
  BUDGET_PLANNER_FAQS,
  BUDGET_PLANNER_PRESETS,
  type BudgetPlanDraft,
  buildBudgetCsv,
  buildBudgetCsvFilename,
  buildMarkdownBudgetSummary,
  buildPlainTextBudgetSummary,
  clampPercent,
  clampQuantity,
  computeShareBps,
  CONTINGENCY_WARNING_THRESHOLD_BPS,
  createDraftFromPreset,
  evaluateBudgetPlan,
  formatBpsPercent,
  formatVndBigInt,
  MAX_ITEM_QUANTITY,
  MAX_VND_UNIT_AMOUNT,
  parseStoredBudgetDraft,
  parseVndBigInt,
  PROOF_TYPES,
  sanitizeBudgetText,
  serializeBudgetDraft,
} from "./budget-planner"

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage)\b|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

describe("budget-planner engine (DOS/Give#551)", () => {
  it("provides 4 rich Vietnamese presets that are balanced, within <= 15% contingency, and ready to publish", () => {
    expect(BUDGET_PLANNER_PRESETS).toHaveLength(4)
    expect(BUDGET_PLANNER_PRESETS.map((p) => p.id)).toEqual([
      "scholarship",
      "clean_water",
      "emergency_relief",
      "creative_back",
    ])
    expect(BUDGET_CATEGORIES).toHaveLength(5)
    expect(PROOF_TYPES).toHaveLength(5)
    expect(BUDGET_DECREE93_REMINDERS.length).toBeGreaterThanOrEqual(4)
    expect(BUDGET_PLANNER_FAQS.length).toBeGreaterThanOrEqual(4)

    for (const preset of BUDGET_PLANNER_PRESETS) {
      const draft = createDraftFromPreset(preset.id)
      const evalResult = evaluateBudgetPlan(draft)

      expect(evalResult.grandTotalVnd).toBeGreaterThan(0n)
      expect(evalResult.allocatedTotalVnd).toBe(evalResult.grandTotalVnd)
      expect(evalResult.unallocatedVnd).toBe(0n)
      expect(evalResult.isBalanced).toBe(true)
      expect(evalResult.isContingencyHigh).toBe(false)
      expect(evalResult.contingencyBps).toBeLessThanOrEqual(CONTINGENCY_WARNING_THRESHOLD_BPS)
      expect(evalResult.status).toBe("ready")
      expect(evalResult.diagnostics).toHaveLength(0)
    }

    // Spot-check exact preset grand totals
    expect(evaluateBudgetPlan(createDraftFromPreset("scholarship")).grandTotalVnd).toBe(150_000_000n)
    expect(evaluateBudgetPlan(createDraftFromPreset("clean_water")).grandTotalVnd).toBe(275_000_000n)
    expect(evaluateBudgetPlan(createDraftFromPreset("emergency_relief")).grandTotalVnd).toBe(280_000_000n)
    expect(evaluateBudgetPlan(createDraftFromPreset("creative_back")).grandTotalVnd).toBe(200_000_000n)
  })

  it("maintains exact BigInt precision for > 10B VND and beyond Number.MAX_SAFE_INTEGER without float drift", () => {
    const hugeDraft: BudgetPlanDraft = {
      presetId: "clean_water",
      campaignTitle: "Chương trình cầu dân sinh & nước sạch liên tỉnh",
      campaignType: "charity",
      items: [
        {
          id: "big-1",
          category: "construction",
          label: "Cầu dân sinh bê tông dự ứng lực",
          quantity: 1000,
          unitCostVnd: "12345678901234", // 12.345.678.901.234 ₫ × 1000 = 12.345.678.901.234.000 ₫ (> MAX_SAFE_INTEGER)
          notes: "Kiểm thử độ chính xác BigInt vượt ngưỡng số thực 53-bit",
        },
        {
          id: "big-2",
          category: "direct_aid",
          label: "Thiết bị lọc nước cộng đồng",
          quantity: 1,
          unitCostVnd: "1", // + 1 ₫ must NEVER be lost to IEEE-754 rounding
          notes: "",
        },
      ],
      milestones: [
        {
          id: "big-m1",
          title: "Đợt 1: Thi công",
          allocationMode: "amount",
          percent: 0,
          amountVnd: "999999999999999",
          plannedPhase: "Quý 1",
          proofType: "acceptance_report",
        },
        {
          id: "big-m2",
          title: "Đợt 2: Nghiệm thu",
          allocationMode: "amount",
          percent: 0,
          amountVnd: "1",
          plannedPhase: "Quý 2",
          proofType: "handover_minutes",
        },
      ],
    }

    const evaluation = evaluateBudgetPlan(hugeDraft)
    const expectedTotal = 12_345_678_901_234_001n
    expect(evaluation.grandTotalVnd).toBe(expectedTotal)
    expect(formatVndBigInt(evaluation.grandTotalVnd)).toBe("12.345.678.901.234.001\u00a0₫")
    expect(evaluation.allocatedTotalVnd).toBe(1_000_000_000_000_000n)
    expect(evaluation.unallocatedVnd).toBe(expectedTotal - 1_000_000_000_000_000n)

    // 15 billion VND campaign split 30/50/20 stays exact to the last đồng
    const fifteenBillion: BudgetPlanDraft = {
      presetId: "clean_water",
      campaignTitle: "Dự án 15 tỷ đồng",
      campaignType: "charity",
      items: [
        {
          id: "b15-1",
          category: "construction",
          label: "Hạng mục chính",
          quantity: 3,
          unitCostVnd: "4500000000", // 13.5B
          notes: "",
        },
        {
          id: "b15-2",
          category: "contingency",
          label: "Dự phòng 10%",
          quantity: 1,
          unitCostVnd: "1500000000", // 1.5B (exact 10%)
          notes: "",
        },
      ],
      milestones: [
        {
          id: "m1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 30,
          amountVnd: "0",
          plannedPhase: "Q1",
          proofType: "red_invoice",
        },
        {
          id: "m2",
          title: "Đợt 2",
          allocationMode: "percent",
          percent: 50,
          amountVnd: "0",
          plannedPhase: "Q2",
          proofType: "acceptance_report",
        },
        {
          id: "m3",
          title: "Đợt 3",
          allocationMode: "percent",
          percent: 20,
          amountVnd: "0",
          plannedPhase: "Q3",
          proofType: "bank_statement",
        },
      ],
    }

    const eval15B = evaluateBudgetPlan(fifteenBillion)
    expect(eval15B.grandTotalVnd).toBe(15_000_000_000n)
    expect(eval15B.contingencyBps).toBe(1000)
    expect(eval15B.milestones.map((m) => m.resolvedAmountVnd)).toEqual([4_500_000_000n, 7_500_000_000n, 3_000_000_000n])
    expect(eval15B.unallocatedVnd).toBe(0n)
    expect(eval15B.status).toBe("ready")
  })

  it("clamps negative, NaN, Infinity, decimal, and malformed numeric inputs safely", () => {
    expect(parseVndBigInt(-50000)).toBe(0n)
    expect(parseVndBigInt("-100.000")).toBe(0n)
    expect(parseVndBigInt(Number.NaN)).toBe(0n)
    expect(parseVndBigInt(Number.POSITIVE_INFINITY)).toBe(0n)
    expect(parseVndBigInt("1.5")).toBe(0n)
    expect(parseVndBigInt("50.000,50")).toBe(0n)
    expect(parseVndBigInt("1e6")).toBe(0n)
    expect(parseVndBigInt("abc")).toBe(0n)
    expect(parseVndBigInt("2.500.000 ₫")).toBe(2_500_000n)
    expect(parseVndBigInt("1,200,000 VND")).toBe(1_200_000n)
    expect(parseVndBigInt(9_999_999_999_999_999_999n)).toBe(MAX_VND_UNIT_AMOUNT)

    expect(clampQuantity(-5)).toBe(0)
    expect(clampQuantity(Number.NaN)).toBe(0)
    expect(clampQuantity(Number.POSITIVE_INFINITY)).toBe(0)
    expect(clampQuantity("abc")).toBe(0)
    expect(clampQuantity(5_000_000)).toBe(MAX_ITEM_QUANTITY)
    expect(clampQuantity("12")).toBe(12)

    expect(clampPercent(-10)).toBe(0)
    expect(clampPercent(Number.NaN)).toBe(0)
    expect(clampPercent(150)).toBe(100)
    expect(clampPercent("45")).toBe(45)
  })

  it("handles 0 items and 0 milestones gracefully without division-by-zero", () => {
    const emptyDraft: BudgetPlanDraft = {
      presetId: "scholarship",
      campaignTitle: "Dự toán trống",
      campaignType: "charity",
      items: [],
      milestones: [],
    }

    const evaluation = evaluateBudgetPlan(emptyDraft)
    expect(evaluation.grandTotalVnd).toBe(0n)
    expect(evaluation.contingencyBps).toBe(0)
    expect(evaluation.allocatedTotalVnd).toBe(0n)
    expect(evaluation.unallocatedVnd).toBe(0n)
    expect(evaluation.isBalanced).toBe(false)
    expect(evaluation.status).toBe("incomplete")
    expect(evaluation.diagnostics.map((d) => d.code)).toContain("empty_budget")

    expect(computeShareBps(100n, 0n)).toBe(0)
    expect(formatBpsPercent(0)).toBe("0%")
    expect(formatBpsPercent(1500)).toBe("15%")
    expect(formatBpsPercent(714)).toBe("7,14%")
    expect(formatBpsPercent(1250)).toBe("12,5%")
    expect(formatVndBigInt(-250_000n)).toBe("-250.000\u00a0₫")
  })

  it("flags contingency threshold strictly above 15% (1500 bps) and escalates > 25% to danger", () => {
    // Exactly 15.00% -> OK
    const at15: BudgetPlanDraft = {
      presetId: "scholarship",
      campaignTitle: "Đúng ngưỡng 15%",
      campaignType: "charity",
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "85000000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "15000000", notes: "" },
      ],
      milestones: [
        {
          id: "m1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 100,
          amountVnd: "0",
          plannedPhase: "Tuần 1",
          proofType: "bank_statement",
        },
      ],
    }
    const evalAt15 = evaluateBudgetPlan(at15)
    expect(evalAt15.contingencyBps).toBe(1500)
    expect(evalAt15.isContingencyHigh).toBe(false)
    expect(evalAt15.status).toBe("ready")

    // 14.996% -> rounds to 1500 bps (15%), strictly <= 15% so stays ready
    const at14996: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "85004000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "14996000", notes: "" },
      ],
    }
    const evalAt14996 = evaluateBudgetPlan(at14996)
    expect(evalAt14996.contingencyBps).toBe(1500)
    expect(evalAt14996.isContingencyHigh).toBe(false)
    expect(evalAt14996.status).toBe("ready")
    expect(evalAt14996.diagnostics).toHaveLength(0)
    expect(buildPlainTextBudgetSummary(at14996, evalAt14996)).toContain("(15%)")
    expect(buildMarkdownBudgetSummary(at14996, evalAt14996)).toContain("(15%)")
    expect(buildBudgetCsv(at14996, evalAt14996)).toContain("Dự phòng phát sinh (VND),14996000,15%")
    expect(buildBudgetCsv(at14996, evalAt14996)).toContain("Dự phòng phát sinh,1,14996000,15%")

    // 15.004% -> rounds half-up to 1500 bps (15%) but exact BigInt share is strictly > 15%
    const at15004: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "84996000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "15004000", notes: "" },
      ],
    }
    const evalAt15004 = evaluateBudgetPlan(at15004)
    expect(evalAt15004.contingencyBps).toBe(1500)
    expect(evalAt15004.isContingencyHigh).toBe(true)
    expect(evalAt15004.status).toBe("needs_attention")
    const diag15004 = evalAt15004.diagnostics.find((d) => d.code === "high_contingency")
    expect(diag15004?.severity).toBe("warning")
    expect(diag15004?.title).toBe("Tỷ lệ dự phòng cao (> 15%)")
    expect(buildPlainTextBudgetSummary(at15004, evalAt15004)).toContain("Dự phòng phát sinh: 15.004.000\u00a0₫ (> 15%)")
    expect(buildPlainTextBudgetSummary(at15004, evalAt15004)).not.toContain(
      "Dự phòng phát sinh: 15.004.000\u00a0₫ (15%)"
    )
    expect(buildPlainTextBudgetSummary(at15004, evalAt15004)).toContain("= 15.004.000\u00a0₫ (> 15%)")
    expect(buildMarkdownBudgetSummary(at15004, evalAt15004)).toContain(
      "**Dự phòng phát sinh:** 15.004.000\u00a0₫ (> 15%)"
    )
    expect(buildMarkdownBudgetSummary(at15004, evalAt15004)).not.toContain(
      "**Dự phòng phát sinh:** 15.004.000\u00a0₫ (15%)"
    )
    expect(buildMarkdownBudgetSummary(at15004, evalAt15004)).toContain("**15.004.000\u00a0₫** | > 15% |")
    expect(buildBudgetCsv(at15004, evalAt15004)).toContain("Dự phòng phát sinh (VND),15004000,> 15%")
    expect(buildBudgetCsv(at15004, evalAt15004)).toContain("Dự phòng phát sinh,1,15004000,> 15%")
    expect(buildBudgetCsv(at15004, evalAt15004)).toContain("15004000,15004000,> 15%")

    // Split contingency summing to 15.004%: each item stays at its own % while category total shows > 15%
    const split15004: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "84996000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng A", quantity: 1, unitCostVnd: "10000000", notes: "" },
        { id: "3", category: "contingency", label: "Dự phòng B", quantity: 1, unitCostVnd: "5004000", notes: "" },
      ],
    }
    const evalSplit15004 = evaluateBudgetPlan(split15004)
    expect(evalSplit15004.isContingencyHigh).toBe(true)
    expect(buildPlainTextBudgetSummary(split15004, evalSplit15004)).toContain("= 10.000.000\u00a0₫ (10%)")
    expect(buildPlainTextBudgetSummary(split15004, evalSplit15004)).toContain("= 5.004.000\u00a0₫ (5%)")
    expect(buildBudgetCsv(split15004, evalSplit15004)).toContain("Dự phòng phát sinh,2,15004000,> 15%")

    // 16% -> warning
    const at16: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "84000000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "16000000", notes: "" },
      ],
    }
    const evalAt16 = evaluateBudgetPlan(at16)
    expect(evalAt16.contingencyBps).toBe(1600)
    expect(evalAt16.isContingencyHigh).toBe(true)
    expect(evalAt16.diagnostics.find((d) => d.code === "high_contingency")?.severity).toBe("warning")

    // 25.004% -> escalates to danger on exact BigInt boundary
    const at25004: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "74996000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "25004000", notes: "" },
      ],
    }
    const evalAt25004 = evaluateBudgetPlan(at25004)
    expect(evalAt25004.contingencyBps).toBe(2500)
    expect(evalAt25004.isContingencyHigh).toBe(true)
    expect(evalAt25004.diagnostics.find((d) => d.code === "high_contingency")?.severity).toBe("danger")

    // 30% -> danger
    const at30: BudgetPlanDraft = {
      ...at15,
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "70000000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "30000000", notes: "" },
      ],
    }
    const evalAt30 = evaluateBudgetPlan(at30)
    expect(evalAt30.contingencyBps).toBe(3000)
    expect(evalAt30.diagnostics.find((d) => d.code === "high_contingency")?.severity).toBe("danger")
  })

  it("detects under-allocation, over-allocation, and balances the last milestone cleanly", () => {
    const base = createDraftFromPreset("scholarship")
    const underDraft: BudgetPlanDraft = {
      ...base,
      milestones: [
        { ...base.milestones[0], allocationMode: "percent", percent: 30 },
        { ...base.milestones[1], allocationMode: "percent", percent: 50 },
      ],
    }
    const underEval = evaluateBudgetPlan(underDraft)
    expect(underEval.unallocatedVnd).toBe(30_000_000n)
    expect(underEval.diagnostics.map((d) => d.code)).toContain("under_allocated")

    const balanced = balanceLastMilestone(underDraft)
    const balancedEval = evaluateBudgetPlan(balanced)
    expect(balancedEval.unallocatedVnd).toBe(0n)
    expect(balancedEval.isBalanced).toBe(true)

    const overDraft: BudgetPlanDraft = {
      ...base,
      milestones: [
        { ...base.milestones[0], allocationMode: "percent", percent: 60 },
        { ...base.milestones[1], allocationMode: "percent", percent: 60 },
      ],
    }
    const overEval = evaluateBudgetPlan(overDraft)
    expect(overEval.unallocatedVnd).toBe(-30_000_000n)
    expect(overEval.diagnostics.find((d) => d.code === "over_allocated")?.severity).toBe("danger")
  })

  it("sanitizes XSS payloads and control characters in plain-text and Markdown exports", () => {
    const maliciousDraft: BudgetPlanDraft = {
      presetId: "scholarship",
      campaignTitle: "Học bổng <script>alert(1)</script>\u0007 2026",
      campaignType: "charity",
      items: [
        {
          id: "x1",
          category: "direct_aid",
          label: "Sách <img src=x onerror=alert(1)> | Vở viết",
          quantity: 10,
          unitCostVnd: "100000",
          notes: "Ghi chú \n\r <b>đậm</b>",
        },
      ],
      milestones: [
        {
          id: "xm1",
          title: "Đợt 1 <iframe src=evil> | Giải ngân",
          allocationMode: "percent",
          percent: 100,
          amountVnd: "1000000",
          plannedPhase: "Tuần 1 <svg/onload=1>",
          proofType: "red_invoice",
        },
      ],
    }

    expect(sanitizeBudgetText("Hello\u0000<script>x</script>")).toBe("Hello scriptx/script")

    const plain = buildPlainTextBudgetSummary(maliciousDraft)
    const md = buildMarkdownBudgetSummary(maliciousDraft)

    for (const output of [plain, md]) {
      expect(output).not.toContain("<script")
      expect(output).not.toContain("<img")
      expect(output).not.toContain("<iframe")
      expect(output).not.toContain("<svg")
      expect(output).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/)
      expect(output).toContain("1.000.000\u00a0₫")
      expect(output).toContain("93/2021/NĐ-CP")
    }

    // Markdown table escapes pipe characters so columns never break
    expect(md).toContain("Vở viết")
    expect(md).toContain("\\|")
  })

  it("serializes and parses localStorage drafts safely and rejects corrupted payloads", () => {
    const draft = createDraftFromPreset("creative_back")
    const serialized = serializeBudgetDraft(draft)
    const parsed = parseStoredBudgetDraft(serialized)

    expect(parsed).toEqual(draft)
    expect(parseStoredBudgetDraft(null)).toBeNull()
    expect(parseStoredBudgetDraft("")).toBeNull()
    expect(parseStoredBudgetDraft("{broken json")).toBeNull()
    expect(parseStoredBudgetDraft("[]")).toBeNull()
    expect(parseStoredBudgetDraft(JSON.stringify({ presetId: "scholarship" }))).toBeNull()

    // Invalid nested categories/proofs/numbers are normalized safely without throwing
    const dirty = JSON.stringify({
      presetId: "unknown_preset",
      campaignTitle: "  Test <tag> ",
      campaignType: "charity",
      items: [{ id: "i1", category: "bogus", label: "Mục 1", quantity: -5, unitCostVnd: "-100", notes: "" }],
      milestones: [
        {
          id: "m1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 999,
          amountVnd: "abc",
          plannedPhase: "Tuần 1",
          proofType: "bogus_proof",
        },
      ],
    })
    const recovered = parseStoredBudgetDraft(dirty)
    expect(recovered).not.toBeNull()
    expect(recovered?.presetId).toBe("scholarship")
    expect(recovered?.campaignTitle).toBe("Test tag")
    expect(recovered?.items[0].category).toBe("direct_aid")
    expect(recovered?.items[0].quantity).toBe(0)
    expect(recovered?.items[0].unitCostVnd).toBe("0")
    expect(recovered?.milestones[0].percent).toBe(100)
    expect(recovered?.milestones[0].proofType).toBe("bank_statement")
  })

  it("keeps all user-facing budget planner FAQs, reminders, presets, diagnostics, and exports free of raw engineering jargon (DOS/Give#838)", () => {
    const privacyFaq = BUDGET_PLANNER_FAQS.find((f) => f.id === "budget-privacy-local")
    expect(privacyFaq?.answer).toContain("ngay trên trình duyệt của thiết bị bạn đang dùng")

    const emptyEval = evaluateBudgetPlan({
      presetId: "scholarship",
      campaignTitle: "Dự toán kiểm tra",
      campaignType: "charity",
      items: [],
      milestones: [],
    })
    const highContingencyOverEval = evaluateBudgetPlan({
      presetId: "scholarship",
      campaignTitle: "Dự toán kiểm tra vượt mức",
      campaignType: "charity",
      items: [
        { id: "1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "70000000", notes: "" },
        { id: "2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "30000000", notes: "" },
      ],
      milestones: [
        {
          id: "m1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 60,
          amountVnd: "0",
          plannedPhase: "Q1",
          proofType: "red_invoice",
        },
        {
          id: "m2",
          title: "Đợt 2",
          allocationMode: "percent",
          percent: 60,
          amountVnd: "0",
          plannedPhase: "Q2",
          proofType: "bank_statement",
        },
      ],
    })

    const sampleDraft = createDraftFromPreset("scholarship")
    const userFacingStrings = [
      ...BUDGET_CATEGORIES.flatMap((c) => [c.label, c.shortLabel, c.description]),
      ...PROOF_TYPES.flatMap((p) => [p.label, p.shortLabel]),
      ...BUDGET_DECREE93_REMINDERS.flatMap((r) => [r.articleRef, r.title, r.description]),
      ...BUDGET_PLANNER_PRESETS.flatMap((p) => [
        p.name,
        p.shortName,
        p.badgeLabel,
        p.summary,
        p.draft.campaignTitle,
        ...p.draft.items.flatMap((i) => [i.label, i.notes]),
        ...p.draft.milestones.flatMap((m) => [m.title, m.plannedPhase]),
      ]),
      ...BUDGET_PLANNER_FAQS.flatMap((f) => [f.question, f.answer]),
      emptyEval.statusLabel,
      emptyEval.statusDescription,
      ...emptyEval.diagnostics.flatMap((d) => [d.title, d.message]),
      highContingencyOverEval.statusLabel,
      highContingencyOverEval.statusDescription,
      ...highContingencyOverEval.diagnostics.flatMap((d) => [d.title, d.message]),
      buildPlainTextBudgetSummary(sampleDraft),
      buildMarkdownBudgetSummary(sampleDraft),
      buildBudgetCsv(sampleDraft),
    ]

    for (const entry of userFacingStrings) {
      expect(entry).not.toMatch(FORBIDDEN_JARGON_REGEX)
    }
  })

  it("builds UTF-8 BOM RFC-4180 formula-safe CSV with Vietnamese diacritics, BigInt totals, and milestone subtotals (DOS/Give#1203)", () => {
    const presetDraft = createDraftFromPreset("scholarship")
    const csv = buildBudgetCsv(presetDraft)

    // Starts with UTF-8 BOM for Windows/macOS Excel Vietnamese diacritics
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")
    expect(csv).toContain("Học bổng Tiếp sức đến trường vùng cao 2026")
    expect(csv).toContain("Hỗ trợ trực tiếp / Hiện vật")
    expect(csv).toContain("Hóa đơn GTGT / Hóa đơn đỏ")
    // Exact integer BigInt VND amounts & totals
    expect(csv).toContain("Tổng dự toán (VND),150000000,100%")
    expect(csv).toContain("TỔNG CỘNG DỰ TOÁN,,,150000000,100%,")
    expect(csv).toContain("TỔNG PHÂN BỔ GIẢI NGÂN,,,150000000,100%,,")
    expect(csv).toContain("CÒN LẠI CHƯA PHÂN BỔ,,,0,,,")

    // Filename slug is clean ASCII kebab-case
    expect(buildBudgetCsvFilename(presetDraft)).toBe("give-du-toan-hoc-bong-tiep-suc-den-truong-vung-cao-2026.csv")
    expect(buildBudgetCsvFilename({ campaignTitle: "   ", presetId: "clean_water" })).toBe(
      "give-du-toan-clean-water.csv"
    )
  })

  it("neutralizes spreadsheet formula-injection payloads and RFC-4180 quotes commas, double-quotes, and newlines in CSV export", () => {
    const adversarialDraft: BudgetPlanDraft = {
      presetId: "scholarship",
      campaignTitle: '=CMD("calc"), "dự án"\nDòng 2',
      campaignType: "charity",
      items: [
        {
          id: "inj-1",
          category: "direct_aid",
          label: "+1+1",
          quantity: 1,
          unitCostVnd: "1000000",
          notes: "-2+3",
        },
        {
          id: "inj-2",
          category: "logistics",
          label: "@SUM(A1:A10)",
          quantity: 2,
          unitCostVnd: "500000",
          notes: '\t=HYPERLINK("https://evil.example")',
        },
        {
          id: "inj-3",
          category: "verification",
          label: 'Kiểm định "chuẩn", mẫu 1\r\nGhi chú dòng 2',
          quantity: 1,
          unitCostVnd: "500000",
          notes: "\r=1+1",
        },
      ],
      milestones: [
        {
          id: "inj-m1",
          title: '  =IMPORTXML("https://evil.example","//a")',
          allocationMode: "amount",
          percent: 0,
          amountVnd: "3000000",
          plannedPhase: "\u200b+2+2",
          proofType: "red_invoice",
        },
      ],
    }

    const csv = buildBudgetCsv(adversarialDraft)
    expect(csv.startsWith("\uFEFF")).toBe(true)

    // RFC-4180 doubled quotes + quoted commas/newlines + leading single-quote neutralization
    expect(csv).toContain('"\'=CMD(""calc""), ""dự án""\nDòng 2"')
    expect(csv).toContain(",'+1+1,")
    expect(csv).toContain(",'-2+3\r\n")
    expect(csv).toContain(",'@SUM(A1:A10),")
    expect(csv).toContain('"\'\t=HYPERLINK(""https://evil.example"")"\r\n')
    expect(csv).toContain('"Kiểm định ""chuẩn"", mẫu 1\r\nGhi chú dòng 2"')
    expect(csv).toContain('"\'\r=1+1"\r\n')
    expect(csv).toContain('"\'  =IMPORTXML(""https://evil.example"",""//a"")"')
    expect(csv).toContain(",'\u200b+2+2,")

    // Over-allocated delta (3,000,000 allocated vs 2,500,000 total = 500,000 over) emitted as positive integer VND
    expect(csv).toContain("Tổng dự toán (VND),2500000,100%")
    expect(csv).toContain("TỔNG PHÂN BỔ GIẢI NGÂN,,,3000000,120%,,")
    expect(csv).toContain("CHÊNH LỆCH VƯỢT DỰ TOÁN,,,500000,,,")
  })

  it("preserves exact BigInt precision beyond Number.MAX_SAFE_INTEGER and handles empty drafts in buildBudgetCsv", () => {
    const hugeDraft: BudgetPlanDraft = {
      presetId: "clean_water",
      campaignTitle: "Cầu dân sinh liên tỉnh",
      campaignType: "charity",
      items: [
        {
          id: "big-1",
          category: "construction",
          label: "Cầu bê tông",
          quantity: 1000,
          unitCostVnd: "12345678901234",
          notes: "",
        },
        {
          id: "big-2",
          category: "direct_aid",
          label: "Phụ kiện",
          quantity: 1,
          unitCostVnd: "1",
          notes: "",
        },
      ],
      milestones: [
        {
          id: "big-m1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 100,
          amountVnd: "0",
          plannedPhase: "Q1",
          proofType: "acceptance_report",
        },
      ],
    }

    const hugeCsv = buildBudgetCsv(hugeDraft)
    expect(hugeCsv).toContain("12345678901234001")
    expect(hugeCsv).toContain("Tổng dự toán (VND),12345678901234001,100%")
    expect(hugeCsv).toContain("TỔNG PHÂN BỔ GIẢI NGÂN,,,12345678901234001,100%,,")

    const emptyCsv = buildBudgetCsv({
      presetId: "scholarship",
      campaignTitle: "",
      campaignType: "charity",
      items: [],
      milestones: [],
    })
    expect(emptyCsv.startsWith("\uFEFF")).toBe(true)
    expect(emptyCsv).toContain("Chưa có hạng mục nào")
    expect(emptyCsv).toContain("Chưa thiết lập đợt giải ngân")
    expect(emptyCsv).toContain("Tổng dự toán (VND),0,0%")

    // Exported plain-text and Markdown summaries must not contain literal U+2014 em-dashes (DOS/Give#1578).
    const emptyDraft = {
      presetId: "scholarship" as const,
      campaignTitle: "",
      campaignType: "charity" as const,
      items: [],
      milestones: [],
    }
    expect(buildPlainTextBudgetSummary(emptyDraft)).not.toContain("\u2014")
    expect(buildMarkdownBudgetSummary(emptyDraft)).not.toContain("\u2014")
    expect(buildMarkdownBudgetSummary(emptyDraft)).toContain("| - | - | Chưa có hạng mục |")
    expect(buildMarkdownBudgetSummary(emptyDraft)).toContain("| - | Chưa thiết lập đợt giải ngân | - |")
    expect(buildPlainTextBudgetSummary(hugeDraft)).not.toContain("\u2014")
    expect(buildMarkdownBudgetSummary(hugeDraft)).not.toContain("\u2014")
  })
})
