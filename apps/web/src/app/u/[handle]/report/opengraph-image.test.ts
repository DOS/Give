import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { BrandOgCardModel } from "@/lib/og-cards"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const HANDLE = "quy-ban-may"
const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const FORBIDDEN_JARGON = /\b(DOSafe|DOS Claw|NAPAS)\b/i

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  renderedModels: [] as BrandOgCardModel[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))

vi.mock("@/lib/og-cards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/og-cards")>()
  return {
    ...actual,
    renderBrandOgCard: async (model: BrandOgCardModel, options?: { cacheable?: boolean }) => {
      state.renderedModels.push(model)
      return actual.renderBrandOgCard(model, options)
    },
  }
})

const { default: OrganizerReportOpenGraphImage, alt, contentType, dynamic, size } = await import("./opengraph-image")

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.renderedModels.length = 0
  state.handler = (call) => {
    if (call.target === "rpc:public_organizer_profile") {
      return {
        data: [
          {
            handle: HANDLE,
            display_name: "Quỹ Bản Mây",
            avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
            kind: "organization",
            verification_status: "verified",
            bio: "Xây trường vùng cao",
            created_at: "2026-10-01T00:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "rpc:list_organizer_public_campaigns") {
      return {
        data: [
          {
            id: LIVE_ID,
            slug: "xay-truong-ban-may",
            type: "give",
            title: "Xây trường Bản Mây",
            goal_amount: 100_000_000,
            ends_at: "2026-12-31T00:00:00.000Z",
            status: "live",
            created_at: "2026-11-10T00:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "public_campaigns") {
      return {
        data: [
          {
            id: LIVE_ID,
            type: "give",
            asset: "VND",
            goal_amount: 100_000_000,
            pledged_amount: 0,
            paid_amount: 120_000_000,
            disbursable_amount: 120_000_000,
            disbursed_amount: 80_000_000,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 90,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        ],
      }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("OrganizerReportOpenGraphImage (/u/[handle]/report/opengraph-image, DOS/Give#1144)", () => {
  it("declares dynamic 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Hồ sơ minh bạch")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG with verified portfolio stats and zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /u/[handle]/report OG test: ${url}`)
      })
    )

    const response = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(state.dbAsTokens).toEqual([undefined])

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    const model = state.renderedModels[0]
    expect(model?.headline).toBe("Quỹ Bản Mây")
    expect(model?.stats[1]).toBe("1 chiến dịch công khai")
    expect(model?.stats[2]).toBe("Giải trình 100%")
    expect(model?.footer).toBe(`give.vn/u/${HANDLE}/report`)
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("uses Cache-Control: no-store without fake 0 ₫ stats when totals lookup fails", async () => {
    const base = state.handler
    state.handler = (call) =>
      call.target === "public_campaigns" ? { error: { code: "XX000", message: "transient" } } : base(call)

    const response = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(state.renderedModels[0]?.stats.join(" ")).not.toContain("0 ₫")
  })

  it("returns a safe fallback PNG with Cache-Control: no-store for invalid, reserved, mixed-case, or unknown handles", async () => {
    for (const invalidHandle of ["../secret", "admin", "Quy-Ban-May"]) {
      const res = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: invalidHandle }) })
      expect(res.status).toBe(200)
      expect(res.headers.get("cache-control")).toBe("no-store")
    }
    expect(state.dbAsTokens).toHaveLength(0)

    state.handler = (call) => (call.target === "rpc:public_organizer_profile" ? { data: [] } : undefined)
    const missingRes = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(missingRes.status).toBe(200)
    expect(missingRes.headers.get("cache-control")).toBe("no-store")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toMatch(FORBIDDEN_JARGON)
  })

  it("renders N+ campaign count and 100-campaign scope label when scorecard is truncated (DOS/Give#1151)", async () => {
    const base = state.handler
    const ids = Array.from({ length: 100 }, (_, i) => `22222222-2222-4222-8222-${String(i + 1).padStart(12, "0")}`)
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: ids.map((id, i) => ({
            id,
            slug: `chien-dich-${i + 1}`,
            type: "give",
            title: `Chiến dịch ${i + 1}`,
            goal_amount: 10_000_000,
            ends_at: "2026-12-31T00:00:00.000Z",
            status: "live",
            created_at: "2026-11-10T00:00:00.000Z",
          })),
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: ids.map((id) => ({
            id,
            type: "give",
            asset: "VND",
            goal_amount: 10_000_000,
            pledged_amount: 0,
            paid_amount: 5_000_000,
            disbursable_amount: 5_000_000,
            disbursed_amount: 5_000_000,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 5,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          })),
        }
      }
      return base(call)
    }

    const res = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)

    const model = state.renderedModels[0]
    expect(model?.stats[1]).toBe("100+ chiến dịch công khai")
    expect(model?.subtitle).toContain("100 chiến dịch gần nhất")
    expect(model?.footerNote).toContain("100 chiến dịch gần nhất")
  })

  it("uses neutral fallback stats when truncated with 0 public campaigns in the recent window (DOS/Give#1151)", async () => {
    const base = state.handler
    const ids = Array.from({ length: 100 }, (_, i) => `33333333-3333-4333-8333-${String(i + 1).padStart(12, "0")}`)
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: ids.map((id, i) => ({
            id,
            slug: `sap-ra-mat-${i + 1}`,
            type: "give",
            title: `Sắp ra mắt ${i + 1}`,
            goal_amount: 10_000_000,
            ends_at: "2026-12-31T00:00:00.000Z",
            status: "approved",
            created_at: "2026-11-10T00:00:00.000Z",
          })),
        }
      }
      return base(call)
    }

    const res = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)

    const model = state.renderedModels[0]
    expect(model?.stats).toEqual(["Chuẩn Nghị định 93/2021", "Sao kê ngân hàng công khai", "Không giữ tiền"])
  })

  it("handles excludedNonVndCampaignCount for all-non-VND and partial-non-VND portfolios (DOS/Give#1151)", async () => {
    const base = state.handler
    const SECOND_ID = "44444444-4444-4444-8444-444444444444"

    // Case 1: all public campaigns are non-VND -> "Chưa có chiến dịch VND" (never "0 ₫")
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              type: "give",
              asset: "USD",
              goal_amount: 5_000,
              pledged_amount: 0,
              paid_amount: 2_500,
              disbursable_amount: 2_500,
              disbursed_amount: 1_000,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 10,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      return base(call)
    }

    const allNonVndRes = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(allNonVndRes.status).toBe(200)
    expect(allNonVndRes.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    const allNonVndModel = state.renderedModels.at(-1)
    expect(allNonVndModel?.stats[0]).toBe("Chưa có chiến dịch VND")
    expect(allNonVndModel?.stats[0]).not.toContain("0 ₫")
    expect(allNonVndModel?.stats[2]).toBe("Chưa có số liệu chi VND")

    // Case 2: mix of VND and non-VND -> explicitly labeled as VND-only total
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              slug: "chien-dich-vnd",
              type: "give",
              title: "Chiến dịch VND",
              goal_amount: 100_000_000,
              ends_at: "2026-12-31T00:00:00.000Z",
              status: "live",
              created_at: "2026-11-10T00:00:00.000Z",
            },
            {
              id: SECOND_ID,
              slug: "chien-dich-usd",
              type: "give",
              title: "Chiến dịch USD",
              goal_amount: 5_000,
              ends_at: "2026-12-31T00:00:00.000Z",
              status: "live",
              created_at: "2026-11-11T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              type: "give",
              asset: "VND",
              goal_amount: 100_000_000,
              pledged_amount: 0,
              paid_amount: 120_000_000,
              disbursable_amount: 120_000_000,
              disbursed_amount: 80_000_000,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 90,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
            {
              id: SECOND_ID,
              type: "give",
              asset: "USD",
              goal_amount: 5_000,
              pledged_amount: 0,
              paid_amount: 2_500,
              disbursable_amount: 2_500,
              disbursed_amount: 1_000,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 10,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      return base(call)
    }

    const partialRes = await OrganizerReportOpenGraphImage({ params: Promise.resolve({ handle: HANDLE }) })
    expect(partialRes.status).toBe(200)
    expect(partialRes.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    const partialModel = state.renderedModels.at(-1)
    expect(partialModel?.stats[0]).toContain("Tổng VND")
    expect(partialModel?.stats[0]).toContain("120.000.000")
    expect(partialModel?.footerNote).toContain("Chỉ tính VND")
  })
})
