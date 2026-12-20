import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import { buildCsv } from "./csv"
import type { FulfillmentPledge } from "./fulfillment"
import {
  answeredQuestionIds,
  buildFulfillmentCsvRows,
  CAMPAIGN_SURVEY_COLUMNS,
  canBackerSubmitSurvey,
  canDraftSurvey,
  canPublishSurvey,
  chosenOptionsByQuestion,
  countCampaignSurveyResponses,
  fulfillmentExportHref,
  generateQuestionId,
  getCampaignSurvey,
  getPledgeSurveyResponse,
  isSurveyFulfillmentLocked,
  listAllCampaignSurveyResponses,
  listCampaignSurveyResponses,
  listOpenSurveysForCampaigns,
  listRespondedContributionIds,
  parseSurveyAnswers,
  parseSurveyQuestions,
  SURVEY_RESPONSE_COLUMNS,
  surveyState,
  validateSurveyAnswersInput,
  validateSurveyDraftInput,
  type CampaignSurvey,
  type PledgeSurveyResponse,
  type SurveyQuestion,
} from "./surveys"
import { fakeDb, op, type Call } from "@/test/fake-db"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const SURVEY_ID = "33333333-3333-4333-8333-333333333333"
const PLEDGE_1 = "44444444-4444-4444-8444-444444444444"
const PLEDGE_2 = "55555555-5555-4555-8555-555555555555"
const TIER_1 = "66666666-6666-4666-8666-666666666666"

const SAMPLE_QUESTIONS: SurveyQuestion[] = [
  { id: "shirt_size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
  { id: "engrave_name", label: "Tên khắc trên hộp", type: "text", required: true, placeholder: "Ví dụ: Minh" },
  { id: "delivery_note", label: "Ghi chú giao hàng", type: "textarea", required: false, help_text: "Tùy chọn" },
]

describe("surveys — column invariants and lifecycle helpers", () => {
  it("never selects '*' or user_id on pledge_survey_responses", () => {
    expect(CAMPAIGN_SURVEY_COLUMNS).not.toContain("*")
    expect(SURVEY_RESPONSE_COLUMNS).not.toContain("*")
    expect(SURVEY_RESPONSE_COLUMNS.split(",").map((c) => c.trim())).not.toContain("user_id")
  })

  it("checks campaign status gates for drafting and publishing", () => {
    expect(canDraftSurvey({ type: "back", status: "live" })).toBe(true)
    expect(canDraftSurvey({ type: "back", status: "succeeded" })).toBe(true)
    expect(canDraftSurvey({ type: "back", status: "draft" })).toBe(false)
    expect(canDraftSurvey({ type: "back", status: "failed" })).toBe(false)
    expect(canDraftSurvey({ type: "give", status: "live" })).toBe(false)

    expect(canPublishSurvey({ type: "back", status: "succeeded" })).toBe(true)
    expect(canPublishSurvey({ type: "back", status: "live" })).toBe(false)
    expect(canPublishSurvey({ type: "give", status: "succeeded" })).toBe(false)
  })

  it("checks fulfillment lock, surveyState, and canBackerSubmitSurvey", () => {
    expect(isSurveyFulfillmentLocked(null)).toBe(false)
    expect(isSurveyFulfillmentLocked("pending")).toBe(false)
    expect(isSurveyFulfillmentLocked("in_progress")).toBe(false)
    expect(isSurveyFulfillmentLocked("issue")).toBe(false)
    expect(isSurveyFulfillmentLocked("shipped")).toBe(true)
    expect(isSurveyFulfillmentLocked("delivered")).toBe(true)

    expect(surveyState(null)).toBe("none")
    expect(surveyState({ published_at: null, closed_at: null })).toBe("draft")
    expect(surveyState({ published_at: "2026-12-01T00:00:00Z", closed_at: null })).toBe("open")
    expect(surveyState({ published_at: "2026-12-01T00:00:00Z", closed_at: "2026-12-02T00:00:00Z" })).toBe("closed")

    const openSurvey = { published_at: "2026-12-01T00:00:00Z", closed_at: null }
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "paid",
        fulfillmentStatus: "in_progress",
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: openSurvey,
      })
    ).toBe(true)
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "paid",
        fulfillmentStatus: "issue",
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: openSurvey,
      })
    ).toBe(true)
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "paid",
        fulfillmentStatus: "shipped",
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: openSurvey,
      })
    ).toBe(false)
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "payment_due",
        fulfillmentStatus: null,
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: openSurvey,
      })
    ).toBe(false)
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "paid",
        fulfillmentStatus: null,
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: { published_at: "2026-12-01T00:00:00Z", closed_at: "2026-12-02T00:00:00Z" },
      })
    ).toBe(false)
    expect(
      canBackerSubmitSurvey({
        pledgeStatus: "paid",
        fulfillmentStatus: null,
        campaignType: "back",
        campaignStatus: "succeeded",
        survey: { published_at: null, closed_at: null },
      })
    ).toBe(false)
  })

  it("generates deduplicated ASCII snake_case question IDs from Vietnamese labels", () => {
    const existing = new Set<string>()
    const id1 = generateQuestionId("Kích cỡ áo thun (Đỏ/Đen)", existing, 1)
    expect(id1).toBe("kich_co_ao_thun_do_den")
    existing.add(id1)
    const id2 = generateQuestionId("Kích cỡ áo thun (Đỏ/Đen)", existing, 2)
    expect(id2).toBe("kich_co_ao_thun_do_den_2")
    expect(generateQuestionId("constructor", new Set(), 3)).toBe("cau_3")
    expect(generateQuestionId("!!!", new Set(), 4)).toBe("cau_4")
  })
})

