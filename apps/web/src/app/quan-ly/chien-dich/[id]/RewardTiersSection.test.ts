// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { MAX_TIERS, type RewardTier } from "@/lib/reward-tiers"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ requireSession: vi.fn() }))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(), dbService: vi.fn() }))

const { FulfillmentLink, RewardTiersSection } = await import("./RewardTiersSection")

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_A = "11111111-1111-4111-8111-111111111111"
const TIER_B = "33333333-3333-4333-8333-333333333333"
const TIER_C = "55555555-5555-4555-8555-555555555555"

function makeTier(overrides: Partial<RewardTier> & { id: string; title: string; sort_order: number }): RewardTier {
  return {
    campaign_id: CAMPAIGN,
    description: null,
    min_amount: 100_000,
    quantity_limit: null,
    quantity_claimed: 0,
    estimated_delivery: null,
    requires_shipping: false,
    shipping_note: null,
    status: "active",
    retired_at: null,
    is_early_bird: false,
    available_until: null,
    ...overrides,
  }
}

function renderSection(
  status: CampaignStatus,
  tiers: RewardTier[] | null,
  minContribution = 50_000,
  campaignType?: CampaignType
): string {
  return renderToStaticMarkup(
    createElement(RewardTiersSection, {
      campaignId: CAMPAIGN,
      ...(campaignType ? { campaignType } : {}),
      status,
      minContribution,
      tiers,
    })
  ).replace(/\u00a0/g, " ")
}

