import { describe, expect, it } from "vitest"

import { DASHBOARD_BASE, DASHBOARD_ROUTES, resolveLegacyMeRedirectPath } from "./dashboard-routes"

const CAMPAIGN_UUID = "11111111-1111-4111-8111-111111111111"
const BATCH_UUID = "22222222-2222-4222-8222-222222222222"

describe("resolveLegacyMeRedirectPath (DOS/Give#1006)", () => {
  it("exports canonical Vietnamese base and route constants", () => {
    expect(DASHBOARD_BASE).toBe("/quan-ly")
    expect(DASHBOARD_ROUTES.root).toBe("/quan-ly")
    expect(DASHBOARD_ROUTES.accounts).toBe("/quan-ly/tai-khoan")
    expect(DASHBOARD_ROUTES.campaigns).toBe("/quan-ly/chien-dich")
    expect(DASHBOARD_ROUTES.statements).toBe("/quan-ly/sao-ke")
    expect(DASHBOARD_ROUTES.contributions).toBe("/quan-ly/dong-gop")
    expect(DASHBOARD_ROUTES.pledges).toBe("/quan-ly/ung-ho")
    expect(DASHBOARD_ROUTES.plans).toBe("/quan-ly/dinh-ky")
    expect(DASHBOARD_ROUTES.following).toBe("/quan-ly/theo-doi")
    expect(DASHBOARD_ROUTES.notices).toBe("/quan-ly/thong-bao")
    expect(DASHBOARD_ROUTES.ambassadors).toBe("/quan-ly/dai-su")
  })

  it.each([
    ["/me", "/quan-ly"],
    ["/me/", "/quan-ly"],
    ["/me/accounts", "/quan-ly/tai-khoan"],
    ["/me/accounts/", "/quan-ly/tai-khoan"],
    ["/me/accounts/export", "/quan-ly/tai-khoan/export"],
    ["/me/accounts/export/", "/quan-ly/tai-khoan/export"],
    ["/me/ambassadors", "/quan-ly/dai-su"],
    ["/me/ambassadors/certificate", "/quan-ly/dai-su/chung-nhan"],
    ["/me/ambassadors/export", "/quan-ly/dai-su/export"],
    ["/me/campaigns", "/quan-ly/chien-dich"],
    ["/me/campaigns/", "/quan-ly/chien-dich"],
    ["/me/campaigns/export", "/quan-ly/chien-dich/export"],
    [`/me/campaigns/${CAMPAIGN_UUID}`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}`],
    [`/me/campaigns/${CAMPAIGN_UUID}/`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}`],
    [`/me/campaigns/${CAMPAIGN_UUID}/analytics/export`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/phan-tich/export`],
    [`/me/campaigns/${CAMPAIGN_UUID}/disbursements`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giai-ngan`],
    [`/me/campaigns/${CAMPAIGN_UUID}/disbursements/export`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giai-ngan/export`],
    [`/me/campaigns/${CAMPAIGN_UUID}/fulfillment`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giao-qua`],
    [`/me/campaigns/${CAMPAIGN_UUID}/fulfillment/export`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giao-qua/export`],
    [
      `/me/campaigns/${CAMPAIGN_UUID}/fulfillment/packing-slips`,
      `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giao-qua/phieu-dong-goi`,
    ],
    [`/me/campaigns/${CAMPAIGN_UUID}/fulfillment/survey`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/giao-qua/khao-sat`],
    [`/me/campaigns/${CAMPAIGN_UUID}/supporters`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/nguoi-ung-ho`],
    [`/me/campaigns/${CAMPAIGN_UUID}/supporters/export`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/nguoi-ung-ho/export`],
    [`/me/campaigns/${CAMPAIGN_UUID}/unmatched`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/chua-khop`],
    [`/me/campaigns/${CAMPAIGN_UUID}/unmatched/export`, `/quan-ly/chien-dich/${CAMPAIGN_UUID}/chua-khop/export`],
    ["/me/contributions", "/quan-ly/dong-gop"],
    ["/me/contributions/export", "/quan-ly/dong-gop/export"],
    ["/me/contributions/report", "/quan-ly/dong-gop/bao-cao"],
    ["/me/following", "/quan-ly/theo-doi"],
    ["/me/following/export", "/quan-ly/theo-doi/export"],
    ["/me/notices", "/quan-ly/thong-bao"],
    ["/me/notices/export", "/quan-ly/thong-bao/export"],
    ["/me/plans", "/quan-ly/dinh-ky"],
    ["/me/plans/export", "/quan-ly/dinh-ky/export"],
    ["/me/pledges", "/quan-ly/ung-ho"],
    ["/me/pledges/export", "/quan-ly/ung-ho/export"],
    ["/me/pledges/GVBK2345", "/quan-ly/ung-ho/GVBK2345"],
    ["/me/pledges/GVBK2345/", "/quan-ly/ung-ho/GVBK2345"],
    ["/me/statements", "/quan-ly/sao-ke"],
    [`/me/statements/${BATCH_UUID}`, `/quan-ly/sao-ke/${BATCH_UUID}`],
    [`/me/statements/${BATCH_UUID}/export`, `/quan-ly/sao-ke/${BATCH_UUID}/export`],
  ])("maps legacy %s → %s", (legacy, expected) => {
    expect(resolveLegacyMeRedirectPath(legacy)).toBe(expected)
  })

  it("ignores non-/me routes, /api/me/*, canonical /quan-ly/*, and unrelated /me* prefixes", () => {
    for (const untouched of [
      "/",
      "/quan-ly",
      "/quan-ly/chien-dich",
      "/api/me",
      "/api/me/statements/verify-receipt",
      "/media/public/campaigns/1/2.webp",
      "/menu",
      "/ME",
      "/ME/campaigns",
      "/Me/accounts",
      "/admin",
      "/chien-dich/test-slug",
    ]) {
      expect(resolveLegacyMeRedirectPath(untouched), untouched).toBeNull()
    }
  })

  it("returns null for unknown /me subpaths, prototype keys, traversal, and open-redirect payloads", () => {
    for (const bad of [
      "",
      "/me/unknown",
      "/me/opengraph-image",
      "/me/ledger.csv",
      "/me/bao-cao/export",
      `/me/campaigns/${CAMPAIGN_UUID}/opengraph-image`,
      `/me/campaigns/${CAMPAIGN_UUID}/analytics`,
      `/me/campaigns/${CAMPAIGN_UUID}/unknown`,
      `/me/campaigns/${CAMPAIGN_UUID}/fulfillment/unknown`,
      `/me/campaigns/${CAMPAIGN_UUID}/disbursements/export/extra`,
      "/me/campaigns/export/disbursements",
      "/me/statements/export/export",
      "/me/__proto__",
      "/me/constructor",
      "/me/toString",
      "/me/accounts/__proto__",
      "/me/accounts/constructor",
      `/me/campaigns/${CAMPAIGN_UUID}/__proto__`,
      `/me/campaigns/${CAMPAIGN_UUID}/constructor/export`,
      `/me/campaigns/${CAMPAIGN_UUID}/fulfillment/toString`,
      "/me//evil.example",
      "/me/campaigns//123",
      "/me/campaigns/..",
      "/me/campaigns/.",
      "/me/campaigns/../admin",
      "/me/campaigns/evil.example@foo",
      "/me/campaigns/https://evil.example",
      "/me/pledges/GVBK2345/extra",
      "/me/accounts\\evil",
      "/me/accounts?foo=bar",
      "/me/accounts#hash",
      "/me/accounts\u0000",
      `/me/campaigns/${"a".repeat(65)}`,
    ]) {
      expect(resolveLegacyMeRedirectPath(bad), bad).toBeNull()
    }
  })
})
