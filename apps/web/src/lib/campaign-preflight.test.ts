import { describe, expect, it } from "vitest"

import {
  buildDeterministicDecree93DisclosureSnippet,
  buildDeterministicFaqDrafts,
  buildDeterministicMilestoneDrafts,
  buildDeterministicPreflightFallback,
  DECREE93_DISCLOSURE_HEADING_VI,
  evaluateCampaignPreflightLocal,
  parsePreflightVndBigInt,
  type CampaignPreflightInput,
} from "./campaign-preflight"

const FIXED_NOW_MS = Date.parse("2026-11-01T00:00:00.000Z")

function makeStrongGiveDraft(overrides: Partial<CampaignPreflightInput> = {}): CampaignPreflightInput {
  return {
    surface: "editor",
    campaignType: "give",
    title: "Hỗ trợ 50 suất học bổng cho học sinh Trường Tiểu học Nậm Pồ",
    summary:
      "Gây quỹ 50 suất học bổng và đồng phục cho học sinh vùng cao tại xã Nậm Pồ, phối hợp nhà trường và UBND xã, sao kê công khai hằng tuần.",
    story: [
      "## Hoàn cảnh & đối tượng thụ hưởng",
      "- Đối tượng thụ hưởng: 50 em học sinh có hoàn cảnh khó khăn tại Trường Tiểu học Nậm Pồ, huyện Nậm Pồ, tỉnh Điện Biên.",
      "- Nhóm tình nguyện phối hợp trực tiếp với Ban Giám hiệu nhà trường và UBND xã Nậm Pồ để lập danh sách xác nhận.",
      "",
      "## Kế hoạch giải ngân & cam kết minh bạch",
      "- Toàn bộ tiền ủng hộ tiếp nhận qua tài khoản ngân hàng riêng của chiến dịch trên Give.",
      "- Giải ngân làm 2 đợt có hóa đơn mua sắm, biên bản bàn giao có chữ ký xác nhận của nhà trường và công khai toàn bộ sao kê ngân hàng đầu vào – đầu ra theo Điều 19 Nghị định 93/2021.",
    ].join("\n"),
    beneficiaryName: "50 học sinh Trường Tiểu học Nậm Pồ",
    beneficiaryRelation: "Nhóm tình nguyện phối hợp cùng Ban Giám hiệu nhà trường",
    goalAmountVnd: "150.000.000",
    startsAt: "2026-11-01T00:00:00.000Z",
    endsAt: "2026-12-20T00:00:00.000Z", // 49 days <= 90 days
    milestones: [
      { title: "Đợt 1: Sách vở và đồng phục", targetAmountVnd: "60.000.000" },
      { title: "Đợt 2: Học bổng tiền mặt", targetAmountVnd: "90.000.000" },
    ],
    ...overrides,
  }
}

function makeStrongBackDraft(overrides: Partial<CampaignPreflightInput> = {}): CampaignPreflightInput {
  return {
    surface: "create",
    campaignType: "back",
    title: "Sổ tay giấy tái chế thủ công in họa tiết làng nghề Việt",
    summary:
      "Dự án sản xuất 500 cuốn sổ tay giấy tái chế thủ công, đã hoàn thiện nguyên mẫu thử nghiệm và dự kiến giao quà sau 45 ngày gọi vốn.",
    story: [
      "## Nguyên mẫu & quy trình sản xuất",
      "- Chúng tôi đã hoàn thiện 3 phiên bản nguyên mẫu (prototype) cùng xưởng giấy thủ công địa phương và thử nghiệm độ bền gáy sách.",
      "- Toàn bộ chi phí in ấn, đóng gói và vận chuyển được chia rõ theo từng mốc sản xuất minh bạch.",
      "",
      "## Lộ trình giao quà & quản trị rủi ro",
      "- Dự kiến đóng gói và giao quà cho người ủng hộ vào tháng 02/2027.",
      "- Rủi ro chậm tiến độ do nguồn cung giấy đã có phương án xưởng dự phòng; chúng tôi cam kết cập nhật tiến độ hai tuần một lần và bảo hành đổi mới nếu sản phẩm lỗi.",
    ].join("\n"),
    goalAmountVnd: "80,000,000",
    startsAt: "2026-11-01T00:00:00.000Z",
    endsAt: "2026-12-15T00:00:00.000Z", // 44 days <= 60 days
    milestones: [
      { title: "Mốc 1: Nguyên liệu & khuôn in", targetAmountVnd: "30000000" },
      { title: "Mốc 2: Sản xuất & giao quà", targetAmountVnd: "50000000" },
    ],
    ...overrides,
  }
}

