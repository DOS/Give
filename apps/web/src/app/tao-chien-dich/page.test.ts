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
  it("exports rich Vietnamese share metadata referencing /tao-chien-dich/opengraph-image with explicit canonical URL while preserving robots index: false (DOS/Give#778, #1144, #1347)", () => {
    expect(metadata.title).toBe("Tạo chiến dịch")
    expect(metadata.description).toContain("0% phí nền tảng")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates).toStrictEqual({ canonical: "/tao-chien-dich" })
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
          url: "/tao-chien-dich/opengraph-image",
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
      images: ["/tao-chien-dich/opengraph-image"],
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
    expect(doc.body.textContent).toContain("0% phí nền tảng · Tiền về thẳng tài khoản của bạn")
    expect(doc.body.textContent).not.toContain("0% giữ hộ tiền")
    expect(doc.body.textContent).not.toContain("Dự án có quà tặng")
    const preview = doc.querySelector("[data-public-launch-preview]")
    expect(preview).not.toBeNull()
    // Give v139A (#1808): Step 1 defaults to crowdfunding (`back` / `creative`) when no ?type= or charity ?template= is specified.
    expect(doc.querySelector('input[type="radio"][name="kind"][value="creative"]')?.hasAttribute("checked")).toBe(true)
    expect(doc.querySelector('input[type="radio"][name="kind"][value="charity"]')?.hasAttribute("checked")).toBe(false)
    expect(doc.querySelector('button[role="tab"][data-starter-group-tab="back"]')?.getAttribute("aria-selected")).toBe(
      "true"
    )
    expect(doc.querySelector('button[role="tab"][data-starter-group-tab="give"]')?.getAttribute("aria-selected")).toBe(
      "false"
    )
    expect(doc.querySelector("#preview_title")).not.toBeNull()
    expect(doc.querySelector("#preview_goal")).not.toBeNull()
    expect(doc.querySelector("[data-launch-trust-note]")?.textContent).toContain("0% phí nền tảng")
    expect(doc.querySelector("[data-launch-trust-note]")?.textContent).toContain("Give không giữ tiền")
    expect(doc.querySelector("[data-zero-custody-preview]")).toBeNull()
    expect(doc.querySelector("[data-bank-readiness-preview]")).toBeNull()
    expect(doc.body.textContent).not.toMatch(/zero-custody|DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)
    expect(doc.body.textContent).not.toContain("Tài khoản định danh VA")
    expect(doc.body.textContent).not.toContain("47 ngân hàng NAPAS")

    const loginCta = doc.querySelector("[data-launch-login-cta]")
    expect(loginCta).not.toBeNull()
    expect(loginCta?.textContent?.trim()).toBe("Tiếp tục đăng nhập để tạo chiến dịch")
    expect(loginCta?.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcreative")

    // Live campaign card preview on Step 1 (DOS/Give#1191): collapsed mobile <details> + desktop sticky <aside>
    const cardPreview = doc.querySelector("[data-draft-campaign-preview]")
    expect(cardPreview).not.toBeNull()
    const mobilePreview = cardPreview?.querySelector("[data-draft-preview-mobile]")
    expect(mobilePreview?.tagName).toBe("DETAILS")
    expect(mobilePreview?.hasAttribute("open")).toBe(false)
    expect(mobilePreview?.textContent).toContain("Xem trước thẻ chiến dịch")
    const desktopPreview = cardPreview?.querySelector("[data-draft-preview-desktop]")
    expect(desktopPreview?.textContent).toContain("0% phí · VietQR trực tiếp")
    expect(desktopPreview?.textContent?.replace(/\u00a0/g, " ")).toContain("0 ₫ / Mục tiêu chưa đặt")

    // Support tools live in a quiet bottom section ("Cần hỗ trợ thêm?") after the Step 1 preview
    const supportTools = doc.querySelector("[data-support-tools]")
    expect(supportTools).not.toBeNull()
    expect(supportTools?.textContent).toContain("Cần hỗ trợ thêm?")
    expect(html.indexOf("data-public-launch-preview")).toBeLessThan(html.indexOf("data-support-tools"))
    const decree93Shortcut = supportTools?.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Shortcut).not.toBeNull()
    expect(decree93Shortcut?.textContent?.trim()).toBe("Checklist Nghị định 93")
    expect(decree93Shortcut?.className).toContain("min-h-11")
    expect(decree93Shortcut?.className).toContain("link")
    expect(decree93Shortcut?.className).not.toContain("btn-primary")
    expect(supportTools?.className).toContain("print:hidden")
    const guideShortcut = supportTools?.querySelector('a[href="/huong-dan/tao-chien-dich-minh-bach"]')
    expect(guideShortcut).not.toBeNull()
    expect(guideShortcut?.getAttribute("data-guide-deep-link")).toBe("tao-chien-dich-minh-bach")
    expect(guideShortcut?.textContent?.trim()).toBe("Hướng dẫn tạo chiến dịch trong 5 phút →")
    expect(guideShortcut?.className).toContain("min-h-11")
    expect(guideShortcut?.className).toContain("link")
    expect(guideShortcut?.className).toContain("print:hidden")
    expect(guideShortcut?.className).not.toContain("btn-primary")

    const stepItems = [...doc.querySelectorAll("[data-launch-step]")]
    expect(stepItems).toHaveLength(3)
    expect(stepItems.map((li) => li.getAttribute("data-step-status"))).toEqual(["current", "upcoming", "upcoming"])
    expect(doc.querySelector("#launch_public_step_3_info")?.textContent).not.toContain("Nghị định 93")

    // Progressive-disclosure InfoTip clarifies private draft cleanly without email/DOS.ID plumbing trivia
    const publicNextSteps = doc.querySelector("#public_launch_next_steps_info")
    expect(publicNextSteps?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(publicNextSteps?.textContent).toContain("bản nháp riêng tư")
    expect(publicNextSteps?.textContent).not.toContain("no-reply@give.vn")
    expect(publicNextSteps?.textContent).not.toContain("DOS.ID")
    expect(doc.body.textContent ?? "").not.toMatch(/gộp/i)

    // Unique DOM IDs and semantic tokens only
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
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
    expect(doc.querySelector("#launch_step_3_info")?.textContent).not.toContain("Nghị định 93")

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
    const supportTools = doc.querySelector("[data-support-tools]")
    expect(supportTools).not.toBeNull()
    expect(supportTools?.textContent).toContain("Cần hỗ trợ thêm?")
    expect(html.indexOf('id="organizer-heading"')).toBeLessThan(html.indexOf("data-support-tools"))
    const budgetLink = supportTools?.querySelector('a[href="/du-toan"]')
    expect(budgetLink).not.toBeNull()
    expect(budgetLink?.textContent).toContain("Lập dự toán")
    expect(budgetLink?.className).toContain("min-h-11")
    expect(budgetLink?.className).toContain("link")
    expect(budgetLink?.className).not.toContain("btn-primary")
    const decree93Link = supportTools?.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Link).not.toBeNull()
    expect(decree93Link?.textContent?.trim()).toBe("Checklist Nghị định 93")
    expect(decree93Link?.className).toContain("min-h-11")
    expect(decree93Link?.className).toContain("link")
    expect(decree93Link?.className).not.toContain("btn-primary")
    const assistantLink = supportTools?.querySelector('a[href="/tro-ly"]')
    expect(assistantLink).not.toBeNull()
    expect(assistantLink?.textContent).toContain("Trợ lý AI Give")
    expect(doc.body.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)
    expect(assistantLink?.className).toContain("min-h-11")
    expect(assistantLink?.className).toContain("link")
    expect(assistantLink?.className).not.toContain("btn-primary")
    const posterLink = supportTools?.querySelector('a[href="/tao-poster-qr"]')
    expect(posterLink).not.toBeNull()
    expect(posterLink?.textContent).toContain("Poster VietQR")
    expect(posterLink?.className).toContain("min-h-11")
    expect(posterLink?.className).toContain("link")
    expect(posterLink?.className).not.toContain("btn-primary")
    const guideLink = supportTools?.querySelector('a[href="/huong-dan/tao-chien-dich-minh-bach"]')
    expect(guideLink).not.toBeNull()
    expect(guideLink?.textContent?.trim()).toBe("Hướng dẫn tạo chiến dịch trong 5 phút →")
    expect(guideLink?.className).toContain("min-h-11")
    expect(guideLink?.className).toContain("link")
    expect(guideLink?.className).toContain("print:hidden")
    expect(guideLink?.className).not.toContain("btn-primary")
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

      const details = /<details\b([^>]*data-organizer-profile-details[^>]*)>([\s\S]*?)<\/details>/.exec(html)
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
      const step2Preview = doc.querySelector("[data-draft-campaign-preview]")
      expect(step2Preview).not.toBeNull()
      const step2MobilePreview = step2Preview?.querySelector("[data-draft-preview-mobile]")
      expect(step2MobilePreview?.hasAttribute("open")).toBe(false)
      const step2DesktopCard = step2Preview?.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")
      expect(step2DesktopCard?.textContent).toContain("Quỹ vùng cao")
      expect(step2DesktopCard?.textContent).toContain("0% phí · VietQR trực tiếp")
      expect(Boolean(step2DesktopCard?.querySelector('[aria-label="Đã xác minh"]'))).toBe(status === "verified")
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
      expect(startNextSteps?.textContent).not.toContain("no-reply@give.vn")
      expect(startNextSteps?.textContent).not.toContain("DOS.ID")
      expect(doc.querySelector("[data-campaign-preflight-assistant]")).toBeNull()
      expect(doc.body.textContent ?? "").toContain("Dự án sáng tạo")
      expect(doc.body.textContent ?? "").not.toContain("Dự án có quà tặng")
      expect(doc.querySelector("[data-support-tools]")?.textContent).toContain("Cần hỗ trợ thêm?")
      expect(html.indexOf('id="new-campaign-heading"')).toBeLessThan(html.indexOf("data-support-tools"))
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

  it("pre-fills Step 1 anonymous preview and Step 2 StartCampaignForm from allowlisted ?template= and ignores invalid values (Give v104D, DOS/Give#1427)", async () => {
    // 1. Anonymous visitor with valid charity ?template=disaster_emergency_relief -> opens charity tab & sets charity radio
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const anonHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ template: "disaster_emergency_relief" }),
      })
    )
    const anonDoc = new Window().document
    anonDoc.body.innerHTML = anonHtml
    expect(
      anonDoc.querySelector('button[role="tab"][data-starter-group-tab="give"]')?.getAttribute("aria-selected")
    ).toBe("true")
    expect(anonDoc.querySelector('input[type="radio"][name="kind"][value="charity"]')?.hasAttribute("checked")).toBe(
      true
    )
    expect(
      anonDoc
        .querySelector('button[data-starter-template-id="disaster_emergency_relief"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(anonDoc.querySelector("#preview_title")?.getAttribute("value")).toContain("Cứu trợ khẩn cấp")
    expect(anonDoc.querySelector("#preview_goal")?.getAttribute("value")).toBe("150.000.000")
    expect(
      anonDoc
        .querySelector("[data-draft-preview-desktop] [data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 150.000.000 ₫")
    expect(anonDoc.querySelector("[data-launch-login-cta]")?.getAttribute("href")).toBe(
      "/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcharity%26goal%3D150000000"
    )

    // 1b. Anonymous visitor with new crowdfunding ?template=vn_boardgame_book -> opens crowdfunding tab & pre-fills
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const vnHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ template: "vn_boardgame_book" }),
      })
    )
    const vnDoc = new Window().document
    vnDoc.body.innerHTML = vnHtml
    expect(
      vnDoc.querySelector('button[role="tab"][data-starter-group-tab="back"]')?.getAttribute("aria-selected")
    ).toBe("true")
    expect(vnDoc.querySelector('input[type="radio"][name="kind"][value="creative"]')?.hasAttribute("checked")).toBe(
      true
    )
    expect(
      vnDoc.querySelector('button[data-starter-template-id="vn_boardgame_book"]')?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(vnDoc.querySelector("#preview_goal")?.getAttribute("value")).toBe("60.000.000")
    expect(vnDoc.querySelector("[data-launch-login-cta]")?.getAttribute("href")).toBe(
      "/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcreative%26goal%3D60000000"
    )

    // 1b2. Anonymous visitor with explicit ?kind=creative&template=vn_indie_game_saas -> hydrates matching creative template,
    // while conflicting ?kind=charity&template=vn_indie_game_saas fails closed without overwriting kind=charity (Give v142D, #1851)
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const matchingKindHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ kind: "creative", template: "vn_indie_game_saas" }),
      })
    )
    const matchingKindDoc = new Window().document
    matchingKindDoc.body.innerHTML = matchingKindHtml
    expect(
      matchingKindDoc.querySelector('input[type="radio"][name="kind"][value="creative"]')?.hasAttribute("checked")
    ).toBe(true)
    expect(
      matchingKindDoc
        .querySelector('button[data-starter-template-id="vn_indie_game_saas"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(matchingKindDoc.querySelector("#preview_goal")?.getAttribute("value")).toBe("100.000.000")

    vi.mocked(getSession).mockResolvedValueOnce(null)
    const conflictKindHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ kind: "charity", template: "vn_indie_game_saas" }),
      })
    )
    const conflictKindDoc = new Window().document
    conflictKindDoc.body.innerHTML = conflictKindHtml
    expect(
      conflictKindDoc.querySelector('input[type="radio"][name="kind"][value="charity"]')?.hasAttribute("checked")
    ).toBe(true)
    expect(conflictKindDoc.querySelector("#preview_title")?.getAttribute("value")).toBe("")
    expect(conflictKindDoc.querySelectorAll('button[data-starter-template-id][aria-pressed="true"]')).toHaveLength(0)

    // Explicit ?goal= still overrides template prefill when combined with ?kind=creative&template=
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const explicitGoalHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ kind: "creative", template: "vn_indie_game_saas", goal: "250000000" }),
      })
    )
    const explicitGoalDoc = new Window().document
    explicitGoalDoc.body.innerHTML = explicitGoalHtml
    expect(explicitGoalDoc.querySelector("#preview_goal")?.getAttribute("value")).toBe("250.000.000")
    expect(explicitGoalDoc.querySelector("#preview_title")?.getAttribute("value")).toBe("")

    // 1c. Explicit ?type=give or ?kind=charity switches Step 1 preview and template tab to charity
    for (const params of [{ type: "give" }, { kind: "charity" }] as const) {
      vi.mocked(getSession).mockResolvedValueOnce(null)
      const giveTypeHtml = await renderAsync(
        await StartPage({
          searchParams: Promise.resolve(params),
        })
      )
      const giveTypeDoc = new Window().document
      giveTypeDoc.body.innerHTML = giveTypeHtml
      expect(
        giveTypeDoc.querySelector('input[type="radio"][name="kind"][value="charity"]')?.hasAttribute("checked")
      ).toBe(true)
      expect(
        giveTypeDoc.querySelector('button[role="tab"][data-starter-group-tab="give"]')?.getAttribute("aria-selected")
      ).toBe("true")
      expect(
        giveTypeDoc.querySelector('button[role="tab"][data-starter-group-tab="back"]')?.getAttribute("aria-selected")
      ).toBe("false")
    }

    // 2. Anonymous visitor with invalid/XSS ?template= -> ignored cleanly
    vi.mocked(getSession).mockResolvedValueOnce(null)
    const invalidHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ template: "<script>alert(1)</script>" }),
      })
    )
    const invalidDoc = new Window().document
    invalidDoc.body.innerHTML = invalidHtml
    expect(invalidDoc.querySelector("#preview_title")?.getAttribute("value")).toBe("")
    expect(invalidDoc.querySelector("#preview_goal")?.getAttribute("value")).toBe("")
    expect(invalidDoc.querySelectorAll('button[data-starter-template-id][aria-pressed="true"]')).toHaveLength(0)

    // 3. Logged-in organizer with valid ?template=creative_community_project -> pre-fills Step 2 form
    state.handler = () => ({ data: organizer("verified") })
    const authHtml = await renderAsync(
      await StartPage({
        searchParams: Promise.resolve({ template: "creative_community_project" }),
      })
    )
    const authDoc = new Window().document
    authDoc.body.innerHTML = authHtml
    expect(authDoc.querySelector('input[type="radio"][name="type"][value="back"]')?.hasAttribute("checked")).toBe(true)
    expect(authDoc.querySelector("#title")?.getAttribute("value")).toContain("[Tên dự án]")
    expect(authDoc.querySelector("#goal_amount")?.getAttribute("value")).toBe("80.000.000")
    expect(authDoc.querySelector('input[type="hidden"][name="template_id"]')?.getAttribute("value")).toBe(
      "creative_product"
    )
  })
})