describe("validateSurveyDraftInput", () => {
  it("normalizes and accepts valid draft questions", () => {
    const result = validateSurveyDraftInput({
      title: "  Khảo sát giao quà  ",
      intro: "  Điền giúp mình nhé  ",
      questions: [
        {
          id: "shirt_size",
          label: "  Kích cỡ áo  ",
          type: "choice",
          required: true,
          options: [" S ", " M "],
          help_text: "  Chọn đúng size  ",
          placeholder: "ignored on choice",
        },
        {
          id: "note",
          label: "Ghi chú",
          type: "textarea",
          required: false,
          placeholder: "  Nhập ghi chú  ",
        },
      ],
    })
    expect(result).toEqual({
      ok: true,
      data: {
        title: "Khảo sát giao quà",
        intro: "Điền giúp mình nhé",
        questions: [
          {
            id: "shirt_size",
            label: "Kích cỡ áo",
            type: "choice",
            required: true,
            help_text: "Chọn đúng size",
            options: ["S", "M"],
          },
          {
            id: "note",
            label: "Ghi chú",
            type: "textarea",
            required: false,
            placeholder: "Nhập ghi chú",
          },
        ],
      },
    })
  })

  it("rejects empty/overlong titles, empty/16+ questions, duplicate/invalid IDs, and bad choice options", () => {
    expect(validateSurveyDraftInput({ title: "   ", questions: SAMPLE_QUESTIONS }).ok).toBe(false)
    expect(validateSurveyDraftInput({ title: "a".repeat(161), questions: SAMPLE_QUESTIONS }).ok).toBe(false)
    expect(validateSurveyDraftInput({ title: "OK", intro: "a".repeat(2001), questions: SAMPLE_QUESTIONS }).ok).toBe(
      false
    )
    expect(validateSurveyDraftInput({ title: "OK", questions: [] }).ok).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: Array.from({ length: 16 }, (_, i) => ({
          id: `q_${i}`,
          label: `Câu ${i}`,
          type: "text",
          required: false,
        })),
      }).ok
    ).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: [{ id: "Bad-ID", label: "Câu 1", type: "text", required: true }],
      }).ok
    ).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: [
          { id: "dup", label: "Câu 1", type: "text", required: true },
          { id: "dup", label: "Câu 2", type: "text", required: false },
        ],
      }).ok
    ).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: [{ id: "c1", label: "Size", type: "choice", required: true, options: ["S"] }],
      }).ok
    ).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: [{ id: "c1", label: "Size", type: "choice", required: true, options: ["S", " S "] }],
      }).ok
    ).toBe(false)
    expect(
      validateSurveyDraftInput({
        title: "OK",
        questions: [{ id: "t1", label: "Text", type: "text", required: true, options: ["A", "B"] }],
      }).ok
    ).toBe(false)
  })
})

