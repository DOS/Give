import { Window } from "happy-dom"
import { Writable } from "node:stream"
import { redirect } from "next/navigation"
import type { ReactNode } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { getSession, requireSession } from "@/lib/auth/session"
import type { Organizer } from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const WARNING = "Đổi tên hoặc loại hồ sơ sẽ cần xác minh lại."

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: vi.fn(), getSession: vi.fn() }))
vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => fakeDb((call) => state.handler(call), state.calls)),
}))

const { default: StartPage, buildGuidedLaunchSteps, buildPublicLaunchSteps, metadata } = await import("./page")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe } = renderToPipeableStream(node, {
      onAllReady() {
        pipe(sink)
      },
      onError(error) {
        reject(error)
      },
    })
    sink.on("finish", () => resolve(html))
    sink.on("error", reject)
  })
}

function organizer(verification_status: Organizer["verification_status"]): Organizer {
  return {
    user_id: USER,
    kind: "organization",
    legal_name: "Quỹ học bổng vùng cao",
    display_name: "Quỹ vùng cao",
    phone: "0901234567",
    verification_status,
    verified_at: verification_status === "verified" ? "2026-11-02T00:00:00Z" : null,
    created_at: "2026-11-01T00:00:00Z",
  }
}

function expectOrganizerRead() {
  expect(getSession).toHaveBeenCalledTimes(1)
  expect(requireSession).not.toHaveBeenCalled()
  expect(dbAs).toHaveBeenCalledExactlyOnceWith("token")
  expect(state.calls).toHaveLength(1)
  expect(state.calls[0].target).toBe("organizers")
  expect(op(state.calls[0], "eq")).toEqual(["user_id", USER])
  expect(op(state.calls[0], "maybeSingle")).toEqual([])
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", "")
  state.calls.length = 0
  state.handler = () => undefined
  vi.mocked(getSession).mockResolvedValue({ user: { id: USER, email: null, name: null }, accessToken: "token" })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("StartPage (DOS/Give#208 & #761)", () => {
  it("exports rich Vietnamese share metadata referencing /don-vi-to-chuc/opengraph-image while preserving robots index: false (DOS/Give#778)", () => {
    expect(metadata.title).toBe("Tạo chiến dịch")
    expect(metadata.description).toContain("0% phí nền tảng")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.robots).toStrictEqual({ index: false })
    expect(metadata.openGraph).toStrictEqual({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Tạo chiến dịch · Give",
      description: metadata.description,
      url: "/tao-chien-dich",
      images: [
        {
          url: "/don-vi-to-chuc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng · Give",
        },
      ],
    })
    expect(metadata.twitter).toStrictEqual({
      card: "summary_large_image",
      title: "Tạo chiến dịch · Give",
      description: metadata.description,
      images: ["/don-vi-to-chuc/opengraph-image"],
    })
  })

  it("renders a public Step 1 launch preview for anonymous visitors instead of hard-redirecting to id.dos.me (DOS/Give#761)", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const html = await renderAsync(await StartPage())

    expect(getSession).toHaveBeenCalledTimes(1)
    expect(requireSession).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
    expect(dbAs).not.toHaveBeenCalled()
    expect(state.calls).toHaveLength(0)

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("h1")?.textContent).toBe("Tạo chiến dịch")
    const preview = doc.querySelector("[data-public-launch-preview]")
    expect(preview).not.toBeNull()
    expect(doc.querySelector('input[type="radio"][name="kind"][value="charity"]')?.hasAttribute("checked")).toBe(true)
    expect(doc.querySelector('input[type="radio"][name="kind"][value="creative"]')?.hasAttribute("checked")).toBe(false)
    expect(doc.querySelector("#preview_title")).not.toBeNull()
    expect(doc.querySelector("#preview_goal")).not.toBeNull()
    expect(doc.querySelector("[data-zero-custody-preview]")?.textContent).toContain(
      "0% giữ hộ tiền (Give không giữ tiền):"
    )
    expect(doc.body.textContent).not.toMatch(/zero-custody/i)
    expect(doc.querySelector("[data-zero-custody-preview]")?.textContent).toContain("Nghị định 93/2021")

    const loginCta = doc.querySelector("[data-launch-login-cta]")
    expect(loginCta).not.toBeNull()
    expect(loginCta?.textContent?.trim()).toBe("Tiếp tục đăng nhập DOS.Me để tạo chiến dịch")
    expect(loginCta?.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich")

    const decree93Shortcut = doc.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Shortcut).not.toBeNull()
    expect(decree93Shortcut?.textContent?.trim()).toBe("Checklist Nghị định 93")
    expect(decree93Shortcut?.className).toContain("min-h-11")
    expect(decree93Shortcut?.className).toContain("link")
    expect(decree93Shortcut?.className).not.toContain("btn-primary")

    const stepItems = [...doc.querySelectorAll("[data-launch-step]")]
    expect(stepItems).toHaveLength(3)
    expect(stepItems.map((li) => li.getAttribute("data-step-status"))).toEqual(["current", "upcoming", "upcoming"])

    // Progressive-disclosure InfoTip clarifies private draft + one-time Give <no-reply@give.vn> 3-step email (#969)
    const publicNextSteps = doc.querySelector("#public_launch_next_steps_info")
    expect(publicNextSteps?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(publicNextSteps?.textContent).toContain("bản nháp riêng tư")
    expect(publicNextSteps?.textContent).toContain("Give <no-reply@give.vn>")
    expect(publicNextSteps?.textContent).toContain("DOS.ID")
    expect(doc.body.textContent ?? "").not.toMatch(/gộp/i)

    // Unique DOM IDs and semantic tokens only
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders Safe-Mode-aware bank compatibility preview in Step 1 across Safe Mode, ACB-only, and full 15-bank M2 rollout (DOS/Give#913)", async () => {
    // 1. Safe Mode (default env stubbed empty): 47-bank NAPAS fallback, zero <60s or 15-bank claims
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const safeHtml = await renderAsync(await StartPage())
    const safeDoc = new Window().document
    safeDoc.body.innerHTML = safeHtml

    const safePanel = safeDoc.querySelector("[data-bank-readiness-preview]")
    expect(safePanel).not.toBeNull()
    expect(safePanel?.getAttribute("data-realtime-enabled")).toBe("false")
    expect(safePanel?.textContent).toContain("47 ngân hàng NAPAS")
    expect(safePanel?.textContent).not.toContain("dưới 60 giây")
    expect(safePanel?.textContent).not.toContain("15 ngân hàng")
    expect(safePanel?.querySelector("[data-realtime-direct-banks]")).toBeNull()
    expect(safePanel?.querySelector("[data-realtime-va-banks]")).toBeNull()
    expect(safePanel?.querySelector("[data-statement-fallback-banks]")).not.toBeNull()
    const safeSummary = safePanel?.querySelector("[data-bank-readiness-disclosure] > summary")
    expect(safeSummary?.className).toContain("min-h-11")
    expect(safePanel?.querySelector("#preview_bank_readiness_info")?.getAttribute("data-slot")).toBe("infotip-popover")

    // 2. ACB-only (1 direct bank, 0 VA banks)
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "")
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const acbHtml = await renderAsync(await StartPage())
    const acbDoc = new Window().document
    acbDoc.body.innerHTML = acbHtml

    const acbPanel = acbDoc.querySelector("[data-bank-readiness-preview]")
    expect(acbPanel?.getAttribute("data-realtime-enabled")).toBe("true")
    expect(acbPanel?.textContent).toContain("ACB")
    expect(acbPanel?.textContent).toContain("dưới 60 giây")
    expect(acbPanel?.textContent).not.toContain("15 ngân hàng")
    expect(acbPanel?.querySelector("[data-realtime-direct-banks]")?.textContent).toContain("ACB")
    expect(acbPanel?.querySelector("[data-realtime-va-banks]")).toBeNull()
    expect(acbPanel?.textContent).not.toMatch(/tài khoản định danh|\bVA\b|ShinhanBank/)

    // 3. Full 15-bank M2 rollout (4 direct + 11 VA + 47-bank NAPAS fallback)
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const fullHtml = await renderAsync(await StartPage())
    const fullDoc = new Window().document
    fullDoc.body.innerHTML = fullHtml

    const fullPanel = fullDoc.querySelector("[data-bank-readiness-preview]")
    expect(fullPanel?.getAttribute("data-realtime-enabled")).toBe("true")
    expect(fullPanel?.textContent).toContain("15 ngân hàng")
    expect(fullPanel?.textContent).toContain("47 ngân hàng NAPAS")
    const directSection = fullPanel?.querySelector("[data-realtime-direct-banks]")
    const vaSection = fullPanel?.querySelector("[data-realtime-va-banks]")
    expect(directSection?.querySelectorAll("li")).toHaveLength(4)
    expect(vaSection?.querySelectorAll("li")).toHaveLength(11)
    for (const bank of ["ACB", "TPBank", "PGBank", "Co-opBank"]) {
      expect(directSection?.textContent).toContain(bank)
    }
    for (const bank of [
      "MBBank",
      "BIDV",
      "Vietcombank (cá nhân)",
      "OCB",
      "VPBank (cá nhân)",
      "Sacombank",
      "Agribank",
      "VIB",
      "MSB",
      "HDBank",
      "ShinhanBank",
    ]) {
      expect(vaSection?.textContent).toContain(bank)
    }
    const checkerLink = fullPanel?.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(checkerLink).not.toBeNull()
    expect(checkerLink?.className).toContain("min-h-11")
    expect(fullPanel?.querySelectorAll(".card")).toHaveLength(0)

    // Unique DOM IDs & semantic tokens only
    const fullIds = Array.from(fullDoc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(fullIds).size).toBe(fullIds.length)
    expect(fullHtml).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })

  it("sanitizes Step 1 query params on anonymous preview and strips title and non-whitelisted params from login return_path (DOS/Give#761 & #819)", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const html = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({
          kind: "creative",
          title: "Kỳ Sử Đại Việt mùa 2",
          goal: "80000000",
          token: "secret-should-never-carry",
        }),
      })
    )

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector('input[type="radio"][name="kind"][value="creative"]')?.hasAttribute("checked")).toBe(true)
    expect(doc.querySelector("#preview_title")?.getAttribute("value")).toBe("Kỳ Sử Đại Việt mùa 2")
    expect(doc.querySelector("#preview_goal")?.getAttribute("value")).toBe("80.000.000")

    const href = doc.querySelector("[data-launch-login-cta]")?.getAttribute("href") ?? ""
    expect(href.startsWith("/auth/login?return_path=")).toBe(true)
    expect(href).not.toContain("title")
    const returnPath = decodeURIComponent(href.replace("/auth/login?return_path=", ""))
    expect(returnPath).toBe("/tao-chien-dich?kind=creative&goal=80000000")
    expect(returnPath).not.toContain("title")
    expect(returnPath).not.toContain("Kỳ Sử")
    expect(returnPath).not.toContain("token")
    expect(returnPath).not.toContain("secret-should-never-carry")
  })

  it("renders organizer onboarding without draft creation for a user with no profile, with field hints and phone maxLength", async () => {
    const html = await renderAsync(await StartPage())
    expectOrganizerRead()
    expect(html).toContain("Hồ sơ người tổ chức")
    expect(html).toContain(">Tạo hồ sơ</button>")
    expect(html).not.toContain("Chiến dịch mới")
    expect(html).not.toContain(">Tạo bản nháp</button>")
    expect(html).not.toContain("<details")
    expect(html).not.toContain(WARNING)

    const doc = new Window().document
    doc.body.innerHTML = html
    expect(doc.querySelector("[data-preserved-draft-notice]")).toBeNull()
    const stepper = doc.querySelector("[data-launch-stepper]")
    expect(stepper).not.toBeNull()
    const stepItems = [...stepper!.querySelectorAll("[data-launch-step]")]
    expect(stepItems).toHaveLength(3)
    expect(stepItems.map((li) => li.getAttribute("data-step-status"))).toEqual(["current", "upcoming", "upcoming"])
    expect(stepItems[0].getAttribute("aria-current")).toBe("step")
    expect(stepItems[1].getAttribute("aria-current")).toBeNull()
    expect(stepItems[2].getAttribute("aria-current")).toBeNull()
    expect(doc.querySelector("#launch_step_1_info")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#launch_step_1_info")?.textContent).toContain("trùng khớp với tên chủ tài khoản")
    expect(doc.querySelector("#launch_step_2_info")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#launch_step_3_info")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#launch_step_3_info")?.textContent).toContain("Nghị định 93/2021/NĐ-CP")

    expect(doc.querySelector("fieldset")?.getAttribute("aria-describedby")).toBeNull()
    expect(doc.querySelector("#legal_name")?.getAttribute("aria-describedby")).toBe("legal_name_hint")
    expect(doc.querySelector("#legal_name_hint")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#legal_name_hint")?.textContent).toBe(
      "Không công khai. Phải khớp tên chủ tài khoản nhận tiền."
    )
    expect(doc.querySelector("#display_name")?.getAttribute("aria-describedby")).toBe("display_name_hint")
    expect(doc.querySelector("#display_name_hint")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#display_name_hint")?.textContent).toBe("Hiện trên trang chiến dịch.")
    const phone = doc.querySelector("#phone")
    expect(phone?.getAttribute("maxlength")).toBe("20")
    expect(phone?.getAttribute("aria-describedby")).toBe("phone_hint")
    expect(doc.querySelector("#phone_hint")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(doc.querySelector("#phone_hint")?.textContent).toBe(
      "Không công khai. Kiểm duyệt viên dùng để liên hệ khi cần."
    )
    expect(doc.querySelector("#organizer_reverify_hint")).toBeNull()
    expect(doc.querySelector("[data-mst-lookup-panel]")).toBeNull()
    const budgetLink = doc.querySelector('a[href="/du-toan"]')
    expect(budgetLink).not.toBeNull()
    expect(budgetLink?.textContent).toContain("Lập dự toán")
    expect(budgetLink?.className).toContain("min-h-11")
    expect(budgetLink?.className).toContain("link")
    expect(budgetLink?.className).not.toContain("btn-primary")
    const decree93Link = doc.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Link).not.toBeNull()
    expect(decree93Link?.textContent?.trim()).toBe("Checklist Nghị định 93")
    expect(decree93Link?.className).toContain("min-h-11")
    expect(decree93Link?.className).toContain("link")
    expect(decree93Link?.className).not.toContain("btn-primary")
    const assistantLink = doc.querySelector('a[href="/tro-ly"]')
    expect(assistantLink).not.toBeNull()
    expect(assistantLink?.textContent).toContain("Trợ lý AI DOS Claw")
    expect(assistantLink?.className).toContain("min-h-11")
    expect(assistantLink?.className).toContain("link")
    expect(assistantLink?.className).not.toContain("btn-primary")
    const posterLink = doc.querySelector('a[href="/tao-poster-qr"]')
    expect(posterLink).not.toBeNull()
    expect(posterLink?.textContent).toContain("Poster VietQR")
    expect(posterLink?.className).toContain("min-h-11")
    expect(posterLink?.className).toContain("link")
    expect(posterLink?.className).not.toContain("btn-primary")
  })

  it("shows preserved Step 1 draft banner on organizer onboarding and pre-fills StartCampaignForm once organizer exists (DOS/Give#761)", async () => {
    const onboardingHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({
          kind: "creative",
          title: "Kỳ Sử Đại Việt mùa 2",
          goal: "80000000",
        }),
      })
    )
    const onboardingDoc = new Window().document
    onboardingDoc.body.innerHTML = onboardingHtml
    const notice = onboardingDoc.querySelector("[data-preserved-draft-notice]")
    expect(notice).not.toBeNull()
    expect(notice?.textContent?.replace(/\u00a0/g, " ")).toContain("Dự án sáng tạo")
    expect(notice?.textContent).toContain("Kỳ Sử Đại Việt mùa 2")
    expect(notice?.textContent?.replace(/\u00a0/g, " ")).toContain("80.000.000 ₫")

    state.handler = () => ({ data: organizer("verified") })
    const formHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({
          kind: "creative",
          title: "Kỳ Sử Đại Việt mùa 2",
          goal: "80000000",
        }),
      })
    )
    const formDoc = new Window().document
    formDoc.body.innerHTML = formHtml
    expect(formDoc.querySelector('input[type="radio"][name="type"][value="back"]')?.hasAttribute("checked")).toBe(true)
    expect(formDoc.querySelector('input[type="radio"][name="type"][value="give"]')?.hasAttribute("checked")).toBe(false)
    expect(formDoc.querySelector("#title")?.getAttribute("value")).toBe("Kỳ Sử Đại Việt mùa 2")
    expect(formDoc.querySelector("#goal_amount")?.getAttribute("value")).toBe("80.000.000")
    expect(formDoc.querySelectorAll('input[name="goal_amount"]')).toHaveLength(1)
    expect(
      formDoc.querySelectorAll('[role="group"][aria-label="Chọn nhanh mức mục tiêu"] button[type="button"]')
    ).toHaveLength(5)
  })

  it.each([
    ["verified", "Đã xác minh", true],
    ["pending", "Đang xác minh", true],
    ["unverified", "Chưa xác minh", false],
    ["rejected", "Bị từ chối xác minh", false],
  ] as const)(
    "renders a %s organizer's draft form, collapsed profile and verification badge",
    async (status, label, warns) => {
      state.handler = () => ({ data: organizer(status) })
      const html = await renderAsync(await StartPage())
      expectOrganizerRead()
      expect(html).toContain("Chiến dịch mới")
      expect(html).toContain(">Tạo bản nháp</button>")
      expect(html).toContain(">Lưu hồ sơ</button>")
      expect(html).not.toContain(">Tạo hồ sơ</button>")

      const details = /<details\b([^>]*)>([\s\S]*?)<\/details>/.exec(html)
      expect(details).not.toBeNull()
      expect(details?.[1]).not.toMatch(/\bopen\b/)
      const summary = /<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(details?.[2] ?? "")?.[1]
      expect(summary).toContain("Hồ sơ người tổ chức:")
      expect(summary).toContain("Quỹ vùng cao")
      expect(summary).toContain(label)
      expect(details?.[2]).toContain('name="legal_name"')
      expect(details?.[2]).toContain('value="Quỹ học bổng vùng cao"')
      expect(details?.[2]).toContain('value="Quỹ vùng cao"')
      expect(details?.[2]).toContain('value="0901234567"')
      expect(html.includes(WARNING)).toBe(warns)
      if (warns) expect(details?.[2]).toContain(WARNING)

      const doc = new Window().document
      doc.body.innerHTML = html
      const fieldsets = doc.querySelectorAll("fieldset")
      expect(fieldsets[0]?.getAttribute("aria-describedby")).toBe("campaign_type_hint")
      expect(doc.querySelector("#campaign_type_hint")?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(doc.querySelector("#campaign_type_hint")?.textContent).toBe("Không đổi được loại sau khi gửi duyệt.")
      expect(fieldsets[1]?.getAttribute("aria-describedby")).toBe(warns ? "organizer_reverify_hint" : null)
      expect(doc.querySelector("#legal_name")?.getAttribute("aria-describedby")).toBe(
        warns ? "legal_name_hint organizer_reverify_hint" : "legal_name_hint"
      )
      expect(doc.querySelector("#display_name")?.getAttribute("aria-describedby")).toBe(
        warns ? "display_name_hint organizer_reverify_hint" : "display_name_hint"
      )
      expect(doc.querySelector("#phone")?.getAttribute("maxlength")).toBe("20")
      expect(doc.querySelector("#phone")?.getAttribute("aria-describedby")).toBe("phone_hint")
      expect(Boolean(doc.querySelector("#organizer_reverify_hint"))).toBe(warns)
      const mstPanel = doc.querySelector("[data-mst-lookup-panel]")
      expect(mstPanel).not.toBeNull()
      expect(mstPanel?.className).toContain("noscript:hidden")
      expect(mstPanel?.querySelectorAll(".card")).toHaveLength(0)
      expect(doc.querySelector("#org_tax_code_info")?.getAttribute("data-slot")).toBe("infotip-popover")

      const templateGroup = doc.querySelector('[role="radiogroup"]')
      expect(templateGroup).not.toBeNull()
      expect(doc.querySelectorAll('button[role="radio"]')).toHaveLength(5)
      expect(doc.querySelector('input[type="hidden"][name="template_id"]')?.getAttribute("value")).toBe("blank")

      const startNextSteps = doc.querySelector("#start_campaign_next_steps_info")
      expect(startNextSteps?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(startNextSteps?.textContent).toContain("bản nháp riêng tư")
      expect(startNextSteps?.textContent).toContain("Give <no-reply@give.vn>")
      expect(startNextSteps?.textContent).toContain("DOS.ID")
      expect(doc.body.textContent ?? "").not.toMatch(/gộp/i)
      const authIds = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(new Set(authIds).size).toBe(authIds.length)

      const stepItems = [...doc.querySelectorAll("[data-launch-step]")]
      expect(stepItems).toHaveLength(3)
      expect(stepItems.map((li) => li.getAttribute("data-step-status"))).toEqual(["complete", "current", "upcoming"])
      expect(stepItems[0].getAttribute("aria-current")).toBeNull()
      expect(stepItems[1].getAttribute("aria-current")).toBe("step")
      expect(stepItems[2].getAttribute("aria-current")).toBeNull()
    }
  )

  it("derives the 3 guided launch steps via buildGuidedLaunchSteps and buildPublicLaunchSteps (DOS/Give#732 & #761)", () => {
    expect(buildPublicLaunchSteps().map((s) => [s.stepNumber, s.title, s.status])).toEqual([
      [1, "Phác thảo chiến dịch", "current"],
      [2, "Đăng nhập & Hồ sơ tổ chức", "upcoming"],
      [3, "Gắn tài khoản VietQR & Gửi duyệt", "upcoming"],
    ])
    expect(buildGuidedLaunchSteps(false).map((s) => [s.stepNumber, s.title, s.status])).toEqual([
      [1, "Hồ sơ người tổ chức", "current"],
      [2, "Tạo bản nháp chiến dịch", "upcoming"],
      [3, "Gắn tài khoản VietQR & Gửi duyệt", "upcoming"],
    ])
    expect(buildGuidedLaunchSteps(true).map((s) => [s.stepNumber, s.title, s.status])).toEqual([
      [1, "Hồ sơ người tổ chức", "complete"],
      [2, "Tạo bản nháp chiến dịch", "current"],
      [3, "Gắn tài khoản VietQR & Gửi duyệt", "upcoming"],
    ])
  })
})
