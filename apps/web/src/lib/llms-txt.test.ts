import { describe, expect, it } from "vitest"

import { KIEM_TRA_FAQ_ITEMS } from "@/lib/ai-screening/checker-presets"
import { BUDGET_PLANNER_FAQS } from "@/lib/budget-planner"
import { CROWDFUNDING_CALCULATOR_FAQS } from "@/lib/crowdfunding-calculator"
import { CSR_PROPOSAL_FAQS } from "@/lib/csr-proposal"
import { DECREE_93_FAQS } from "@/lib/decree-93-checklist"
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  LLMS_CITATION_GUARDRAILS,
  LLMS_CORE_PLATFORM_LINKS,
  LLMS_FREE_TOOL_ENTRIES,
  LLMS_PARTNER_AND_LEGAL_LINKS,
  LLMS_SYNDICATION_AND_EMBED_LINKS,
  LLMS_TXT_CACHE_CONTROL,
  LLMS_TXT_CONTENT_TYPE,
  LLMS_TXT_RESPONSE_HEADERS,
} from "@/lib/llms-txt"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, PUBLIC_GUIDES_FAQS, publicGuideHref } from "@/lib/public-guides"

const BANNED_VENDOR_AND_JARGON_RE =
  /\b(?:Tingee|DOS\s*Claw|DOSafe|NAPAS|Supabase|Vercel|BIN|AER)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/iu

const FORBIDDEN_TAX_CLAIM_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ|miễn thuế|tiết kiệm thuế/iu