describe("validateSurveyAnswersInput", () => {
  it("trims answers, omits blank optional answers, and enforces required/choice/length bounds", () => {
    expect(
      validateSurveyAnswersInput(SAMPLE_QUESTIONS, {
        shirt_size: " M ",
        engrave_name: "  Nguyễn Minh  ",
        delivery_note: "   ",
      })
    ).toEqual({
      ok: true,
      data: { shirt_size: "M", engrave_name: "Nguyễn Minh" },
    })

    expect(validateSurveyAnswersInput(SAMPLE_QUESTIONS, { shirt_size: "M" }).ok).toBe(false)
    expect(validateSurveyAnswersInput(SAMPLE_QUESTIONS, { shirt_size: "XXL", engrave_name: "Minh" }).ok).toBe(false)
    expect(validateSurveyAnswersInput(SAMPLE_QUESTIONS, { shirt_size: "M", engrave_name: "a".repeat(301) }).ok).toBe(
      false
    )
    expect(
      validateSurveyAnswersInput(SAMPLE_QUESTIONS, {
        shirt_size: "M",
        engrave_name: "Minh",
        delivery_note: "b".repeat(2001),
      }).ok
    ).toBe(false)
    expect(
      validateSurveyAnswersInput(SAMPLE_QUESTIONS, {
        shirt_size: "M",
        engrave_name: "Minh",
        unknown_field: "evil",
      }).ok
    ).toBe(false)
  })
})

describe("parse helpers and locked-question detection", () => {
  it("filters malformed questions and prototype-pollution answer keys", () => {
    const parsed = parseSurveyQuestions([
      { id: "shirt_size", label: "Size", type: "choice", required: true, options: ["S", "M"] },
      { id: "__proto__", label: "Bad", type: "text", required: false },
      { id: "broken_choice", label: "Bad", type: "choice", required: true, options: ["OnlyOne"] },
    ])
    expect(parsed).toHaveLength(1)
    expect(parsed[0].id).toBe("shirt_size")

    const answers = parseSurveyAnswers({ shirt_size: "M", constructor: "evil", bad: 123 })
    expect(answers).toEqual({ shirt_size: "M" })
  })

  it("extracts answeredQuestionIds and scopes chosenOptionsByQuestion strictly to valid choice options", () => {
    const responses: Pick<PledgeSurveyResponse, "answers">[] = [
      {
        answers: {
          shirt_size: "M",
          engrave_name: "Nguyễn Văn A - 0901234567",
          delivery_note: "123 Lê Lợi, Q1, TP.HCM",
        },
      },
      { answers: { shirt_size: "S", delivery_note: "" } },
      { answers: { shirt_size: "INVALID_OPTION" } },
    ]
    expect([...answeredQuestionIds(responses)].sort()).toEqual(["delivery_note", "engrave_name", "shirt_size"])
    expect(chosenOptionsByQuestion(responses, SAMPLE_QUESTIONS)).toEqual({
      shirt_size: ["M", "S"],
    })
    // Free-text and textarea answers must never leak into chosenOptions (PII / RSC payload protection).
    const serialized = JSON.stringify(chosenOptionsByQuestion(responses, SAMPLE_QUESTIONS))
    expect(serialized).not.toContain("Nguyễn Văn A")
    expect(serialized).not.toContain("0901234567")
    expect(serialized).not.toContain("123 Lê Lợi")
    expect(serialized).not.toContain("INVALID_OPTION")
  })
})

describe("buildFulfillmentCsvRows + buildCsv formula neutralization", () => {
  it("builds consolidated fulfillment + survey rows and neutralizes spreadsheet formulas", () => {
    const pledges: FulfillmentPledge[] = [
      {
        id: PLEDGE_1,
        reference_code: "GVAB12CD",
        public_name: "=CMD('calc')",
        is_anonymous: false,
        intended_amount: 500_000,
        received_amount: 500_000,
        reward_tier_id: TIER_1,
        shipping_address: {
          recipient: "Nguyễn Minh",
          phone: "+84901234567",
          address: "12 Lê Lợi, Q1",
          extra: "Giờ hành chính",
        },
        fulfillment_status: "in_progress",
        fulfillment_note: "@note",
        fulfillment_updated_at: "2026-12-01T03:00:00Z",
        created_at: "2026-11-20T03:00:00Z",
      },
      {
        id: PLEDGE_2,
        reference_code: "GVXY99ZZ",
        public_name: null,
        is_anonymous: true,
        intended_amount: 200_000,
        received_amount: 200_000,
        reward_tier_id: null,
        shipping_address: null,
        fulfillment_status: null,
        fulfillment_note: null,
        fulfillment_updated_at: null,
        created_at: "2026-11-21T03:00:00Z",
      },
    ]
    const responses = new Map<string, PledgeSurveyResponse>([
      [
        PLEDGE_1,
        {
          id: "resp-1",
          survey_id: SURVEY_ID,
          campaign_id: CAMPAIGN_ID,
          contribution_id: PLEDGE_1,
          answers: { shirt_size: "M", engrave_name: '=HYPERLINK("http://evil")' },
          submitted_at: "2026-12-02T03:00:00Z",
          updated_at: "2026-12-02T03:00:00Z",
        },
      ],
    ])
    const survey: Pick<CampaignSurvey, "questions" | "published_at"> = {
      published_at: "2026-12-01T00:00:00Z",
      questions: [
        { id: "shirt_size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M"] },
        { id: "engrave_name", label: "Tên khắc", type: "text", required: false },
      ],
    }

    const rows = buildFulfillmentCsvRows({
      pledges,
      tierTitle: new Map([[TIER_1, "Bản đặc biệt"]]),
      survey,
      responsesByContributionId: responses,
    })
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain("Trạng thái khảo sát")
    expect(rows[0]).toContain("Kích cỡ áo")
    expect(rows[1][8]).toBe("12 Lê Lợi, Q1 · Giờ hành chính")
    expect(rows[1][12]).toBe("Đã trả lời")
    expect(rows[2][12]).toBe("Chưa trả lời")

    const csv = buildCsv(rows)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("'=CMD('calc')")
    expect(csv).toContain("'+84901234567")
    expect(csv).toContain("'@note")
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"')
  })

  it("omits survey columns when no published survey exists and builds export href cleanly", () => {
    const rows = buildFulfillmentCsvRows({
      pledges: [],
      tierTitle: new Map(),
      survey: null,
      responsesByContributionId: new Map(),
    })
    expect(rows[0]).not.toContain("Trạng thái khảo sát")
    expect(fulfillmentExportHref(CAMPAIGN_ID)).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giao-qua/export`)
    expect(fulfillmentExportHref(CAMPAIGN_ID, { tier: TIER_1, status: "shipped" })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN_ID}/giao-qua/export?tier=${TIER_1}&status=shipped`
    )
  })
})