describe("parsePreflightVndBigInt", () => {
  it("parses plain, dot-grouped, comma-grouped, suffixed, and safe integer VND values exactly", () => {
    expect(parsePreflightVndBigInt("150.000.000")).toBe(150_000_000n)
    expect(parsePreflightVndBigInt("150,000,000")).toBe(150_000_000n)
    expect(parsePreflightVndBigInt("150000000")).toBe(150_000_000n)
    expect(parsePreflightVndBigInt("150.000.000 đ")).toBe(150_000_000n)
    expect(parsePreflightVndBigInt("50,000,000 VND")).toBe(50_000_000n)
    expect(parsePreflightVndBigInt(250_000)).toBe(250_000n)
    expect(parsePreflightVndBigInt(0)).toBe(0n)
    expect(parsePreflightVndBigInt("999999999999999999")).toBe(999_999_999_999_999_999n)
  })

  it("rejects negatives, floats/decimals, mixed separators, NaN, Infinity, and garbage", () => {
    expect(parsePreflightVndBigInt(-10_000)).toBeNull()
    expect(parsePreflightVndBigInt("-10000")).toBeNull()
    expect(parsePreflightVndBigInt(12.5)).toBeNull()
    expect(parsePreflightVndBigInt("12.5")).toBeNull()
    expect(parsePreflightVndBigInt("12,50")).toBeNull()
    expect(parsePreflightVndBigInt("0.500")).toBeNull()
    expect(parsePreflightVndBigInt("0,500")).toBeNull()
    expect(parsePreflightVndBigInt("0.000")).toBeNull()
    expect(parsePreflightVndBigInt("00.500")).toBeNull()
    expect(parsePreflightVndBigInt("150.000,000")).toBeNull()
    expect(parsePreflightVndBigInt(Number.NaN)).toBeNull()
    expect(parsePreflightVndBigInt(Number.POSITIVE_INFINITY)).toBeNull()
    expect(parsePreflightVndBigInt("")).toBeNull()
    expect(parsePreflightVndBigInt("abc")).toBeNull()
    expect(parsePreflightVndBigInt(null)).toBeNull()
    expect(parsePreflightVndBigInt(undefined)).toBeNull()
    expect(parsePreflightVndBigInt("1234567890123456789")).toBeNull() // 19 digits > 18 max
  })
})