describe("llms-txt builders (Give v111C, DOS/Give#1504)", () => {
  it("exports canonical Markdown content-type, CDN cache headers, and nosniff defaults", () => {
    expect(LLMS_TXT_CONTENT_TYPE).toBe("text/markdown; charset=utf-8")
    expect(LLMS_TXT_CACHE_CONTROL).toBe("public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400")
    expect(LLMS_TXT_RESPONSE_HEADERS).toEqual({
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    })
  })

  it("produces valid llmstxt.org Markdown structure in buildLlmsTxt with canonical links and explicit factual citation guardrails", () => {
    const markdown = buildLlmsTxt()

    // llmstxt.org spec: starts with H1 title, concise blockquote summary, and structured H2 sections.
    const lines = markdown.split("\n")
    expect(lines[0]).toBe("# Give.vn")
    expect(lines[2]?.startsWith("> ")).toBe(true)
    expect(markdown.endsWith("\n")).toBe(true)
    expect(markdown).toContain("**Nguyên tắc trích dẫn sự thật (Citation Guardrails):**")
    expect(markdown).toContain("## Nền tảng cốt lõi & Sổ cái minh bạch")
    expect(markdown).toContain("## 8 Công cụ cộng đồng miễn phí")
    expect(markdown).toContain(`## ${PUBLIC_GUIDES.length} Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`)
    expect(markdown).toContain("## Đối tác, Giới thiệu & Pháp lý")

    // Strict llmstxt.org convention: every H2 section lists `- [title](https://...)` links.
    const h2Sections = markdown.split(/\n## /).slice(1)
    expect(h2Sections.length).toBeGreaterThanOrEqual(5)
    for (const section of h2Sections) {
      const sectionBullets = section.split("\n").filter((line) => line.startsWith("- "))
      expect(sectionBullets.length, section.split("\n")[0]).toBeGreaterThan(0)
      for (const bullet of sectionBullets) {
        expect(bullet, section.split("\n")[0]).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)]+\): /)
      }
    }

    // Cross-links to /llms-full.txt
    expect(markdown).toContain("(https://give.vn/llms-full.txt)")

    // Core platform & open ledger links (including v120C organizer directory JSON/CSV exports)
    const expectedCorePaths = [
      "/",
      "/minh-bach",
      "/minh-bach/ledger.json",
      "/minh-bach/export",
      "/chien-dich",
      "/danh-muc",
      "/to-chuc",
      "/to-chuc/organizers.json",
      "/to-chuc/export",
      "/trai-nghiem",
    ]
    expect(LLMS_CORE_PLATFORM_LINKS.map((item) => item.path)).toEqual(expectedCorePaths)
    for (const path of expectedCorePaths) {
      expect(markdown, `core link ${path}`).toContain(`(https://give.vn${path})`)
    }

    // All 8 free tools (including /du-toan-goi-von)
    const expectedToolPaths = [
      "/kiem-tra",
      "/kiem-tra-sao-ke",
      "/nghi-dinh-93",
      "/du-toan",
      "/du-toan-goi-von",
      "/tao-poster-qr",
      "/de-xuat-csr",
      "/tro-ly",
    ]
    expect(LLMS_FREE_TOOL_ENTRIES.map((item) => item.path)).toEqual(expectedToolPaths)
    for (const path of expectedToolPaths) {
      expect(markdown, `tool link ${path}`).toContain(`(https://give.vn${path})`)
    }

    // Guides hub + 100% dynamic coverage of all PUBLIC_GUIDES (no stale hardcoded "8 hướng dẫn" or "9 hướng dẫn")
    expect(PUBLIC_GUIDES).toHaveLength(10)
    expect(markdown).toContain("(https://give.vn/huong-dan)")
    expect(markdown).toContain("(https://give.vn/huong-dan/goi-von-cong-dong)")
    expect(markdown).toContain("(https://give.vn/huong-dan/nguoi-ung-ho-goi-von)")
    expect(markdown).not.toMatch(/\b[89]\s+hướng\s+dẫn\b/iu)
    for (const guide of PUBLIC_GUIDES) {
      const href = publicGuideHref(guide.id)
      expect(markdown, `guide link ${href}`).toContain(`(https://give.vn${href})`)
      expect(markdown, `guide title ${guide.id}`).toContain(guide.title)
    }

    // Syndication feeds, public embed widgets, web manifest & v119C discovery endpoints (DOS/Give#1558, #1604)
    const expectedSyndicationPaths = [
      "/chien-dich/feed.xml",
      "/huong-dan/feed.xml",
      "/chien-dich/feed.json",
      "/huong-dan/feed.json",
      "/embed/minh-bach",
      "/danh-muc",
      "/embed/to-chuc",
      "/embed/kiem-tra",
      "/manifest.webmanifest",
      "/opensearch.xml",
      "/.well-known/security.txt",
    ]
    expect(LLMS_SYNDICATION_AND_EMBED_LINKS.map((item) => item.path)).toEqual(expectedSyndicationPaths)
    expect(markdown).toContain("## Nguồn cấp dữ liệu, Thẻ nhúng & Ứng dụng web")
    for (const path of expectedSyndicationPaths) {
      expect(markdown, `syndication/embed link ${path}`).toContain(`(https://give.vn${path})`)
    }
    expect(markdown).toContain("/embed/danh-muc/[slug]")

    // Partner & legal pages (including /nha-sang-tao Founding Creators program)
    const expectedPartnerLegalPaths = [
      "/doanh-nghiep",
      "/don-vi-to-chuc",
      "/nha-sang-tao",
      "/gioi-thieu",
      "/bao-mat",
      "/dieu-khoan",
      "/lien-he",
    ]
    expect(LLMS_PARTNER_AND_LEGAL_LINKS.map((item) => item.path)).toEqual(expectedPartnerLegalPaths)
    for (const path of expectedPartnerLegalPaths) {
      expect(markdown, `partner/legal link ${path}`).toContain(`(https://give.vn${path})`)
    }

    // All 5 explicit factual citation guardrails
    expect(LLMS_CITATION_GUARDRAILS.map((g) => g.id)).toEqual([
      "zero-custody",
      "zero-platform-fee",
      "decree-93-reference",
      "decree-13-privacy",
      "csr-neutral-posture",
    ])
    for (const guardrail of LLMS_CITATION_GUARDRAILS) {
      expect(markdown, `guardrail ${guardrail.id}`).toContain(guardrail.title)
    }
    expect(markdown).toContain("0% phí nền tảng")
    expect(markdown).toContain("Nghị định 93/2021/NĐ-CP")
    expect(markdown).toContain("Nghị định 13/2023/NĐ-CP")
  })

  it("expands all 8 tools, all PUBLIC_GUIDES step outlines/checklists/FAQs, and all canonical FAQ registries in buildLlmsFullTxt", () => {
    const full = buildLlmsFullTxt()

    expect(full.startsWith("# Give.vn")).toBe(true)
    expect(full.endsWith("\n")).toBe(true)
    expect(full).toContain("(https://give.vn/llms.txt)")
    expect(full).toContain(
      `## Toàn văn lộ trình ${PUBLIC_GUIDES.length} Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`
    )
    expect(full).toContain("https://give.vn/huong-dan/goi-von-cong-dong")
    expect(full).toContain("https://give.vn/huong-dan/nguoi-ung-ho-goi-von")
    expect(full).not.toMatch(/\b[89]\s+hướng\s+dẫn\b/iu)

    // All 8 free tools expanded with canonical URL, audience, privacy model, and highlights
    for (const tool of LLMS_FREE_TOOL_ENTRIES) {
      expect(full, `tool URL ${tool.path}`).toContain(`https://give.vn${tool.path}`)
      expect(full, `tool title ${tool.path}`).toContain(tool.title)
      expect(full, `tool privacy ${tool.path}`).toContain(tool.privacyModel)
      for (const highlight of tool.highlights) {
        expect(full, `tool highlight ${tool.path}`).toContain(highlight)
      }
    }

    // All PUBLIC_GUIDES expanded with every step, checklist item, and guide FAQ
    for (const guide of PUBLIC_GUIDES) {
      expect(full, `guide URL ${guide.id}`).toContain(`https://give.vn${publicGuideHref(guide.id)}`)
      expect(full, `guide title ${guide.id}`).toContain(guide.title)
      for (const step of guide.steps) {
        expect(full, `guide step title ${guide.id}/${step.id}`).toContain(step.title)
        expect(full, `guide step summary ${guide.id}/${step.id}`).toContain(step.summary)
      }
      for (const item of guide.checklistItems) {
        expect(full, `guide checklist ${guide.id}`).toContain(item)
      }
      for (const faq of guide.faqs) {
        expect(full, `guide faq Q ${guide.id}/${faq.id}`).toContain(faq.question)
        expect(full, `guide faq A ${guide.id}/${faq.id}`).toContain(faq.answer)
      }
    }

    // Syndication feeds, public embed widgets & web manifest parity in llms-full.txt
    expect(full).toContain("## Nguồn cấp dữ liệu, Thẻ nhúng & Ứng dụng web")
    for (const entry of LLMS_SYNDICATION_AND_EMBED_LINKS) {
      expect(full, `full syndication/embed URL ${entry.path}`).toContain(`https://give.vn${entry.path}`)
      expect(full, `full syndication/embed title ${entry.path}`).toContain(entry.title)
    }
    expect(full).toContain("/embed/danh-muc/[slug]")

    // Every canonical FAQ registry imported verbatim
    for (const [label, list] of [
      ["PUBLIC_GUIDES_FAQS", PUBLIC_GUIDES_FAQS],
      ["KIEM_TRA_FAQ_ITEMS", KIEM_TRA_FAQ_ITEMS],
      ["DECREE_93_FAQS", DECREE_93_FAQS],
      ["BUDGET_PLANNER_FAQS", BUDGET_PLANNER_FAQS],
      ["CROWDFUNDING_CALCULATOR_FAQS", CROWDFUNDING_CALCULATOR_FAQS],
      ["CSR_PROPOSAL_FAQS", CSR_PROPOSAL_FAQS],
    ] as const) {
      expect(list.length, `${label} non-empty`).toBeGreaterThan(0)
      for (const item of list) {
        expect(full, `${label} Q: ${item.id}`).toContain(item.question)
        expect(full, `${label} A: ${item.id}`).toContain(item.answer)
      }
    }
  })

  it("sanitizes origin strictly via sanitizeGiveShareOrigin (allows safe *.give.vn, canonicalizes www, rejects unsafe/preview/third-party hosts)", () => {
    const betaIndex = buildLlmsTxt("https://beta.give.vn")
    const betaFull = buildLlmsFullTxt("https://beta.give.vn")
    expect(betaIndex).toContain("https://beta.give.vn/kiem-tra")
    expect(betaIndex).toContain("https://beta.give.vn/llms-full.txt")
    expect(betaIndex).toContain("https://beta.give.vn/chien-dich/feed.json")
    expect(betaIndex).toContain("https://beta.give.vn/huong-dan/feed.json")
    expect(betaIndex).toContain("https://beta.give.vn/manifest.webmanifest")
    expect(betaIndex).toContain("https://beta.give.vn/opensearch.xml")
    expect(betaIndex).toContain("https://beta.give.vn/.well-known/security.txt")
    expect(betaIndex).toContain("https://beta.give.vn/to-chuc/organizers.json")
    expect(betaIndex).toContain("https://beta.give.vn/to-chuc/export")
    expect(betaIndex).toContain("https://beta.give.vn/du-toan-goi-von")
    expect(betaIndex).toContain("https://beta.give.vn/nha-sang-tao")
    expect(betaIndex).toContain("https://beta.give.vn/huong-dan/goi-von-cong-dong")
    expect(betaIndex).toContain("https://beta.give.vn/huong-dan/nguoi-ung-ho-goi-von")
    expect(betaFull).toContain("https://beta.give.vn/llms.txt")
    expect(betaFull).toContain("https://beta.give.vn/du-toan-goi-von")
    expect(betaFull).toContain("https://beta.give.vn/nha-sang-tao")
    expect(betaFull).toContain("https://beta.give.vn/huong-dan/goi-von-cong-dong")
    expect(betaFull).toContain("https://beta.give.vn/huong-dan/nguoi-ung-ho-goi-von")
    expect(betaFull).toContain("https://beta.give.vn/huong-dan/kiem-tra-tu-thien")
    expect(betaFull).toContain("https://beta.give.vn/embed/minh-bach")
    expect(betaFull).toContain("https://beta.give.vn/opensearch.xml")
    expect(betaFull).toContain("https://beta.give.vn/.well-known/security.txt")
    expect(betaFull).toContain("https://beta.give.vn/to-chuc/organizers.json")
    expect(betaFull).toContain("https://beta.give.vn/to-chuc/export")

    for (const fallbackInput of [
      undefined,
      null,
      "",
      "   ",
      "https://www.give.vn",
      "http://give.vn",
      "http://localhost:3000",
      "https://give-git-feat-metados.vercel.app",
      "https://evil.example",
      "https://give.vn:8443",
      "https://user:pass@beta.give.vn",
      "https://0901234567.give.vn",
      "https://xn--give.give.vn",
      "not-a-url",
    ]) {
      const idx = buildLlmsTxt(fallbackInput)
      const full = buildLlmsFullTxt(fallbackInput)
      expect(idx, `llms.txt origin fallback for ${String(fallbackInput)}`).toContain("https://give.vn/kiem-tra")
      expect(idx, `llms.txt must not leak ${String(fallbackInput)}`).not.toContain("evil.example")
      expect(idx).not.toContain("vercel.app")
      expect(idx).not.toContain("localhost")
      expect(idx).not.toContain("www.give.vn")
      expect(full, `llms-full.txt origin fallback for ${String(fallbackInput)}`).toContain("https://give.vn/kiem-tra")
      expect(full).not.toContain("evil.example")
      expect(full).not.toContain("vercel.app")
      expect(full).not.toContain("localhost")
      expect(full).not.toContain("www.give.vn")
    }
  })

  it("contains zero PII (Decree 13), zero vendor/fintech jargon, and zero #1208 tax claims across both outputs", () => {
    for (const [label, output] of [
      ["buildLlmsTxt(default)", buildLlmsTxt()],
      ["buildLlmsFullTxt(default)", buildLlmsFullTxt()],
      ["buildLlmsTxt(beta)", buildLlmsTxt("https://beta.give.vn")],
      ["buildLlmsFullTxt(beta)", buildLlmsFullTxt("https://beta.give.vn")],
    ] as const) {
      expect(detectTextPiiKinds(output), `${label} PII check`).toEqual([])
      expect(output, `${label} vendor/fintech jargon`).not.toMatch(BANNED_VENDOR_AND_JARGON_RE)
      expect(output, `${label} #1208 tax neutrality`).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
      expect(output, `${label} /embed/to-chuc parity`).toContain("/embed/to-chuc")
    }
    expect(buildLlmsTxt(), "buildLlmsTxt no U+2014 em-dash").not.toContain("\u2014")
    for (const entry of LLMS_SYNDICATION_AND_EMBED_LINKS) {
      expect(`${entry.title} ${entry.description}`, `${entry.path} no U+2014 em-dash`).not.toContain("\u2014")
    }
  })
})
