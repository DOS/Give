import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { draftCategoryLabelFromSlug } from "@/app/tao-chien-dich/DraftCampaignCardPreview"

import {
  buildCreateFromDemoHref,
  CAMPAIGN_STARTER_TEMPLATES,
  demoSlugToStarterTemplateId,
  getCampaignStarterTemplate,
  getStarterTemplatesByType,
  hasUserTypedDraftContent,
  parseStarterTemplateParam,
} from "./campaign-starter-templates"
import { formatTemplateGoal, getCampaignTemplate } from "./campaign-templates"
import { SAMPLE_CAMPAIGN_CARDS } from "./demo-campaign-cards"
import { parseVnd } from "./format"
import { detectTextPiiKinds } from "./pii-guard"
import { MIN_GOAL, newCampaignSchema } from "./validation"

const FORBIDDEN_JARGON_RE =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|Dự án có quà tặng|gộp/i

describe("campaign-starter-templates (Give v103C, DOS/Give#1413; Give v139A, DOS/Give#1808)", () => {
  it("defines 9 curated Vietnamese starter templates (5 new VN crowdfunding + 1 creative + 3 give) with valid fields and zero PII", () => {
    expect(CAMPAIGN_STARTER_TEMPLATES).toHaveLength(9)
    expect(CAMPAIGN_STARTER_TEMPLATES.map((t) => t.id)).toEqual([
      "vn_boardgame_book",
      "vn_hardware_craft",
      "vn_film_music_event",
      "vn_indie_game_saas",
      "vn_ocop_sustainable",
      "creative_community_project",
      "highland_meals_scholarship",
      "medical_hardship_support",
      "disaster_emergency_relief",
    ])
    expect(getStarterTemplatesByType("back")).toHaveLength(6)
    expect(getStarterTemplatesByType("give")).toHaveLength(3)
    expect(getStarterTemplatesByType("back").map((t) => t.id)).toEqual([
      "vn_boardgame_book",
      "vn_hardware_craft",
      "vn_film_music_event",
      "vn_indie_game_saas",
      "vn_ocop_sustainable",
      "creative_community_project",
    ])
    expect(getStarterTemplatesByType("give").map((t) => t.id)).toEqual([
      "highland_meals_scholarship",
      "medical_hardship_support",
      "disaster_emergency_relief",
    ])

    for (const template of CAMPAIGN_STARTER_TEMPLATES) {
      expect(template.label.trim().length).toBeGreaterThan(5)
      expect(template.shortDescription.trim().length).toBeGreaterThan(10)
      expect(template.title.length).toBeGreaterThanOrEqual(5)
      expect(template.title.length).toBeLessThanOrEqual(120)
      expect(template.summary.length).toBeGreaterThan(20)
      expect(template.summary.length).toBeLessThanOrEqual(200)
      expect(template.story.length).toBeGreaterThanOrEqual(150)
      expect(template.story.length).toBeLessThanOrEqual(50_000)
      expect(template.story).toContain("## ")
      expect(template.story).toMatch(/\[[^\]]+\]/)
      expect(template.title).toContain("[Tên địa phương]")
      expect(template.goalAmount).toBeGreaterThanOrEqual(MIN_GOAL)
      expect(parseVnd(formatTemplateGoal(template.goalAmount))).toBe(template.goalAmount)
      expect(template.durationDays).toBeGreaterThanOrEqual(7)
      expect(template.durationDays).toBeLessThanOrEqual(90)

      // Maps cleanly to a compatible server template and optional DraftCampaignCardPreview category label
      const mapped = getCampaignTemplate(template.campaignTemplateId)
      expect(mapped).not.toBeNull()
      expect(mapped?.type).toBe(template.type)
      if (template.categorySlug !== null) {
        expect(draftCategoryLabelFromSlug(template.categorySlug)).not.toBeNull()
      } else {
        expect(draftCategoryLabelFromSlug(template.categorySlug)).toBeNull()
      }

      // Compatible with Step 2 campaign creation schema
      const parsed = newCampaignSchema.safeParse({
        type: template.type,
        title: template.title,
        goal_amount: formatTemplateGoal(template.goalAmount),
      })
      expect(parsed.success, `${template.id} failed newCampaignSchema`).toBe(true)

      if (template.type === "give") {
        expect(template.story).toContain("Nghị định 93/2021")
      } else {
        expect(template.story).toContain("100% mục tiêu")
      }

      // Strictly zero PII across every string field
      for (const [field, value] of [
        ["label", template.label],
        ["shortDescription", template.shortDescription],
        ["title", template.title],
        ["summary", template.summary],
        ["story", template.story],
      ] as const) {
        expect(detectTextPiiKinds(value), `${template.id}.${field} must have zero PII`).toEqual([])
        expect(value, `${template.id}.${field} must avoid forbidden jargon`).not.toMatch(FORBIDDEN_JARGON_RE)
        expect(value, `${template.id}.${field} must avoid U+2014 em-dash`).not.toContain("\u2014")
      }
    }
  })

  it("validates starter template IDs against an explicit allowlist", () => {
    for (const template of CAMPAIGN_STARTER_TEMPLATES) {
      expect(getCampaignStarterTemplate(template.id)).toBe(template)
    }
    for (const invalid of [null, undefined, "", "blank", "unknown", 123, {}, "__proto__", "constructor", "toString"]) {
      expect(getCampaignStarterTemplate(invalid)).toBeNull()
    }
  })

  it("detects user-typed draft content accurately while allowing smooth switching between untouched starter templates", () => {
    const first = CAMPAIGN_STARTER_TEMPLATES[0]
    const second = CAMPAIGN_STARTER_TEMPLATES[1]

    // Empty or whitespace-only draft -> false
    expect(hasUserTypedDraftContent({})).toBe(false)
    expect(hasUserTypedDraftContent({ title: "   ", summary: "\n", story: null, goalVnd: null })).toBe(false)

    // Any typed content (including goalVnd alone) without an applied template -> true
    expect(hasUserTypedDraftContent({ title: "Quỹ học bổng vùng cao" })).toBe(true)
    expect(hasUserTypedDraftContent({ summary: "Tóm tắt do tôi tự viết" })).toBe(true)
    expect(hasUserTypedDraftContent({ story: "## Câu chuyện của tôi" })).toBe(true)
    expect(hasUserTypedDraftContent({ goalVnd: 75_000_000 })).toBe(true)

    // Untouched starter template fields (including matching goalAmount) -> false (safe to switch templates in 1 click)
    expect(
      hasUserTypedDraftContent(
        { title: first.title, summary: first.summary, story: first.story, goalVnd: first.goalAmount },
        first.id
      )
    ).toBe(false)

    // Editing any single field (including goalVnd) after applying a starter template -> true (requires confirmation)
    expect(
      hasUserTypedDraftContent(
        { title: `${first.title} - năm 2026`, summary: first.summary, story: first.story, goalVnd: first.goalAmount },
        first.id
      )
    ).toBe(true)
    expect(
      hasUserTypedDraftContent(
        { title: first.title, summary: "Tóm tắt đã chỉnh sửa", story: first.story, goalVnd: first.goalAmount },
        first.id
      )
    ).toBe(true)
    expect(
      hasUserTypedDraftContent(
        {
          title: first.title,
          summary: first.summary,
          story: `${first.story}\nThêm mốc mới.`,
          goalVnd: first.goalAmount,
        },
        first.id
      )
    ).toBe(true)
    expect(
      hasUserTypedDraftContent(
        { title: first.title, summary: first.summary, story: first.story, goalVnd: 65_000_000 },
        first.id
      )
    ).toBe(true)

    // Mismatched appliedTemplateId treats existing content as user-typed
    expect(
      hasUserTypedDraftContent({ title: first.title, summary: first.summary, story: first.story }, second.id)
    ).toBe(true)
  })

  it("parses allowlisted ?template= query params and rejects unknown, array-invalid, prototype, and XSS values (Give v104D, DOS/Give#1427)", () => {
    for (const template of CAMPAIGN_STARTER_TEMPLATES) {
      expect(parseStarterTemplateParam(template.id)).toBe(template.id)
      expect(parseStarterTemplateParam(`  ${template.id}  `)).toBe(template.id)
      expect(parseStarterTemplateParam([template.id, "unknown"])).toBe(template.id)
    }

    for (const invalid of [
      undefined,
      "",
      "   ",
      "blank",
      "unknown",
      "hoc-bong-vung-cao",
      "<script>alert(1)</script>",
      "javascript:alert(1)",
      "__proto__",
      "constructor",
      "toString",
      [],
      ["invalid", "highland_meals_scholarship"],
    ]) {
      expect(parseStarterTemplateParam(invalid)).toBeNull()
    }
  })

  it("maps all 6 SAMPLE_CAMPAIGN_CARDS demo slugs cleanly to type-matching starter templates and builds /tao-chien-dich?template= hrefs (Give v104D, DOS/Give#1427)", () => {
    expect(SAMPLE_CAMPAIGN_CARDS).toHaveLength(6)
    const mappedIds = new Set<string>()

    for (const card of SAMPLE_CAMPAIGN_CARDS) {
      const { slug, type } = card.overview
      const templateId = demoSlugToStarterTemplateId(slug)
      const template = getCampaignStarterTemplate(templateId)

      expect(template, `demo slug ${slug} must map to a valid starter template`).not.toBeNull()
      expect(template?.type, `demo slug ${slug} type must match starter template type`).toBe(type)
      expect(parseStarterTemplateParam(templateId)).toBe(templateId)
      expect(buildCreateFromDemoHref(slug)).toBe(`/tao-chien-dich?template=${templateId}`)
      mappedIds.add(templateId)
    }

    // Covers all 4 original curated starter templates across the 6 demo projects
    expect(mappedIds).toEqual(
      new Set([
        "highland_meals_scholarship",
        "medical_hardship_support",
        "disaster_emergency_relief",
        "creative_community_project",
      ])
    )

    // Unknown or prototype slugs fall back safely without throwing
    expect(demoSlugToStarterTemplateId("unknown-demo-slug")).toBe("highland_meals_scholarship")
    expect(demoSlugToStarterTemplateId("__proto__")).toBe("highland_meals_scholarship")
    expect(demoSlugToStarterTemplateId("constructor")).toBe("highland_meals_scholarship")
    expect(buildCreateFromDemoHref("unknown-demo-slug")).toBe("/tao-chien-dich?template=highland_meals_scholarship")
  })

  it("keeps zero zod imports in campaign-starter-templates.ts and CampaignStarterTemplates.tsx", () => {
    const libSource = readFileSync(resolve(process.cwd(), "src/lib/campaign-starter-templates.ts"), "utf8")
    const compSource = readFileSync(
      resolve(process.cwd(), "src/components/campaign/CampaignStarterTemplates.tsx"),
      "utf8"
    )
    expect(libSource).not.toMatch(/from\s+["']zod["']/)
    expect(compSource).not.toMatch(/from\s+["']zod["']/)
  })
})