describe("evaluateCampaignPreflightLocal", () => {
  it("scores a complete Decree 93 give draft as ready (100/100) with all 7 checks passing", () => {
    const result = evaluateCampaignPreflightLocal(makeStrongGiveDraft(), { nowMs: FIXED_NOW_MS })

    expect(result.score).toBe(100)
    expect(result.tier).toBe("ready")
    expect(result.parsedGoalVnd).toBe("150000000")
    expect(result.riskHighlightsVi).toEqual([])
    expect(result.checks).toHaveLength(7)
    expect(result.checks.every((c) => c.status === "pass")).toBe(true)

    const timelineCheck = result.checks.find((c) => c.id === "timeline")
    expect(timelineCheck?.labelVi).toContain("thiên tai, dịch bệnh, sự cố")
    expect(timelineCheck?.articleRef).toContain("Khoản 2 Điều 8")
    expect(timelineCheck?.articleRef).toContain("Điều 17")
    expect(timelineCheck?.articleRef).not.toContain("Điều 7")
    expect(timelineCheck?.detailVi).toContain("Khoản 2 Điều 8 NĐ 93/2021")
    expect(timelineCheck?.detailVi).not.toContain("Điều 7")
  })

  it("scores a complete reward crowdfunding (back) draft as ready with tailored checks", () => {
    const result = evaluateCampaignPreflightLocal(makeStrongBackDraft(), { nowMs: FIXED_NOW_MS })

    expect(result.score).toBe(100)
    expect(result.tier).toBe("ready")
    expect(result.parsedGoalVnd).toBe("80000000")
    expect(result.checks.every((c) => c.status === "pass")).toBe(true)
    expect(result.checks.find((c) => c.id === "timeline")?.labelVi).toContain("60 ngày")
    expect(result.checks.find((c) => c.id === "timeline")?.articleRef).toBeUndefined()
  })

  it("scores an empty/minimal draft as incomplete (< 50)", () => {
    const result = evaluateCampaignPreflightLocal(
      {
        surface: "create",
        campaignType: "give",
        title: "Cứu",
        summary: "",
        story: "Ngắn quá",
        goalAmountVnd: "5000",
      },
      { nowMs: FIXED_NOW_MS }
    )

    expect(result.score).toBeLessThan(50)
    expect(result.tier).toBe("incomplete")
    expect(result.checks.find((c) => c.id === "title")?.status).toBe("missing")
    expect(result.checks.find((c) => c.id === "story_depth")?.status).toBe("missing")
    expect(result.checks.find((c) => c.id === "goal_and_milestones")?.status).toBe("missing")
    const missingTimeline = result.checks.find((c) => c.id === "timeline")
    expect(missingTimeline?.status).toBe("missing")
    expect(missingTimeline?.articleRef).toContain("Khoản 2 Điều 8")
    expect(missingTimeline?.articleRef).toContain("Điều 17")
    expect(missingTimeline?.detailVi).toContain("Khoản 1 & 2 Điều 17")
    expect(missingTimeline?.detailVi).toContain("Khoản 5 Điều 6")
    expect(missingTimeline?.detailVi).toContain("Khoản 7 Điều 9")
    expect(missingTimeline?.detailVi).toContain("Khoản 2 Điều 8")
    expect(missingTimeline?.detailVi).toContain("thiên tai, dịch bệnh, sự cố")
    expect(missingTimeline?.detailVi).toContain("Mẫu thông báo phụ lục")
    expect(missingTimeline?.detailVi).not.toContain("Điều 7")
  })

  it("flags timeline > 90 days for give (Khoản 2 Điều 8) and > 60 days for back, plus invalid dates", () => {
    const giveTooLong = evaluateCampaignPreflightLocal(
      makeStrongGiveDraft({ endsAt: "2027-03-15T00:00:00.000Z" }), // 134 days > 90
      { nowMs: FIXED_NOW_MS }
    )
    const giveTimeline = giveTooLong.checks.find((c) => c.id === "timeline")
    expect(giveTimeline?.status).toBe("warn")
    expect(giveTimeline?.articleRef).toBe("Khoản 2 Điều 8 NĐ 93/2021")
    expect(giveTimeline?.articleRef).not.toContain("Điều 17")
    expect(giveTimeline?.articleRef).not.toContain("Điều 7")
    expect(giveTimeline?.detailVi).toContain("Khoản 2 Điều 8 NĐ 93/2021")
    expect(giveTimeline?.detailVi).toContain("tổ chức")
    expect(giveTimeline?.detailVi).toContain("thiên tai, dịch bệnh, sự cố")
    expect(giveTimeline?.detailVi).toContain("cam kết")
    expect(giveTimeline?.detailVi).toContain("Mẫu thông báo phụ lục")
    expect(giveTimeline?.detailVi).toContain("bệnh hiểm nghèo")
    expect(giveTimeline?.detailVi).toContain("Điều 22–24")
    expect(giveTimeline?.detailVi).not.toContain("Điều 17")
    expect(giveTimeline?.detailVi).not.toContain("Điều 7")
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("90 ngày"))).toBe(true)
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("Khoản 2 Điều 8 NĐ 93/2021"))).toBe(true)
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("thiên tai, dịch bệnh, sự cố"))).toBe(true)
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("bệnh hiểm nghèo"))).toBe(true)
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("Điều 17"))).toBe(false)
    expect(giveTooLong.riskHighlightsVi.some((h) => h.includes("Điều 7"))).toBe(false)

    const backTooLong = evaluateCampaignPreflightLocal(
      makeStrongBackDraft({ endsAt: "2027-01-20T00:00:00.000Z" }), // 80 days > 60
      { nowMs: FIXED_NOW_MS }
    )
    expect(backTooLong.checks.find((c) => c.id === "timeline")?.status).toBe("warn")
    expect(backTooLong.riskHighlightsVi.some((h) => h.includes("60 ngày"))).toBe(true)

    const pastEnd = evaluateCampaignPreflightLocal(
      makeStrongGiveDraft({ startsAt: null, endsAt: "2026-10-01T00:00:00.000Z" }),
      { nowMs: FIXED_NOW_MS }
    )
    expect(pastEnd.checks.find((c) => c.id === "timeline")?.status).toBe("missing")
    expect(pastEnd.riskHighlightsVi.some((h) => h.includes("quá khứ"))).toBe(true)
  })

  it("warns when goal >= 100M VND has 0 milestones or milestones diverge > 25%", () => {
    const noMilestones = evaluateCampaignPreflightLocal(
      makeStrongGiveDraft({ goalAmountVnd: "100.000.000", milestones: [] }),
      { nowMs: FIXED_NOW_MS }
    )
    expect(noMilestones.checks.find((c) => c.id === "goal_and_milestones")?.status).toBe("warn")
    expect(noMilestones.riskHighlightsVi.some((h) => h.includes("100 triệu"))).toBe(true)

    const diverged = evaluateCampaignPreflightLocal(
      makeStrongGiveDraft({
        goalAmountVnd: "200.000.000",
        milestones: [{ title: "Đợt 1", targetAmountVnd: "50.000.000" }],
      }),
      { nowMs: FIXED_NOW_MS }
    )
    expect(diverged.checks.find((c) => c.id === "goal_and_milestones")?.status).toBe("warn")
    expect(diverged.riskHighlightsVi.some((h) => h.includes("25%"))).toBe(true)
  })

  it("detects off-platform solicitation & pressure traps and caps tier below ready", () => {
    const trap = evaluateCampaignPreflightLocal(
      makeStrongGiveDraft({
        title: "KHẨN CẤP TRONG 2 GIỜ!!! HỖ TRỢ CA MỔ GẤP!!!",
        story:
          makeStrongGiveDraft().story +
          "\nXin mọi người chuyển thẳng STK cá nhân VCB 0011009999888 hoặc inbox nhận STK MoMo gấp trong hôm nay kẻo không kịp!",
      }),
      { nowMs: FIXED_NOW_MS }
    )

    expect(trap.checks.find((c) => c.id === "title")?.status).toBe("warn")
    expect(trap.checks.find((c) => c.id === "offplatform_risk")?.status).toBe("missing")
    expect(trap.score).toBeLessThan(80)
    expect(trap.tier).not.toBe("ready")
    expect(trap.riskHighlightsVi.length).toBeGreaterThanOrEqual(2)
  })

  it("warns when summary exceeds 200 characters", () => {
    const longSummary = evaluateCampaignPreflightLocal(makeStrongGiveDraft({ summary: "A".repeat(205) }), {
      nowMs: FIXED_NOW_MS,
    })
    expect(longSummary.checks.find((c) => c.id === "story_depth")?.status).toBe("warn")
  })

  it("evaluates faq_coverage on editor surface when faqCount is provided (warns on 0, passes on >0, omitted on create)", () => {
    const zeroFaqEditor = evaluateCampaignPreflightLocal(makeStrongGiveDraft({ surface: "editor", faqCount: 0 }), {
      nowMs: FIXED_NOW_MS,
    })
    expect(zeroFaqEditor.checks).toHaveLength(8)
    const zeroFaqCheck = zeroFaqEditor.checks.find((c) => c.id === "faq_coverage")
    expect(zeroFaqCheck?.status).toBe("warn")
    expect(zeroFaqCheck?.articleRef).toContain("Điều 17–19")
    expect(zeroFaqEditor.score).toBe(96)

    const withFaqEditor = evaluateCampaignPreflightLocal(makeStrongGiveDraft({ surface: "editor", faqCount: 3 }), {
      nowMs: FIXED_NOW_MS,
    })
    expect(withFaqEditor.checks).toHaveLength(8)
    const passFaqCheck = withFaqEditor.checks.find((c) => c.id === "faq_coverage")
    expect(passFaqCheck?.status).toBe("pass")
    expect(passFaqCheck?.detailVi).toContain("3 câu hỏi thường gặp")
    expect(withFaqEditor.score).toBe(100)

    const createWithFaqCount = evaluateCampaignPreflightLocal(makeStrongBackDraft({ surface: "create", faqCount: 0 }), {
      nowMs: FIXED_NOW_MS,
    })
    expect(createWithFaqCount.checks.find((c) => c.id === "faq_coverage")).toBeUndefined()
  })
})