describe("surveys — RLS query helpers", () => {
  it("queries campaign_surveys and pledge_survey_responses with explicit column lists (never user_id)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: SURVEY_ID,
              campaign_id: CAMPAIGN_ID,
              title: "Khảo sát",
              intro: null,
              questions: SAMPLE_QUESTIONS,
              published_at: "2026-12-01T00:00:00Z",
              closed_at: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "pledge_survey_responses") {
        return {
          count: 1,
          data: [
            {
              id: "resp-1",
              survey_id: SURVEY_ID,
              campaign_id: CAMPAIGN_ID,
              contribution_id: PLEDGE_1,
              answers: { shirt_size: "M" },
              submitted_at: "2026-12-02T00:00:00Z",
              updated_at: "2026-12-02T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }, calls) as unknown as Db

    const openMap = await listOpenSurveysForCampaigns(db, [CAMPAIGN_ID])
    expect(openMap.get(CAMPAIGN_ID)?.title).toBe("Khảo sát")

    const respMap = await listCampaignSurveyResponses(db, CAMPAIGN_ID, [PLEDGE_1, PLEDGE_2])
    expect(respMap.get(PLEDGE_1)?.answers.shirt_size).toBe("M")

    const allResp = await listAllCampaignSurveyResponses(db, CAMPAIGN_ID)
    expect(allResp).toHaveLength(1)

    const count = await countCampaignSurveyResponses(db, CAMPAIGN_ID)
    expect(count).toBe(1)

    const responded = await listRespondedContributionIds(db, [PLEDGE_1])
    expect(responded.has(PLEDGE_1)).toBe(true)

    for (const call of calls) {
      if (call.target === "pledge_survey_responses") {
        const selected = String(op(call, "select")?.[0] ?? "")
        expect(selected).not.toContain("*")
        expect(selected).not.toContain("user_id")
      }
    }
  })

  it("handles single-row helpers cleanly", async () => {
    const db = fakeDb((call) => {
      if (call.target === "campaign_surveys") {
        return {
          data: {
            id: SURVEY_ID,
            campaign_id: CAMPAIGN_ID,
            title: "Khảo sát",
            intro: "Xin chào",
            questions: SAMPLE_QUESTIONS,
            published_at: null,
            closed_at: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        }
      }
      if (call.target === "pledge_survey_responses") {
        return {
          data: {
            id: "resp-1",
            survey_id: SURVEY_ID,
            campaign_id: CAMPAIGN_ID,
            contribution_id: PLEDGE_1,
            answers: { shirt_size: "S" },
            submitted_at: "2026-12-02T00:00:00Z",
            updated_at: "2026-12-02T00:00:00Z",
          },
        }
      }
      return undefined
    }) as unknown as Db

    const survey = await getCampaignSurvey(db, CAMPAIGN_ID)
    expect(survey?.intro).toBe("Xin chào")

    const response = await getPledgeSurveyResponse(db, PLEDGE_1)
    expect(response?.answers.shirt_size).toBe("S")
  })
})
