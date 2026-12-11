import { beforeEach, describe, expect, it, vi } from "vitest"

import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const CAMP_ID = "22222222-2222-4222-8222-222222222222"
const MATCH_ID = "33333333-3333-4333-8333-333333333333"
const TX_ID = "44444444-4444-4444-8444-444444444444"

const state = vi.hoisted(() => ({
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  } as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  asHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  asCalls: [] as Call[],
  serviceCalls: [] as Call[],
  revalidated: [] as [string, string?][],
}))

vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) => state.revalidated.push([path, type]),
}))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.asHandler(call), state.asCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { reconcileSponsorMatch, updateSponsorMatchStatus, upsertSponsorMatch } = await import("./actions")

function formOf(entries: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) fd.set(k, v)
  return fd
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.asCalls.length = 0
  state.serviceCalls.length = 0
  state.revalidated.length = 0
  state.asHandler = (call) => (call.target === "rpc:is_admin" ? { data: true } : undefined)
  state.serviceHandler = () => ({ data: MATCH_ID })
})

describe("admin/matches server actions (DOS/Give#491)", () => {
  describe("RBAC & session enforcement before dbService", () => {
    it("blocks signed-out, non-finance, and expired-JWT callers BEFORE input validation or dbService even on malformed payloads", async () => {
      const malformedForm = new FormData()

      state.session = null
      expect(await upsertSponsorMatch(null, malformedForm)).toEqual({
        ok: false,
        message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
      })
      expect(await updateSponsorMatchStatus("not-a-uuid", null, malformedForm)).toEqual({
        ok: false,
        message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
      })
      expect(await reconcileSponsorMatch("not-a-uuid", null, malformedForm)).toEqual({
        ok: false,
        message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
      })
      expect(state.asCalls).toHaveLength(0)
      expect(state.serviceCalls).toHaveLength(0)

      state.session = { user: { id: FINANCE_ID, email: "mod@dos.me", name: "Mod" }, accessToken: "mod-jwt" }
      state.asHandler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)
      const nonFinanceUpsert = await upsertSponsorMatch(null, malformedForm)
      const nonFinanceStatus = await updateSponsorMatchStatus("not-a-uuid", null, malformedForm)
      const nonFinanceReconcile = await reconcileSponsorMatch("not-a-uuid", null, malformedForm)
      expect(nonFinanceUpsert?.ok).toBe(false)
      expect(nonFinanceUpsert?.message).toContain("nhân viên tài chính")
      expect(nonFinanceStatus?.message).toContain("nhân viên tài chính")
      expect(nonFinanceReconcile?.message).toContain("nhân viên tài chính")
      expect(op(state.asCalls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
      expect(state.serviceCalls).toHaveLength(0)

      state.asHandler = (call) =>
        call.target === "rpc:is_admin" ? { error: { code: "PGRST303", message: "JWT expired" } } : undefined
      const expired = await updateSponsorMatchStatus("not-a-uuid", null, malformedForm)
      expect(expired).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
      expect(state.serviceCalls).toHaveLength(0)
    })
  })

  describe("upsertSponsorMatch", () => {
    it("creates a match with Vietnam start/end boundaries and revalidates paths", async () => {
      const result = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          campaign_slug: "hoc-bong-vung-cao",
          sponsor_name: "Công ty Ánh Dương",
          sponsor_tagline: "Nhân đôi yêu thương",
          sponsor_website_url: "https://anhduong.example.vn",
          sponsor_logo_url: "https://anhduong.example.vn/logo.png",
          match_cap_vnd: "50.000.000",
          starts_at: "2026-12-10",
          ends_at: "2026-12-31",
          status: "active",
        })
      )

      expect(result?.ok).toBe(true)
      expect(state.serviceCalls).toHaveLength(1)
      expect(state.serviceCalls[0]?.target).toBe("rpc:admin_upsert_sponsor_match")
      expect(op(state.serviceCalls[0], "args")).toEqual([
        {
          p_match_id: null,
          p_campaign_id: CAMP_ID,
          p_sponsor_name: "Công ty Ánh Dương",
          p_sponsor_tagline: "Nhân đôi yêu thương",
          p_sponsor_website_url: "https://anhduong.example.vn",
          p_sponsor_logo_url: "https://anhduong.example.vn/logo.png",
          p_match_cap_vnd: 50_000_000,
          p_starts_at: "2026-12-09T17:00:00.000Z",
          p_ends_at: "2026-12-31T16:59:59.000Z",
          p_status: "active",
          p_actor_id: FINANCE_ID,
        },
      ])
      expect(state.revalidated).toEqual([
        ["/admin/matches", undefined],
        ["/admin/unmatched", undefined],
        ["/chien-dich/hoc-bong-vung-cao", undefined],
        ["/chien-dich/hoc-bong-vung-cao/sao-ke", undefined],
        ["/chien-dich/hoc-bong-vung-cao/bao-cao", undefined],
      ])
    })

    it("rejects invalid inputs before calling DB and maps DB uniqueness/four-eyes errors cleanly", async () => {
      const badCap = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          match_cap_vnd: "50000",
          starts_at: "2026-12-10",
          status: "active",
        })
      )
      expect(badCap?.ok).toBe(false)
      expect(badCap?.message).toContain("100.000")

      const overCap = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          match_cap_vnd: "10000000000000",
          starts_at: "2026-12-10",
          status: "active",
        })
      )
      expect(overCap?.ok).toBe(false)
      expect(overCap?.message).toContain("9.999.999.999.999")

      const svgLogo = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          sponsor_logo_url: "https://example.vn/brand.svg",
          match_cap_vnd: "500000",
          starts_at: "2026-12-10",
          status: "active",
        })
      )
      expect(svgLogo?.ok).toBe(false)
      expect(svgLogo?.message).toContain("SVG")

      const ssrfWebsite = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          sponsor_website_url: "https://169.254.169.254/latest",
          match_cap_vnd: "500000",
          starts_at: "2026-12-10",
          status: "active",
        })
      )
      expect(ssrfWebsite?.ok).toBe(false)

      const badWindow = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          match_cap_vnd: "500000",
          starts_at: "2026-12-10T10:00",
          ends_at: "2026-12-10T09:00",
          status: "active",
        })
      )
      expect(badWindow?.ok).toBe(false)
      expect(badWindow?.message).toContain("sau thời gian bắt đầu")

      const manualFulfilled = await upsertSponsorMatch(
        null,
        formOf({
          match_id: MATCH_ID,
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          match_cap_vnd: "500000",
          starts_at: "2026-12-10",
          status: "fulfilled",
        })
      )
      expect(manualFulfilled?.ok).toBe(false)
      expect(manualFulfilled?.message).toContain("Đối soát chuyển khoản")
      expect(state.serviceCalls).toHaveLength(0)

      state.serviceHandler = () => ({
        error: {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "campaign_sponsor_matches_one_open_per_campaign_idx"',
        },
      })
      const dup = await upsertSponsorMatch(
        null,
        formOf({
          campaign_id: CAMP_ID,
          sponsor_name: "Công ty A",
          match_cap_vnd: "500000",
          starts_at: "2026-12-10",
          status: "draft",
        })
      )
      expect(dup?.ok).toBe(false)
      expect(dup?.message).toContain("đợt tài trợ đối ứng đang mở")
    })
  })

  describe("updateSponsorMatchStatus", () => {
    it("rejects fulfilled status, calls admin_set_sponsor_match_status, and maps GIVE_SELF_REVIEW", async () => {
      const manualFulfilled = await updateSponsorMatchStatus(MATCH_ID, null, formOf({ status: "fulfilled" }))
      expect(manualFulfilled?.ok).toBe(false)
      expect(manualFulfilled?.message).toContain("Đối soát chuyển khoản")
      expect(state.serviceCalls).toHaveLength(0)

      state.serviceHandler = () => ({ data: null })
      const ok = await updateSponsorMatchStatus(
        MATCH_ID,
        null,
        formOf({
          status: "closed_pending_transfer",
          reason: "Hết thời gian đối ứng",
          campaign_slug: "nuoc-sach",
        })
      )
      expect(ok?.ok).toBe(true)
      expect(ok?.message).toContain("Chờ chuyển khoản")
      expect(state.serviceCalls[0]?.target).toBe("rpc:admin_set_sponsor_match_status")
      expect(op(state.serviceCalls[0], "args")).toEqual([
        {
          p_match_id: MATCH_ID,
          p_status: "closed_pending_transfer",
          p_actor_id: FINANCE_ID,
          p_reason: "Hết thời gian đối ứng",
        },
      ])

      state.serviceHandler = () => ({ error: { code: "42501", message: "GIVE_SELF_REVIEW" } })
      const selfReview = await updateSponsorMatchStatus(MATCH_ID, null, formOf({ status: "paused" }))
      expect(selfReview?.ok).toBe(false)
      expect(selfReview?.message).toContain("người tổ chức chiến dịch này")
    })
  })

  describe("reconcileSponsorMatch", () => {
    it("calls reconcile_sponsor_match_transfer, reports verified amount, and revalidates campaign & unmatched paths", async () => {
      state.serviceHandler = () => ({
        data: [
          {
            match_id: MATCH_ID,
            bank_transaction_id: TX_ID,
            verified_amount_vnd: 45_000_000,
            eligible_at_fulfillment_vnd: 60_000_000,
          },
        ],
      })

      const res = await reconcileSponsorMatch(
        MATCH_ID,
        null,
        formOf({
          bank_transaction_id: TX_ID,
          note: "Đã đối chiếu UNC #2026-889",
          campaign_slug: "hoc-bong-vung-cao",
        })
      )

      expect(res?.ok).toBe(true)
      expect(res?.message).toContain("45.000.000")
      expect(state.serviceCalls[0]?.target).toBe("rpc:reconcile_sponsor_match_transfer")
      expect(op(state.serviceCalls[0], "args")).toEqual([
        {
          p_match_id: MATCH_ID,
          p_bank_transaction_id: TX_ID,
          p_actor_id: FINANCE_ID,
          p_note: "Đã đối chiếu UNC #2026-889",
        },
      ])
      expect(state.revalidated).toEqual([
        ["/admin/matches", undefined],
        ["/admin/unmatched", undefined],
        ["/chien-dich/hoc-bong-vung-cao", undefined],
        ["/chien-dich/hoc-bong-vung-cao/sao-ke", undefined],
        ["/chien-dich/hoc-bong-vung-cao/bao-cao", undefined],
      ])
    })

    it("rejects missing/invalid bank_transaction_id and maps GIVE_TRANSACTION_ALREADY_RECONCILED", async () => {
      const invalid = await reconcileSponsorMatch(MATCH_ID, null, formOf({ bank_transaction_id: "not-a-uuid" }))
      expect(invalid?.ok).toBe(false)
      expect(state.serviceCalls).toHaveLength(0)

      state.serviceHandler = () => ({
        error: { code: "23514", message: "GIVE_TRANSACTION_ALREADY_RECONCILED" },
      })
      const already = await reconcileSponsorMatch(MATCH_ID, null, formOf({ bank_transaction_id: TX_ID }))
      expect(already?.ok).toBe(false)
      expect(already?.message).toContain("đã được đối soát")
    })
  })
})