describe("buildDeterministicMilestoneDrafts", () => {
  it("returns empty array when targetVnd < 30_000n", () => {
    expect(buildDeterministicMilestoneDrafts(0n, "give")).toEqual([])
    expect(buildDeterministicMilestoneDrafts(29_999n, "give")).toEqual([])
    expect(buildDeterministicMilestoneDrafts(-50_000n, "back")).toEqual([])
  })

  it.each([30_000n, 30_001n, 100_000_001n, 150_000_000n, 999_999_999_999_997n])(
    "splits %s VND into 3 positive stages whose BigInt sum equals targetVnd exactly",
    (targetVnd) => {
      for (const campaignType of ["give", "back"] as const) {
        const drafts = buildDeterministicMilestoneDrafts(targetVnd, campaignType)
        expect(drafts).toHaveLength(3)
        let sum = 0n
        for (const item of drafts) {
          expect(item.title.length).toBeGreaterThan(3)
          expect(item.description.length).toBeGreaterThan(10)
          expect(/^\d+$/.test(item.targetAmountVnd)).toBe(true)
          const amount = BigInt(item.targetAmountVnd)
          expect(amount).toBeGreaterThan(0n)
          sum += amount
        }
        expect(sum).toBe(targetVnd)
      }
    }
  )
})

