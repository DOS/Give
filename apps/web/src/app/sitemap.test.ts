import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  throwOnDbAs: false,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    if (state.throwOnDbAs) throw new Error("env missing")
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("dbService must never be called from sitemap.ts")
  },
}))

const { default: sitemap, dynamic } = await import("./sitemap")

beforeEach(() => {
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.throwOnDbAs = false
  state.handler = () => ({ data: [] })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("sitemap.ts", () => {
  it("exports dynamic = 'force-dynamic'", () => {
    expect(dynamic).toBe("force-dynamic")
  })

  it("returns [] without querying DB when siteOrigin() is unset or invalid", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await sitemap()).toStrictEqual([])
    expect(state.dbAsArgs).toHaveLength(0)

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not-a-url")
    expect(await sitemap()).toStrictEqual([])
    expect(state.dbAsArgs).toHaveLength(0)
  })

  it("uses anonymous dbAs() only, enforces query constraints, filters private/unlisted/past-prelaunch rows, omits /statement on prelaunch, and deduplicates valid organizer handles", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn/ignored")

    state.handler = (call) => {
      if (call.target === "categories") {
        return {
          data: [
            {
              id: "cat-1",
              slug: "giao-duc",
              name: "Giáo dục",
              description: "Hỗ trợ trường học",
              icon: null,
              color: null,
              applies_to: "give",
              sort_order: 1,
            },
            {
              id: "cat-dup",
              slug: "giao-duc",
              name: "Giáo dục trùng",
              description: null,
              icon: null,
              color: null,
              applies_to: "give",
              sort_order: 2,
            },
            {
              id: "cat-bad",
              slug: "bad--category",
              name: "Slug lỗi",
              description: null,
              icon: null,
              color: null,
              applies_to: "both",
              sort_order: 3,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-live",
              slug: "xay-truong-ban-may",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-11-22T10:00:00Z",
            },
            {
              id: "c-ended",
              slug: "tu-sach-vung-cao",
              status: "succeeded",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-11-15T08:00:00Z",
            },
            {
              id: "c-prelaunch-public",
              slug: "sap-mo-ban-may",
              status: "approved",
              prelaunch_public: true,
              starts_at: "2999-12-01T00:00:00Z",
              created_at: "2026-11-10T00:00:00Z",
              updated_at: "2026-11-20T09:00:00Z",
            },
            // Must be excluded even if returned by a buggy/over-permissive mock or RLS failure:
            {
              id: "c-draft",
              slug: "nhap-bi-mat",
              status: "draft",
              prelaunch_public: false,
              starts_at: null,
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-20T00:00:00Z",
            },
            {
              id: "c-suspended",
              slug: "tam-dung",
              status: "suspended",
              prelaunch_public: false,
              starts_at: null,
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-20T00:00:00Z",
            },
            {
              id: "c-approved-private",
              slug: "da-duyet-chua-cong-khai",
              status: "approved",
              prelaunch_public: false,
              starts_at: "2999-12-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-20T00:00:00Z",
            },
            {
              id: "c-approved-past",
              slug: "da-qua-ngay-mo",
              status: "approved",
              prelaunch_public: true,
              starts_at: "2020-01-01T00:00:00Z",
              created_at: "2020-01-01T00:00:00Z",
              updated_at: "2020-01-01T00:00:00Z",
            },
            {
              id: "c-bad-slug",
              slug: "bad--slug",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-20T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-live",
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
            {
              campaign_id: "c-ended",
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
            {
              campaign_id: "c-prelaunch-public",
              display_name: "Reserved or Invalid",
              kind: "individual",
              verification_status: "verified",
              handle: "admin",
            },
          ],
        }
      }
      return undefined
    }

    const entries = await sitemap()

    // Anonymous dbAs() only, zero dbService(), zero direct reads of `organizers`.
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)
    expect(state.calls.some((c) => c.target === "organizers")).toBe(false)

    // Exact campaigns query shape.
    const campaignsCall = state.calls.find((c) => c.target === "campaigns")
    expect(campaignsCall?.ops).toEqual([
      ["select", "id, slug, status, prelaunch_public, starts_at, created_at, updated_at"],
      ["in", "status", ["live", "settling", "succeeded", "failed", "closed", "approved"]],
      ["order", "updated_at", { ascending: false }],
      ["order", "id", { ascending: true }],
      ["range", 0, 999],
    ])

    // Only publicly visible campaign IDs are passed to public_campaign_organizers.
    const orgCall = state.calls.find((c) => c.target === "rpc:public_campaign_organizers")
    expect(op(orgCall, "args")).toEqual([{ p_campaign_ids: ["c-live", "c-ended", "c-prelaunch-public"] }])

    expect(entries).toStrictEqual([
      { url: "https://give.vn/", changeFrequency: "hourly", priority: 1 },
      { url: "https://give.vn/chien-dich", changeFrequency: "hourly", priority: 0.9 },
      { url: "https://give.vn/danh-muc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/to-chuc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/minh-bach", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/doanh-nghiep", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/don-vi-to-chuc", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nha-sang-tao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/bua-com-vung-cao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nhip-cau-dan-sinh", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/anh-sang-hoc-duong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/ky-su-dai-viet", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/lang-gom-cham", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra-sao-ke", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/huong-dan/goi-von-cong-dong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/nguoi-ung-ho-goi-von", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/kiem-tra-tu-thien", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/gay-quy-nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/sao-ke-cong-khai", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tai-tro-doi-ung-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/ung-ho-an-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-chien-dich-minh-bach", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/lap-du-toan-giai-ngan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-poster-vietqr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/du-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/du-toan-goi-von", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/de-xuat-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/tro-ly", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/tao-poster-qr", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/gioi-thieu", changeFrequency: "monthly", priority: 0.7 },
      { url: "https://give.vn/lien-he", changeFrequency: "monthly", priority: 0.5 },
      { url: "https://give.vn/dieu-khoan", changeFrequency: "yearly", priority: 0.4 },
      { url: "https://give.vn/bao-mat", changeFrequency: "yearly", priority: 0.4 },
      { url: "https://give.vn/danh-muc/giao-duc", changeFrequency: "daily", priority: 0.7 },
      {
        url: "https://give.vn/chien-dich/xay-truong-ban-may",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "hourly",
        priority: 0.8,
      },
      {
        url: "https://give.vn/chien-dich/tu-sach-vung-cao",
        lastModified: new Date("2026-11-15T08:00:00Z"),
        changeFrequency: "daily",
        priority: 0.6,
      },
      {
        url: "https://give.vn/chien-dich/sap-mo-ban-may",
        lastModified: new Date("2026-11-20T09:00:00Z"),
        changeFrequency: "daily",
        priority: 0.6,
      },
      // Updates hubs emitted for all publicly visible sitemap campaigns (including opted-in prelaunch).
      {
        url: "https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "daily",
        priority: 0.6,
      },
      {
        url: "https://give.vn/chien-dich/tu-sach-vung-cao/cap-nhat",
        lastModified: new Date("2026-11-15T08:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.6,
      },
      {
        url: "https://give.vn/chien-dich/sap-mo-ban-may/cap-nhat",
        lastModified: new Date("2026-11-20T09:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.6,
      },
      // Statements and dossiers only for public live/ended campaigns (never prelaunch).
      {
        url: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "hourly",
        priority: 0.5,
      },
      {
        url: "https://give.vn/chien-dich/tu-sach-vung-cao/sao-ke",
        lastModified: new Date("2026-11-15T08:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.5,
      },
      {
        url: "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "daily",
        priority: 0.5,
      },
      {
        url: "https://give.vn/chien-dich/tu-sach-vung-cao/bao-cao",
        lastModified: new Date("2026-11-15T08:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.5,
      },
      // Unique navigable organizer handles only (reserved 'admin' excluded), plus /report for verified handles.
      {
        url: "https://give.vn/u/quy-ban-may",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.7,
      },
      {
        url: "https://give.vn/u/quy-ban-may/report",
        lastModified: new Date("2026-11-22T10:00:00Z"),
        changeFrequency: "weekly",
        priority: 0.6,
      },
    ])
  })

  it("emits /u/<handle>/report only for verified navigable organizer handles", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")

    state.handler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-verified",
              slug: "chien-dich-da-xac-minh",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-22T10:00:00Z",
            },
            {
              id: "c-pending",
              slug: "chien-dich-cho-xac-minh",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-21T10:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-verified",
              display_name: "Quỹ Xác Minh",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-xac-minh",
            },
            {
              campaign_id: "c-pending",
              display_name: "Người Chờ Duyệt",
              kind: "individual",
              verification_status: "pending",
              handle: "nguoi-cho-duyet",
            },
          ],
        }
      }
      return undefined
    }

    const entries = await sitemap()
    const orgUrls = entries.filter((e) => e.url.includes("/u/")).map((e) => e.url)
    expect(orgUrls).toEqual([
      "https://give.vn/u/quy-xac-minh",
      "https://give.vn/u/nguoi-cho-duyet",
      "https://give.vn/u/quy-xac-minh/report",
    ])
  })

  it("chunks public_campaign_organizers RPC calls in batches of <= 100 IDs", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")

    const campaigns = Array.from({ length: 205 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      slug: `chien-dich-${i}`,
      status: "live",
      prelaunch_public: false,
      starts_at: "2026-01-01T00:00:00Z",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-22T00:00:00Z",
    }))

    state.handler = (call) => {
      if (call.target === "campaigns") return { data: campaigns }
      if (call.target === "rpc:public_campaign_organizers") {
        const ids = ((op(call, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []) as string[]
        return {
          data: ids.map((id, idx) => ({
            campaign_id: id,
            display_name: "Org",
            kind: "organization",
            verification_status: "verified",
            handle: idx === 0 ? "shared-org" : null,
          })),
        }
      }
      return undefined
    }

    const entries = await sitemap()

    const rpcCalls = state.calls.filter((c) => c.target === "rpc:public_campaign_organizers")
    expect(rpcCalls).toHaveLength(3)
    const batchSizes = rpcCalls.map(
      (c) => ((op(c, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []).length
    )
    expect(batchSizes).toEqual([100, 100, 5])
    expect(entries.filter((e) => e.url.includes("/u/")).map((e) => e.url)).toEqual([
      "https://give.vn/u/shared-org",
      "https://give.vn/u/shared-org/report",
    ])
  })

  it("fails open to static entries on campaign query error or exception without throwing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "campaigns") return { error: { code: "57014", message: "statement timeout" } }
      return undefined
    }

    const onDbError = await sitemap()
    expect(onDbError).toStrictEqual([
      { url: "https://give.vn/", changeFrequency: "hourly", priority: 1 },
      { url: "https://give.vn/chien-dich", changeFrequency: "hourly", priority: 0.9 },
      { url: "https://give.vn/danh-muc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/to-chuc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/minh-bach", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/doanh-nghiep", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/don-vi-to-chuc", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nha-sang-tao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/bua-com-vung-cao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nhip-cau-dan-sinh", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/anh-sang-hoc-duong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/ky-su-dai-viet", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/lang-gom-cham", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra-sao-ke", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/huong-dan/goi-von-cong-dong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/nguoi-ung-ho-goi-von", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/kiem-tra-tu-thien", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/gay-quy-nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/sao-ke-cong-khai", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tai-tro-doi-ung-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/ung-ho-an-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-chien-dich-minh-bach", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/lap-du-toan-giai-ngan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-poster-vietqr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/du-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/du-toan-goi-von", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/de-xuat-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/tro-ly", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/tao-poster-qr", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/gioi-thieu", changeFrequency: "monthly", priority: 0.7 },
      { url: "https://give.vn/lien-he", changeFrequency: "monthly", priority: 0.5 },
      { url: "https://give.vn/dieu-khoan", changeFrequency: "yearly", priority: 0.4 },
      { url: "https://give.vn/bao-mat", changeFrequency: "yearly", priority: 0.4 },
    ])
    expect(warnSpy).toHaveBeenCalledTimes(1)

    state.throwOnDbAs = true
    const onThrow = await sitemap()
    expect(onThrow).toStrictEqual([
      { url: "https://give.vn/", changeFrequency: "hourly", priority: 1 },
      { url: "https://give.vn/chien-dich", changeFrequency: "hourly", priority: 0.9 },
      { url: "https://give.vn/danh-muc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/to-chuc", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/minh-bach", changeFrequency: "daily", priority: 0.8 },
      { url: "https://give.vn/doanh-nghiep", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/don-vi-to-chuc", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nha-sang-tao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/bua-com-vung-cao", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/nhip-cau-dan-sinh", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/anh-sang-hoc-duong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/ky-su-dai-viet", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/trai-nghiem/lang-gom-cham", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra-sao-ke", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/huong-dan/goi-von-cong-dong", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/nguoi-ung-ho-goi-von", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/kiem-tra-tu-thien", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/gay-quy-nghi-dinh-93", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/sao-ke-cong-khai", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tai-tro-doi-ung-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/ung-ho-an-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-chien-dich-minh-bach", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/lap-du-toan-giai-ngan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/huong-dan/tao-poster-vietqr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/kiem-tra", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/du-toan", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/du-toan-goi-von", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/de-xuat-csr", changeFrequency: "weekly", priority: 0.8 },
      { url: "https://give.vn/tro-ly", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/tao-poster-qr", changeFrequency: "weekly", priority: 0.85 },
      { url: "https://give.vn/gioi-thieu", changeFrequency: "monthly", priority: 0.7 },
      { url: "https://give.vn/lien-he", changeFrequency: "monthly", priority: 0.5 },
      { url: "https://give.vn/dieu-khoan", changeFrequency: "yearly", priority: 0.4 },
      { url: "https://give.vn/bao-mat", changeFrequency: "yearly", priority: 0.4 },
    ])
    expect(warnSpy).toHaveBeenCalledTimes(2)
  })

  it("still emits campaign and statement URLs when public_campaign_organizers fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-live",
              slug: "chien-dich-1",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-22T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return { error: { code: "PGRST202", message: "rpc unavailable" } }
      }
      return undefined
    }

    const entries = await sitemap()
    expect(entries.map((e) => e.url)).toEqual([
      "https://give.vn/",
      "https://give.vn/chien-dich",
      "https://give.vn/danh-muc",
      "https://give.vn/to-chuc",
      "https://give.vn/minh-bach",
      "https://give.vn/doanh-nghiep",
      "https://give.vn/don-vi-to-chuc",
      "https://give.vn/nha-sang-tao",
      "https://give.vn/trai-nghiem",
      "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      "https://give.vn/trai-nghiem/bua-com-vung-cao",
      "https://give.vn/trai-nghiem/nhip-cau-dan-sinh",
      "https://give.vn/trai-nghiem/anh-sang-hoc-duong",
      "https://give.vn/trai-nghiem/ky-su-dai-viet",
      "https://give.vn/trai-nghiem/lang-gom-cham",
      "https://give.vn/kiem-tra-sao-ke",
      "https://give.vn/nghi-dinh-93",
      "https://give.vn/huong-dan",
      "https://give.vn/huong-dan/goi-von-cong-dong",
      "https://give.vn/huong-dan/nguoi-ung-ho-goi-von",
      "https://give.vn/huong-dan/kiem-tra-tu-thien",
      "https://give.vn/huong-dan/gay-quy-nghi-dinh-93",
      "https://give.vn/huong-dan/sao-ke-cong-khai",
      "https://give.vn/huong-dan/tai-tro-doi-ung-csr",
      "https://give.vn/huong-dan/ung-ho-an-toan",
      "https://give.vn/huong-dan/tao-chien-dich-minh-bach",
      "https://give.vn/huong-dan/lap-du-toan-giai-ngan",
      "https://give.vn/huong-dan/tao-poster-vietqr",
      "https://give.vn/kiem-tra",
      "https://give.vn/du-toan",
      "https://give.vn/du-toan-goi-von",
      "https://give.vn/de-xuat-csr",
      "https://give.vn/tro-ly",
      "https://give.vn/tao-poster-qr",
      "https://give.vn/gioi-thieu",
      "https://give.vn/lien-he",
      "https://give.vn/dieu-khoan",
      "https://give.vn/bao-mat",
      "https://give.vn/chien-dich/chien-dich-1",
      "https://give.vn/chien-dich/chien-dich-1/cap-nhat",
      "https://give.vn/chien-dich/chien-dich-1/sao-ke",
      "https://give.vn/chien-dich/chien-dich-1/bao-cao",
    ])
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it("paginates campaigns in 1000-row .range() pages beyond PostgREST's 1000-row cap up to 5000 rows", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")

    const allCampaigns = Array.from({ length: 1250 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      slug: `chien-dich-${i}`,
      status: "live",
      prelaunch_public: false,
      starts_at: "2026-01-01T00:00:00Z",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-22T00:00:00Z",
    }))

    state.handler = (call) => {
      if (call.target === "campaigns") {
        const rangeArgs = op(call, "range") as [number, number] | undefined
        const [from, to] = rangeArgs ?? [0, 999]
        return { data: allCampaigns.slice(from, to + 1) }
      }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }

    const entries = await sitemap()

    const campaignCalls = state.calls.filter((c) => c.target === "campaigns")
    expect(campaignCalls.map((c) => op(c, "range"))).toEqual([
      [0, 999],
      [1000, 1999],
    ])
    // 38 static (including /nha-sang-tao + /trai-nghiem hub + 6 clean /trai-nghiem/<slug> demo routes + /huong-dan + 10 /huong-dan/<slug> guides + /du-toan-goi-von) + 1250 campaign + 1250 updates + 1250 statement + 1250 dossier URLs
    expect(entries).toHaveLength(38 + 1250 * 4)
  })

  it("emits active /danh-muc/[slug] URLs even when zero campaigns exist and fails open if categories query errors", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "categories") {
        return {
          data: [
            {
              id: "cat-1",
              slug: "y-te",
              name: "Y tế",
              description: null,
              icon: null,
              color: null,
              applies_to: "give",
              sort_order: 1,
            },
          ],
        }
      }
      if (call.target === "campaigns") return { data: [] }
      return undefined
    }

    const withEmptyCampaigns = await sitemap()
    expect(withEmptyCampaigns.map((e) => e.url)).toEqual([
      "https://give.vn/",
      "https://give.vn/chien-dich",
      "https://give.vn/danh-muc",
      "https://give.vn/to-chuc",
      "https://give.vn/minh-bach",
      "https://give.vn/doanh-nghiep",
      "https://give.vn/don-vi-to-chuc",
      "https://give.vn/nha-sang-tao",
      "https://give.vn/trai-nghiem",
      "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      "https://give.vn/trai-nghiem/bua-com-vung-cao",
      "https://give.vn/trai-nghiem/nhip-cau-dan-sinh",
      "https://give.vn/trai-nghiem/anh-sang-hoc-duong",
      "https://give.vn/trai-nghiem/ky-su-dai-viet",
      "https://give.vn/trai-nghiem/lang-gom-cham",
      "https://give.vn/kiem-tra-sao-ke",
      "https://give.vn/nghi-dinh-93",
      "https://give.vn/huong-dan",
      "https://give.vn/huong-dan/goi-von-cong-dong",
      "https://give.vn/huong-dan/nguoi-ung-ho-goi-von",
      "https://give.vn/huong-dan/kiem-tra-tu-thien",
      "https://give.vn/huong-dan/gay-quy-nghi-dinh-93",
      "https://give.vn/huong-dan/sao-ke-cong-khai",
      "https://give.vn/huong-dan/tai-tro-doi-ung-csr",
      "https://give.vn/huong-dan/ung-ho-an-toan",
      "https://give.vn/huong-dan/tao-chien-dich-minh-bach",
      "https://give.vn/huong-dan/lap-du-toan-giai-ngan",
      "https://give.vn/huong-dan/tao-poster-vietqr",
      "https://give.vn/kiem-tra",
      "https://give.vn/du-toan",
      "https://give.vn/du-toan-goi-von",
      "https://give.vn/de-xuat-csr",
      "https://give.vn/tro-ly",
      "https://give.vn/tao-poster-qr",
      "https://give.vn/gioi-thieu",
      "https://give.vn/lien-he",
      "https://give.vn/dieu-khoan",
      "https://give.vn/bao-mat",
      "https://give.vn/danh-muc/y-te",
    ])

    // Categories query failure must not drop campaign entries.
    state.handler = (call) => {
      if (call.target === "categories") return { error: { code: "57014", message: "categories timeout" } }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-live",
              slug: "chien-dich-1",
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00Z",
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-22T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }

    const withCategoryError = await sitemap()
    expect(withCategoryError.map((e) => e.url)).toEqual([
      "https://give.vn/",
      "https://give.vn/chien-dich",
      "https://give.vn/danh-muc",
      "https://give.vn/to-chuc",
      "https://give.vn/minh-bach",
      "https://give.vn/doanh-nghiep",
      "https://give.vn/don-vi-to-chuc",
      "https://give.vn/nha-sang-tao",
      "https://give.vn/trai-nghiem",
      "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      "https://give.vn/trai-nghiem/bua-com-vung-cao",
      "https://give.vn/trai-nghiem/nhip-cau-dan-sinh",
      "https://give.vn/trai-nghiem/anh-sang-hoc-duong",
      "https://give.vn/trai-nghiem/ky-su-dai-viet",
      "https://give.vn/trai-nghiem/lang-gom-cham",
      "https://give.vn/kiem-tra-sao-ke",
      "https://give.vn/nghi-dinh-93",
      "https://give.vn/huong-dan",
      "https://give.vn/huong-dan/goi-von-cong-dong",
      "https://give.vn/huong-dan/nguoi-ung-ho-goi-von",
      "https://give.vn/huong-dan/kiem-tra-tu-thien",
      "https://give.vn/huong-dan/gay-quy-nghi-dinh-93",
      "https://give.vn/huong-dan/sao-ke-cong-khai",
      "https://give.vn/huong-dan/tai-tro-doi-ung-csr",
      "https://give.vn/huong-dan/ung-ho-an-toan",
      "https://give.vn/huong-dan/tao-chien-dich-minh-bach",
      "https://give.vn/huong-dan/lap-du-toan-giai-ngan",
      "https://give.vn/huong-dan/tao-poster-vietqr",
      "https://give.vn/kiem-tra",
      "https://give.vn/du-toan",
      "https://give.vn/du-toan-goi-von",
      "https://give.vn/de-xuat-csr",
      "https://give.vn/tro-ly",
      "https://give.vn/tao-poster-qr",
      "https://give.vn/gioi-thieu",
      "https://give.vn/lien-he",
      "https://give.vn/dieu-khoan",
      "https://give.vn/bao-mat",
      "https://give.vn/chien-dich/chien-dich-1",
      "https://give.vn/chien-dich/chien-dich-1/cap-nhat",
      "https://give.vn/chien-dich/chien-dich-1/sao-ke",
      "https://give.vn/chien-dich/chien-dich-1/bao-cao",
    ])
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })
})