describe("RewardTiersSection (DOS/Give#217)", () => {
  describe("null and empty tier states", () => {
    it("renders a danger Callout when tiers is null and hides the add-tier form", () => {
      const html = renderSection("draft", null)
      expect(html).toContain("bg-danger-soft")
      expect(html).toContain("text-danger")
      expect(html).toContain("Không tải được các mức phần thưởng. Hãy tải lại trang.")
      expect(html).not.toContain("Thêm mức phần thưởng")
    })

    it("renders editable empty copy with an open add-tier disclosure vs read-only empty copy when tiers is []", () => {
      const editableHtml = renderSection("draft", [])
      expect(editableHtml).toContain(
        "Chưa có mức nào. Không có mức nào thì người ủng hộ chỉ cam kết mà không nhận quà."
      )
      expect(editableHtml).toMatch(/<details[^>]*open[^>]*>[\s\S]*?Thêm mức phần thưởng/)

      const readOnlyHtml = renderSection("live", [])
      expect(readOnlyHtml).toContain("Dự án không có mức phần thưởng nào.")
      expect(readOnlyHtml).not.toContain("Thêm mức phần thưởng")
    })
  })

  describe("editable statuses (draft, changes_requested)", () => {
    it.each(["draft", "changes_requested"] as const)(
      "orders rows via sortTiers in %s, gates move buttons on first/last tiers, and renders delete and edit controls",
      (status) => {
        const html = renderSection(status, [
          makeTier({
            id: TIER_C,
            title: "Mức cuối",
            sort_order: 2,
            min_amount: 500_000,
            quantity_limit: 20,
            quantity_claimed: 5,
            estimated_delivery: "2027-04-01",
            requires_shipping: true,
            shipping_note: "Chỉ giao nội thành",
          }),
          makeTier({ id: TIER_B, title: "Mức giữa", sort_order: 0, min_amount: 300_000 }),
          makeTier({ id: TIER_A, title: "Mức đầu", sort_order: 0, min_amount: 150_000 }),
        ])

        const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
        expect(items).toHaveLength(3)

        // sortTiers orders by sort_order ascending, breaking ties by id ascending (TIER_A before TIER_B, then TIER_C).
        expect(items[0]).toMatch(/<h3[^>]*>Mức đầu<\/h3>/)
        expect(items[0]).not.toContain("↑ Lên")
        expect(items[0]).toContain('↓ Xuống<span class="sr-only">: Mức đầu</span>')
        expect(items[0]).toContain('Xóa<span class="sr-only"> mức Mức đầu</span>')
        expect(items[0]).toContain('aria-label="Sửa mức này: Mức đầu"')
        expect(items[0]).toContain('Lưu phần thưởng<span class="sr-only">: Mức đầu</span>')

        expect(items[1]).toMatch(/<h3[^>]*>Mức giữa<\/h3>/)
        expect(items[1]).toContain('↑ Lên<span class="sr-only">: Mức giữa</span>')
        expect(items[1]).toContain('↓ Xuống<span class="sr-only">: Mức giữa</span>')
        expect(items[1]).toContain('Xóa<span class="sr-only"> mức Mức giữa</span>')
        expect(items[1]).toContain('aria-label="Sửa mức này: Mức giữa"')
        expect(items[1]).toContain('Lưu phần thưởng<span class="sr-only">: Mức giữa</span>')

        expect(items[2]).toMatch(/<h3[^>]*>Mức cuối<\/h3>/)
        expect(items[2]).toContain('↑ Lên<span class="sr-only">: Mức cuối</span>')
        expect(items[2]).not.toContain("↓ Xuống")
        expect(items[2]).toContain('Xóa<span class="sr-only"> mức Mức cuối</span>')
        expect(items[2]).toContain('aria-label="Sửa mức này: Mức cuối"')
        expect(items[2]).toContain('Lưu phần thưởng<span class="sr-only">: Mức cuối</span>')
        expect(items[2]).toContain("Giao hàng: Chỉ giao nội thành")

        expect(html).toContain("Thêm mức phần thưởng")
        expect(html).not.toContain("Ngừng nhận mức này")
      }
    )

    it("shows 'Thêm mức phần thưởng' below MAX_TIERS and hides it once ordered.length >= MAX_TIERS", () => {
      const makeMany = (count: number) =>
        Array.from({ length: count }, (_, i) =>
          makeTier({
            id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
            title: `Mức ${i + 1}`,
            sort_order: i,
          })
        )

      expect(renderSection("draft", makeMany(MAX_TIERS - 1))).toContain("Thêm mức phần thưởng")
      expect(renderSection("draft", makeMany(MAX_TIERS))).not.toContain("Thêm mức phần thưởng")
    })
  })

  describe("non-editable RETIRABLE_STATUSES (approved, live, suspended) and terminal statuses", () => {
    it.each(["approved", "live", "suspended"] as const)(
      "in %s hides edit/move/delete controls and differentiates unclaimed active, claimed active, and retired tiers",
      (status) => {
        const html = renderSection(status, [
          makeTier({ id: TIER_A, title: "Chưa ai chọn", sort_order: 0, status: "active", quantity_claimed: 0 }),
          makeTier({ id: TIER_B, title: "Đã có người chọn", sort_order: 1, status: "active", quantity_claimed: 3 }),
          makeTier({
            id: TIER_C,
            title: "Mức đã khóa",
            sort_order: 2,
            status: "retired",
            quantity_claimed: 0,
            retired_at: "2026-11-12T00:00:00Z",
          }),
        ])

        expect(html).not.toContain("↑ Lên")
        expect(html).not.toContain("↓ Xuống")
        expect(html).not.toContain(">Xóa<")
        expect(html).not.toContain("Sửa mức này")
        expect(html).not.toContain("Thêm mức phần thưởng")

        const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
        expect(items).toHaveLength(3)

        // Active with 0 claimed -> canRetireTier is true -> offers "Ngừng nhận mức này" with tier.title context.
        expect(items[0]).toMatch(/<h3[^>]*>Chưa ai chọn<\/h3>/)
        expect(items[0]).toContain('Ngừng nhận mức này<span class="sr-only">: Chưa ai chọn</span>')
        expect(items[0]).not.toContain("Đã có người cam kết nên mức này không ngừng nhận được.")
        expect(items[0]).not.toContain("Đã ngừng nhận cam kết mới (ẩn khỏi trang dự án).")

        // Active with quantity_claimed > 0 -> explains why retiring is unavailable.
        expect(items[1]).toContain("Đã có người chọn")
        expect(items[1]).not.toContain("Ngừng nhận mức này")
        expect(items[1]).toContain("Đã có người cam kết nên mức này không ngừng nhận được.")

        // Retired -> shows retired warning without retire button or claimed note.
        expect(items[2]).toContain("Mức đã khóa")
        expect(items[2]).toContain("Đã ngừng nhận cam kết mới (ẩn khỏi trang dự án).")
        expect(items[2]).not.toContain("Ngừng nhận mức này")
        expect(items[2]).not.toContain("Đã có người cam kết nên mức này không ngừng nhận được.")
      }
    )

    it("omits retire controls and claimed note once campaign has ended, while FulfillmentLink links to fulfillment", () => {
      const html = renderSection("succeeded", [
        makeTier({ id: TIER_A, title: "Mức mở", sort_order: 0, status: "active", quantity_claimed: 0 }),
        makeTier({ id: TIER_B, title: "Mức đã chọn", sort_order: 1, status: "active", quantity_claimed: 2 }),
      ])
      expect(html).toContain("Các mức không sửa được ở trạng thái này.")
      expect(html).not.toContain("Ngừng nhận mức này")
      expect(html).not.toContain("Đã có người cam kết nên mức này không ngừng nhận được.")

      const linkHtml = renderToStaticMarkup(createElement(FulfillmentLink, { campaignId: CAMPAIGN }))
      expect(linkHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua"`)
      expect(linkHtml).toContain(">Cập nhật giao quà<")
    })
  })

  describe("Early Bird reward tiers (DOS/Give#317)", () => {
    it("renders Early Bird toggle, Vietnam-time datetime-local picker with schedule bounds, and Early Bird summary badges", () => {
      const html = renderToStaticMarkup(
        createElement(RewardTiersSection, {
          campaignId: CAMPAIGN,
          status: "draft",
          minContribution: 50_000,
          startsAt: "2030-05-01T02:00:00.000Z",
          endsAt: "2030-05-20T16:59:00.000Z",
          tiers: [
            makeTier({
              id: TIER_A,
              title: "Gói Siêu Sớm",
              sort_order: 0,
              quantity_limit: 20,
              quantity_claimed: 5,
              is_early_bird: true,
              available_until: "2030-05-05T13:00:00.000Z",
            }),
            makeTier({
              id: TIER_B,
              title: "Gói Đã Hết Hạn",
              sort_order: 1,
              is_early_bird: true,
              available_until: "2020-01-01T00:00:00.000Z",
            }),
          ],
        })
      ).replace(/\u00a0/g, " ")

      expect(html).toContain("Ưu đãi Early Bird")
      expect(html).toContain("bg-warning-soft text-warning")
      expect(html).toContain("Đã hết hạn ưu đãi")
      expect(html).toContain('name="is_early_bird"')
      expect(html).toContain('name="available_until"')
      expect(html).toContain('type="datetime-local"')
      expect(html).toContain('min="2030-05-01T09:00"')
      expect(html).toContain('max="2030-05-20T23:59"')
      expect(html).toContain('value="2030-05-05T20:00"')
    })
  })

  describe("Decree 13 PII guard on reward tier descriptions (Give v91B, DOS/Give#1261)", () => {
    function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
      if (setter) {
        setter.call(textarea, value)
      } else {
        textarea.value = value
      }
      textarea.dispatchEvent(new Event("input", { bubbles: true }))
      textarea.dispatchEvent(new Event("change", { bubbles: true }))
    }

    it("flags prefilled PII in SSR with unique warning IDs across multiple edit-tier forms and keeps forms unblocked", () => {
      const html = renderSection("draft", [
        makeTier({
          id: TIER_A,
          title: "Gói đặc biệt",
          sort_order: 0,
          description: "Liên hệ 0912345678 hoặc qua email creator@example.com để chọn size.",
        }),
        makeTier({
          id: TIER_B,
          title: "Gói thứ hai",
          sort_order: 1,
          description: "Chuyển thêm vào STK 19034567890123 nếu cần khắc tên.",
        }),
      ])
      const doc = document.createElement("div")
      doc.innerHTML = html

      const editDescA = doc.querySelector<HTMLTextAreaElement>(`#tier_${TIER_A}_description[name="description"]`)!
      expect(editDescA).not.toBeNull()
      expect(editDescA.getAttribute("maxlength")).toBe("2000")
      expect(editDescA.getAttribute("aria-describedby")).toBe(`tier_${TIER_A}_description_pii_warning`)

      const warningA = doc.querySelector(`#tier_${TIER_A}_description_pii_warning`)!
      expect(warningA).not.toBeNull()
      expect(warningA.parentElement?.getAttribute("role")).toBe("status")
      expect(warningA.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(warningA.textContent).toContain("Số điện thoại")
      expect(warningA.textContent).toContain("Địa chỉ email")
      expect(warningA.textContent).toContain("mô tả phần thưởng công khai trên trang dự án")
      expect(warningA.textContent).toContain("Nghị định 13/2023/NĐ-CP")

      const editDescB = doc.querySelector<HTMLTextAreaElement>(`#tier_${TIER_B}_description[name="description"]`)!
      expect(editDescB.getAttribute("aria-describedby")).toBe(`tier_${TIER_B}_description_pii_warning`)
      const warningB = doc.querySelector(`#tier_${TIER_B}_description_pii_warning`)!
      expect(warningB).not.toBeNull()
      expect(warningB.textContent).toContain("Số tài khoản ngân hàng")

      // Add-tier form starts clean with always-mounted polite status wrapper and no active warning.
      const newDesc = doc.querySelector<HTMLTextAreaElement>('#new_tier_description[name="description"]')!
      expect(newDesc).not.toBeNull()
      expect(newDesc.getAttribute("aria-describedby")).toBeNull()
      expect(doc.querySelector("#new_tier_description_pii_warning")).toBeNull()
    })

    it("warns live on phone, bank account, CCCD, and email in new-tier description without blocking submission", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)

      try {
        act(() => {
          root.render(
            createElement(RewardTiersSection, {
              campaignId: CAMPAIGN,
              status: "draft",
              minContribution: 50_000,
              tiers: [],
            })
          )
        })

        const textarea = container.querySelector<HTMLTextAreaElement>('#new_tier_description[name="description"]')!
        const form = textarea.closest("form")!
        expect(textarea).not.toBeNull()
        expect(container.querySelector("#new_tier_description_pii_warning")).toBeNull()

        // Clean VND copy produces zero false positives.
        act(() => {
          setTextareaValue(textarea, "Gồm 1 cuốn sách in màu trị giá 250.000 ₫ và lời cảm ơn in trên bìa.")
        })
        expect(container.querySelector("#new_tier_description_pii_warning")).toBeNull()

        for (const [sample, expectedLabel] of [
          ["Gọi 0987654321 để nhận quà", "Số điện thoại"],
          ["Chuyển thêm vào STK 19034567890123", "Số tài khoản ngân hàng"],
          ["Cung cấp CCCD 001203045678 khi nhận", "Số CCCD / CMND"],
          ["Gửi mail về reward@example.com", "Địa chỉ email"],
        ] as const) {
          act(() => {
            setTextareaValue(textarea, sample)
          })
          const warning = container.querySelector("#new_tier_description_pii_warning")!
          expect(warning).not.toBeNull()
          expect(warning.textContent).toContain(expectedLabel)
          expect(textarea.getAttribute("aria-describedby")).toBe("new_tier_description_pii_warning")
          expect(new FormData(form).get("description")).toBe(sample)
        }

        // Clearing PII removes the warning cleanly.
        act(() => {
          setTextareaValue(textarea, "Gồm 1 cuốn sách có chữ ký tác giả.")
        })
        expect(container.querySelector("#new_tier_description_pii_warning")).toBeNull()
        expect(textarea.getAttribute("aria-describedby")).toBeNull()
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })
  })

  describe("Decree 13 PII guard on reward tier title input (Give v94D, DOS/Give#1298)", () => {
    function setInputValue(input: HTMLInputElement, value: string) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      if (setter) {
        setter.call(input, value)
      } else {
        input.value = value
      }
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    }

    it("flags prefilled PII in SSR with unique warning IDs across edit-tier title inputs without echoing raw PII", () => {
      const html = renderSection("draft", [
        makeTier({
          id: TIER_A,
          title: "Gói đặc biệt - gọi 0912345678",
          sort_order: 0,
        }),
        makeTier({
          id: TIER_B,
          title: "Gói liên hệ tier@example.com",
          sort_order: 1,
        }),
      ])
      const doc = document.createElement("div")
      doc.innerHTML = html

      const editTitleA = doc.querySelector<HTMLInputElement>(`#tier_${TIER_A}_title[name="title"]`)!
      expect(editTitleA).not.toBeNull()
      expect(editTitleA.hasAttribute("required")).toBe(true)
      expect(editTitleA.getAttribute("minlength")).toBe("2")
      expect(editTitleA.getAttribute("maxlength")).toBe("120")
      expect(editTitleA.hasAttribute("aria-invalid")).toBe(false)
      expect(editTitleA.getAttribute("aria-describedby")).toBe(`tier_${TIER_A}_title_pii_warning`)

      const warningA = doc.querySelector(`#tier_${TIER_A}_title_pii_warning`)!
      expect(warningA).not.toBeNull()
      expect(warningA.parentElement?.getAttribute("role")).toBe("status")
      expect(warningA.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(warningA.textContent).toContain("Số điện thoại")
      expect(warningA.textContent).toContain("tên phần thưởng công khai trên trang dự án")
      expect(warningA.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warningA.textContent).not.toContain("0912345678")

      const editTitleB = doc.querySelector<HTMLInputElement>(`#tier_${TIER_B}_title[name="title"]`)!
      expect(editTitleB.getAttribute("aria-describedby")).toBe(`tier_${TIER_B}_title_pii_warning`)
      const warningB = doc.querySelector(`#tier_${TIER_B}_title_pii_warning`)!
      expect(warningB).not.toBeNull()
      expect(warningB.textContent).toContain("Địa chỉ email")
      expect(warningB.textContent).not.toContain("tier@example.com")

      const newTitle = doc.querySelector<HTMLInputElement>('#new_tier_title[name="title"]')!
      expect(newTitle).not.toBeNull()
      expect(newTitle.getAttribute("aria-describedby")).toBeNull()
      expect(doc.querySelector("#new_tier_title_pii_warning")).toBeNull()
    })

    it("warns live on phone, bank account, CCCD, and email in new-tier title without setting aria-invalid or blocking submission", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)

      try {
        act(() => {
          root.render(
            createElement(RewardTiersSection, {
              campaignId: CAMPAIGN,
              status: "draft",
              minContribution: 50_000,
              tiers: [],
            })
          )
        })

        const input = container.querySelector<HTMLInputElement>('#new_tier_title[name="title"]')!
        const form = input.closest("form")!
        expect(input).not.toBeNull()
        expect(container.querySelector("#new_tier_title_pii_warning")).toBeNull()

        // Clean VND copy produces zero false positives.
        act(() => {
          setInputValue(input, "Gói sách in màu trị giá 250.000 ₫")
        })
        expect(container.querySelector("#new_tier_title_pii_warning")).toBeNull()
        expect(input.hasAttribute("aria-invalid")).toBe(false)

        for (const [sample, rawToken, expectedLabel] of [
          ["Gói quà 0987654321", "0987654321", "Số điện thoại"],
          ["Chuyển STK 19034567890123", "19034567890123", "Số tài khoản ngân hàng"],
          ["CCCD 001203045678 nhận quà", "001203045678", "Số CCCD / CMND"],
          ["Nhắn reward@example.com", "reward@example.com", "Địa chỉ email"],
        ] as const) {
          act(() => {
            setInputValue(input, sample)
          })
          const warning = container.querySelector("#new_tier_title_pii_warning")!
          expect(warning).not.toBeNull()
          expect(warning.textContent).toContain(expectedLabel)
          expect(warning.textContent).not.toContain(rawToken)
          expect(input.hasAttribute("aria-invalid")).toBe(false)
          expect(input.getAttribute("aria-describedby")).toBe("new_tier_title_pii_warning")
          expect(new FormData(form).get("title")).toBe(sample)
        }

        // Clearing PII removes the warning cleanly.
        act(() => {
          setInputValue(input, "Gói sách có chữ ký tác giả")
        })
        expect(container.querySelector("#new_tier_title_pii_warning")).toBeNull()
        expect(input.getAttribute("aria-describedby")).toBeNull()
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })
  })

  describe("Decree 13 PII guard on reward tier shipping_note input (Give v95D, DOS/Give#1312)", () => {
    function setInputValue(input: HTMLInputElement, value: string) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      if (setter) {
        setter.call(input, value)
      } else {
        input.value = value
      }
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    }

    it("flags prefilled PII in SSR with unique warning IDs across edit-tier shipping_note inputs without echoing raw PII", () => {
      const html = renderSection("draft", [
        makeTier({
          id: TIER_A,
          title: "Gói quà 1",
          sort_order: 0,
          requires_shipping: true,
          shipping_note: "Gọi 0912345678 trước khi giao hàng.",
        }),
        makeTier({
          id: TIER_B,
          title: "Gói quà 2",
          sort_order: 1,
          requires_shipping: true,
          shipping_note: "Nhắn shipping@example.com để đổi địa chỉ.",
        }),
      ])
      const doc = document.createElement("div")
      doc.innerHTML = html

      const editShipA = doc.querySelector<HTMLInputElement>(`#tier_${TIER_A}_shipping_note[name="shipping_note"]`)!
      expect(editShipA).not.toBeNull()
      expect(editShipA.getAttribute("maxlength")).toBe("500")
      expect(editShipA.hasAttribute("aria-invalid")).toBe(false)
      expect(editShipA.getAttribute("aria-describedby")).toBe(`tier_${TIER_A}_shipping_note_pii_warning`)

      const warningA = doc.querySelector(`#tier_${TIER_A}_shipping_note_pii_warning`)!
      expect(warningA).not.toBeNull()
      expect(warningA.parentElement?.getAttribute("role")).toBe("status")
      expect(warningA.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(warningA.textContent).toContain("Số điện thoại")
      expect(warningA.textContent).toContain("ghi chú giao hàng công khai trên trang dự án")
      expect(warningA.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warningA.textContent).not.toContain("0912345678")

      const editShipB = doc.querySelector<HTMLInputElement>(`#tier_${TIER_B}_shipping_note[name="shipping_note"]`)!
      expect(editShipB.getAttribute("aria-describedby")).toBe(`tier_${TIER_B}_shipping_note_pii_warning`)
      const warningB = doc.querySelector(`#tier_${TIER_B}_shipping_note_pii_warning`)!
      expect(warningB).not.toBeNull()
      expect(warningB.textContent).toContain("Địa chỉ email")
      expect(warningB.textContent).not.toContain("shipping@example.com")

      const newShip = doc.querySelector<HTMLInputElement>('#new_tier_shipping_note[name="shipping_note"]')!
      expect(newShip).not.toBeNull()
      expect(newShip.getAttribute("aria-describedby")).toBeNull()
      expect(doc.querySelector("#new_tier_shipping_note_pii_warning")).toBeNull()

      // Non-editable live status hides edit forms and emits zero PII warning callouts
      const liveHtml = renderSection("live", [
        makeTier({
          id: TIER_A,
          title: "Gói quà 1",
          sort_order: 0,
          requires_shipping: true,
          shipping_note: "Gọi 0912345678 trước khi giao hàng.",
        }),
      ])
      expect(liveHtml).not.toContain("data-public-pii-warning")
      expect(liveHtml).not.toContain(`tier_${TIER_A}_shipping_note_pii_warning`)
    })

    it("warns live on phone, bank account, CCCD, and email in new-tier shipping_note without setting aria-invalid or blocking submission", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)

      try {
        act(() => {
          root.render(
            createElement(RewardTiersSection, {
              campaignId: CAMPAIGN,
              status: "draft",
              minContribution: 50_000,
              tiers: [],
            })
          )
        })

        const input = container.querySelector<HTMLInputElement>('#new_tier_shipping_note[name="shipping_note"]')!
        const form = input.closest("form")!
        expect(input).not.toBeNull()
        expect(container.querySelector("#new_tier_shipping_note_pii_warning")).toBeNull()

        act(() => {
          setInputValue(input, "Chỉ giao nội thành, phí giao hàng 30.000 ₫ đã gồm trong mức ủng hộ.")
        })
        expect(container.querySelector("#new_tier_shipping_note_pii_warning")).toBeNull()
        expect(input.hasAttribute("aria-invalid")).toBe(false)

        for (const [sample, rawToken, expectedLabel] of [
          ["Gọi 0987654321 khi nhận hàng", "0987654321", "Số điện thoại"],
          ["Chuyển phí ship vào STK 19034567890123", "19034567890123", "Số tài khoản ngân hàng"],
          ["Mang CCCD 001203045678 khi nhận bưu kiện", "001203045678", "Số CCCD / CMND"],
          ["Liên hệ ship@example.com để đổi giờ giao", "ship@example.com", "Địa chỉ email"],
        ] as const) {
          act(() => {
            setInputValue(input, sample)
          })
          const warning = container.querySelector("#new_tier_shipping_note_pii_warning")!
          expect(warning).not.toBeNull()
          expect(warning.textContent).toContain(expectedLabel)
          expect(warning.textContent).not.toContain(rawToken)
          expect(input.hasAttribute("aria-invalid")).toBe(false)
          expect(input.getAttribute("aria-describedby")).toBe("new_tier_shipping_note_pii_warning")
          expect(new FormData(form).get("shipping_note")).toBe(sample)
        }

        act(() => {
          setInputValue(input, "Chỉ giao trong Việt Nam, miễn phí vận chuyển.")
        })
        expect(container.querySelector("#new_tier_shipping_note_pii_warning")).toBeNull()
        expect(input.getAttribute("aria-describedby")).toBeNull()
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })
  })

  it("wraps Early Bird and expired reward tier badges inside min-w-0 flex-wrap rows (DOS/Give#1358)", () => {
    const html = renderSection("draft", [
      makeTier({
        id: TIER_A,
        title: "Ưu đãi sớm",
        sort_order: 0,
        is_early_bird: true,
        available_until: "2020-01-01T00:00:00.000Z",
      }),
    ])
    const host = document.createElement("div")
    host.innerHTML = html

    for (const label of ["Ưu đãi Early Bird", "Đã hết hạn ưu đãi"]) {
      const badge = Array.from(host.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  describe("1-tap Vietnamese crowdfunding reward tier presets (Give v141C, DOS/Give#1836)", () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    function setInputValue(input: HTMLInputElement, value: string) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      if (setter) {
        setter.call(input, value)
      } else {
        input.value = value
      }
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    }

    it("renders preset picker ONLY when campaignType === 'back' and canEditTiers(status)", () => {
      expect(renderSection("draft", [], 50_000, "back")).toContain('data-reward-tier-presets="true"')
      expect(renderSection("changes_requested", [], 50_000, "back")).toContain('data-reward-tier-presets="true"')

      // Hidden for give campaigns even while draft.
      expect(renderSection("draft", [], 50_000, "give")).not.toContain('data-reward-tier-presets="true"')
      expect(renderSection("changes_requested", [], 50_000, "give")).not.toContain('data-reward-tier-presets="true"')

      // Hidden for non-editable statuses.
      for (const lockedStatus of [
        "in_review",
        "approved",
        "live",
        "settling",
        "succeeded",
        "failed",
        "closed",
        "suspended",
        "cancelled",
      ] as const) {
        expect(renderSection(lockedStatus, [], 50_000, "back")).not.toContain('data-reward-tier-presets="true"')
      }
    })

    it("prefills editable add-tier fields across all 3 Vietnam verticals without ever auto-submitting", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)
      const submitSpy = vi.fn((event: Event) => event.preventDefault())

      try {
        act(() => {
          root.render(
            createElement(RewardTiersSection, {
              campaignId: CAMPAIGN,
              campaignType: "back",
              status: "draft",
              minContribution: 50_000,
              tiers: [],
            })
          )
        })

        const titleInput = container.querySelector<HTMLInputElement>("#new_tier_title")!
        const minAmountInput = container.querySelector<HTMLInputElement>("#new_tier_min_amount")!
        const quantityInput = container.querySelector<HTMLInputElement>("#new_tier_quantity_limit")!
        const descTextarea = container.querySelector<HTMLTextAreaElement>("#new_tier_description")!
        const earlyBirdBox = container.querySelector<HTMLInputElement>("#new_tier_is_early_bird")!
        const shippingBox = container.querySelector<HTMLInputElement>("#new_tier_requires_shipping")!
        const shippingNoteInput = container.querySelector<HTMLInputElement>("#new_tier_shipping_note")!
        const form = titleInput.closest("form")!
        form.addEventListener("submit", submitSpy)

        // Every button inside the preset picker must explicitly be type="button".
        const pickerButtons = container.querySelectorAll<HTMLButtonElement>('[data-reward-tier-presets="true"] button')
        expect(pickerButtons.length).toBeGreaterThan(0)
        for (const btn of pickerButtons) {
          expect(btn.type).toBe("button")
        }

        // 1. Click Board Game Early Bird preset.
        const bgEarlyBirdBtn = container.querySelector<HTMLButtonElement>(
          '[data-tier-preset-chip="boardgame_early_bird"]'
        )!
        act(() => {
          bgEarlyBirdBtn.click()
        })

        expect(titleInput.value).toBe("Early Bird - [Tên sản phẩm]")
        expect(minAmountInput.value).toBe("249000")
        expect(quantityInput.value).toBe("50")
        expect(descTextarea.value).toContain("Ưu đãi đặt sớm")
        expect(earlyBirdBox.checked).toBe(true)
        expect(shippingBox.checked).toBe(true)
        expect(shippingNoteInput.value).toContain("Giao hàng toàn quốc")
        expect(bgEarlyBirdBtn.getAttribute("aria-pressed")).toBe("true")
        expect(container.querySelector('[data-tier-preset-status="true"]')?.textContent).toContain("Early Bird")

        // 2. Switch to Indie Game / Phần mềm số vertical and click Early Access (digital, requires_shipping=false).
        const indieVerticalBtn = container.querySelector<HTMLButtonElement>(
          '[data-tier-preset-vertical="indie_software"]'
        )!
        act(() => {
          indieVerticalBtn.click()
        })
        const indieEarlyAccessBtn = container.querySelector<HTMLButtonElement>(
          '[data-tier-preset-chip="indie_early_access"]'
        )!
        act(() => {
          indieEarlyAccessBtn.click()
        })

        expect(titleInput.value).toBe("Early Access - [Tên game / phần mềm]")
        expect(minAmountInput.value).toBe("149000")
        expect(quantityInput.value).toBe("100")
        expect(earlyBirdBox.checked).toBe(true)
        expect(shippingBox.checked).toBe(false)
        expect(shippingNoteInput.value).toBe("")

        // FormData reflects prefilled values cleanly.
        const formData = new FormData(form)
        expect(formData.get("title")).toBe("Early Access - [Tên game / phần mềm]")
        expect(formData.get("is_early_bird")).toBe("on")
        expect(formData.get("requires_shipping")).toBeNull()

        // 3. Switch to Thủ công / Phần cứng / Đặc sản OCOP and click Combo gia đình / Quà tặng.
        const craftVerticalBtn = container.querySelector<HTMLButtonElement>(
          '[data-tier-preset-vertical="craft_hardware_ocop"]'
        )!
        act(() => {
          craftVerticalBtn.click()
        })
        const craftGiftBtn = container.querySelector<HTMLButtonElement>('[data-tier-preset-chip="craft_family_gift"]')!
        act(() => {
          craftGiftBtn.click()
        })

        expect(titleInput.value).toBe("Combo gia đình / Quà tặng - [Tên sản phẩm]")
        expect(minAmountInput.value).toBe("899000")
        expect(quantityInput.value).toBe("50")
        expect(earlyBirdBox.checked).toBe(false)
        expect(shippingBox.checked).toBe(true)
        expect(shippingNoteInput.value).toContain("Hộp quà cứng")

        // NEVER auto-submits the form.
        expect(submitSpy).not.toHaveBeenCalled()

        // Shows live unedited placeholder warning while preset placeholders remain, then clears once replaced (DOS/Give#1848).
        const placeholderWarning = container.querySelector('[data-tier-preset-placeholder-warning="true"]')
        expect(placeholderWarning).not.toBeNull()
        expect(placeholderWarning?.textContent).toContain("[Tên sản phẩm]")

        const descSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
        act(() => {
          setInputValue(titleInput, "Combo gia đình - Trà Shan Tuyết")
          if (descSetter) {
            descSetter.call(descTextarea, "Bộ 3 hộp Trà Shan Tuyết cổ thụ kèm thiệp cảm ơn.")
          } else {
            descTextarea.value = "Bộ 3 hộp Trà Shan Tuyết cổ thụ kèm thiệp cảm ơn."
          }
          descTextarea.dispatchEvent(new Event("input", { bubbles: true }))
        })
        expect(container.querySelector('[data-tier-preset-placeholder-warning="true"]')).toBeNull()
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })

    it("guards against accidental overwrite when creator typed custom input and honors cancel vs confirm", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)
      const submitSpy = vi.fn((event: Event) => event.preventDefault())

      try {
        act(() => {
          root.render(
            createElement(RewardTiersSection, {
              campaignId: CAMPAIGN,
              campaignType: "back",
              status: "draft",
              minContribution: 300_000,
              tiers: [],
            })
          )
        })

        const titleInput = container.querySelector<HTMLInputElement>("#new_tier_title")!
        const minAmountInput = container.querySelector<HTMLInputElement>("#new_tier_min_amount")!
        const form = titleInput.closest("form")!
        form.addEventListener("submit", submitSpy)

        // Creator types custom text (including PII to also confirm overwrite clears PII warning cleanly).
        act(() => {
          setInputValue(titleInput, "Gói tự thiết kế - gọi 0912345678")
          setInputValue(minAmountInput, "450000")
        })
        expect(container.querySelector("#new_tier_title_pii_warning")).not.toBeNull()

        // Clicking a preset must NOT silently overwrite custom input.
        const earlyBirdBtn = container.querySelector<HTMLButtonElement>(
          '[data-tier-preset-chip="boardgame_early_bird"]'
        )!
        act(() => {
          earlyBirdBtn.click()
        })

        expect(titleInput.value).toBe("Gói tự thiết kế - gọi 0912345678")
        expect(minAmountInput.value).toBe("450000")
        const confirmBar = container.querySelector<HTMLElement>(
          '[data-tier-preset-overwrite-confirm="boardgame_early_bird"]'
        )
        expect(confirmBar).not.toBeNull()
        expect(document.activeElement).toBe(confirmBar)
        expect(container.querySelector('[data-tier-preset-status="true"]')?.textContent).toContain("Early Bird")

        // Cancel preserves custom input, closes confirmation bar, and returns focus to the triggering preset chip.
        const cancelBtn = container.querySelector<HTMLButtonElement>('[data-tier-preset-confirm-cancel="true"]')!
        act(() => {
          cancelBtn.click()
        })
        expect(titleInput.value).toBe("Gói tự thiết kế - gọi 0912345678")
        expect(minAmountInput.value).toBe("450000")
        expect(container.querySelector("[data-tier-preset-overwrite-confirm]")).toBeNull()
        expect(document.activeElement).toBe(earlyBirdBtn)

        // Click again and confirm overwrite -> prefills preset (clamped to campaign minContribution = 300_000), clears PII warning, and marks checkmark aria-hidden.
        act(() => {
          earlyBirdBtn.click()
        })
        const applyBtn = container.querySelector<HTMLButtonElement>('[data-tier-preset-confirm-apply="true"]')!
        act(() => {
          applyBtn.click()
        })

        expect(titleInput.value).toBe("Early Bird - [Tên sản phẩm]")
        expect(minAmountInput.value).toBe("300000")
        expect(container.querySelector("[data-tier-preset-overwrite-confirm]")).toBeNull()
        expect(container.querySelector("#new_tier_title_pii_warning")).toBeNull()
        expect(earlyBirdBtn.querySelector('[aria-hidden="true"]')?.textContent).toContain("✓")

        // Native form reset (used by ActionForm resetOnSuccess) clears active preset state cleanly.
        act(() => {
          form.reset()
        })
        expect(earlyBirdBtn.getAttribute("aria-pressed")).toBe("false")
        expect(container.querySelector('[data-tier-preset-status="true"]')).toBeNull()
        expect(submitSpy).not.toHaveBeenCalled()
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })

    it("uses semantic tokens only, min-h-11 touch targets, zero U+2014 em-dashes, and zero lookbehind regexes", () => {
      const source = readFileSync(resolve(__dirname, "RewardTierPresets.tsx"), "utf8")
      expect(source).not.toMatch(RAW_PALETTE_CLASS)
      expect(source).not.toContain("\u2014")
      expect(source).not.toMatch(/\(\?<[=!]/)
      expect(source).toContain("min-h-11")
    })
  })
})