describe("buildDeterministicPreflightFallback", () => {
  it("produces calm Vietnamese coaching with placeholders and exact-sum milestones without inventing facts", () => {
    const draft: CampaignPreflightInput = {
      surface: "create",
      campaignType: "give",
      title: "Hỗ trợ chi phí điều trị cho bé tại bệnh viện",
      summary: "Chiến dịch gây quỹ viện phí",
      story: "Cần hỗ trợ viện phí cho gia đình khó khăn.",
      goalAmountVnd: "120.000.001",
    }

    const localEval = evaluateCampaignPreflightLocal(draft, { nowMs: FIXED_NOW_MS })
    const coach = buildDeterministicPreflightFallback(draft, localEval)

    expect(coach.provider).toBe("deterministic")
    expect(coach.model).toBe("give-rules-v1")
    expect(coach.improvedTitle).toBeNull()
    expect(coach.improvedSummary).toBeNull()
    expect(coach.polishedStoryOutline).toContain("[điền")
    expect(coach.polishedStoryOutline).toContain("thiên tai, dịch bệnh, sự cố")
    expect(coach.topFixesVi.length).toBeGreaterThan(0)
    expect(coach.suggestedMilestones).toHaveLength(3)
    expect(coach.suggestedFaqs).toHaveLength(3)
    expect(coach.suggestedFaqs[0].question).toContain("tài khoản")
    expect(coach.suggestedFaqs[1].answer).toContain("Nghị định 93")
    expect(coach.suggestedFaqs[2].answer).toContain("Khoản 2 Điều 8")
    expect(coach.suggestedFaqs[2].answer).toContain("thiên tai, dịch bệnh, sự cố")
    expect(coach.decree93DisclosureSnippetVi).toContain(DECREE93_DISCLOSURE_HEADING_VI)
    expect(coach.decree93DisclosureSnippetVi).toContain("Khoản 2 Điều 8")
    expect(coach.decree93DisclosureSnippetVi).toContain("thiên tai, dịch bệnh, sự cố")
    expect(coach.decree93DisclosureSnippetVi).toContain("Điều 17")
    expect(coach.decree93DisclosureSnippetVi).toContain("Điều 19")
    expect(coach.decree93DisclosureSnippetVi).toContain("kinh phí dư")

    const combinedCoachText = [
      coach.coachSummaryVi,
      coach.polishedStoryOutline ?? "",
      coach.decree93DisclosureSnippetVi,
      ...coach.topFixesVi,
      ...coach.suggestedFaqs.map((f) => `${f.question} ${f.answer}`),
    ].join("\n")
    expect(combinedCoachText).not.toMatch(/Điều\s*7\b/)

    const sum = coach.suggestedMilestones.reduce((acc, m) => acc + BigInt(m.targetAmountVnd), 0n)
    expect(sum).toBe(120_000_001n)
  })

  it("builds tailored FAQ drafts and disclosure snippet for both give and back campaigns within field limits", () => {
    const giveFaqs = buildDeterministicFaqDrafts(makeStrongGiveDraft())
    expect(giveFaqs).toHaveLength(3)
    for (const faq of giveFaqs) {
      expect(faq.question.length).toBeLessThanOrEqual(200)
      expect(faq.answer.length).toBeLessThanOrEqual(2000)
    }
    expect(giveFaqs[0].answer).toContain("150.000.000 ₫")
    expect(giveFaqs[1].answer).toContain("50 học sinh Trường Tiểu học Nậm Pồ")

    const backFaqs = buildDeterministicFaqDrafts(makeStrongBackDraft())
    expect(backFaqs).toHaveLength(3)
    expect(backFaqs[0].question).toContain("phần thưởng")
    expect(backFaqs[2].answer).toContain("48 giờ")

    const giveSnippet = buildDeterministicDecree93DisclosureSnippet(makeStrongGiveDraft())
    expect(giveSnippet).toContain(DECREE93_DISCLOSURE_HEADING_VI)
    expect(giveSnippet).toContain("50 học sinh Trường Tiểu học Nậm Pồ")

    const backSnippet = buildDeterministicDecree93DisclosureSnippet(makeStrongBackDraft())
    expect(backSnippet).toContain("60 ngày")
    expect(backSnippet).toContain("VietQR")
  })
})
