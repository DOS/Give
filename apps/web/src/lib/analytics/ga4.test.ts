// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildGaInitScript,
  buildGaPageViewPayload,
  buildGaScriptSrc,
  GA_PUBLIC_EVENT_NAMES,
  GA_SUPPRESSED_PATH_PREFIXES,
  isGaProductionEnvironment,
  isGaSuppressedPathname,
  isValidGaPublicBankCode,
  normalizeGaPathname,
  parseGaMeasurementId,
  recordGaPageView,
  recordGaPublicEvent,
  resolveGaMeasurementId,
  sanitizeGaPublicEventPayload,
} from "./ga4"

afterEach(() => {
  window.location.href = "https://give.vn/"
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
})

describe("GA4 pure helpers (DOS/Give#744)", () => {
  describe("parseGaMeasurementId", () => {
    it("accepts strictly valid uppercase G-[A-Z0-9]{6,20} IDs and trims surrounding whitespace", () => {
      expect(parseGaMeasurementId("G-123456")).toBe("G-123456")
      expect(parseGaMeasurementId("G-GIVEVN2026")).toBe("G-GIVEVN2026")
      expect(parseGaMeasurementId("  G-ABC123DEF456  ")).toBe("G-ABC123DEF456")
      expect(parseGaMeasurementId(`G-${"A".repeat(20)}`)).toBe(`G-${"A".repeat(20)}`)
    })

    it("rejects unset, empty, lowercase, non-GA4 prefixes, out-of-range lengths, and injection strings", () => {
      expect(parseGaMeasurementId(undefined)).toBeNull()
      expect(parseGaMeasurementId(null)).toBeNull()
      expect(parseGaMeasurementId("")).toBeNull()
      expect(parseGaMeasurementId("   ")).toBeNull()
      expect(parseGaMeasurementId("G-12345")).toBeNull()
      expect(parseGaMeasurementId(`G-${"A".repeat(21)}`)).toBeNull()
      expect(parseGaMeasurementId("g-12345678")).toBeNull()
      expect(parseGaMeasurementId("G-abc12345")).toBeNull()
      expect(parseGaMeasurementId("UA-12345678-1")).toBeNull()
      expect(parseGaMeasurementId("GTM-ABC1234")).toBeNull()
      expect(parseGaMeasurementId("G-123456';alert(1)//")).toBeNull()
      expect(parseGaMeasurementId("G-123456</script>")).toBeNull()
      expect(parseGaMeasurementId("G-123456-78")).toBeNull()
    })
  })

  describe("isGaProductionEnvironment & resolveGaMeasurementId", () => {
    it("activates ONLY when VERCEL_ENV is production or when VERCEL_ENV is unset and NODE_ENV is production", () => {
      expect(isGaProductionEnvironment({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBe(true)
      expect(isGaProductionEnvironment({ VERCEL_ENV: " PRODUCTION ", NODE_ENV: "production" })).toBe(true)
      expect(isGaProductionEnvironment({ VERCEL_ENV: undefined, NODE_ENV: "production" })).toBe(true)
      expect(isGaProductionEnvironment({ VERCEL_ENV: "", NODE_ENV: "production" })).toBe(true)

      // Vercel Preview (beta.give.vn) sets NODE_ENV=production and VERCEL_ENV=preview -> MUST be false.
      expect(isGaProductionEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe(false)
      expect(isGaProductionEnvironment({ VERCEL_ENV: "development", NODE_ENV: "production" })).toBe(false)
      expect(isGaProductionEnvironment({ VERCEL_ENV: "development", NODE_ENV: "development" })).toBe(false)
      expect(isGaProductionEnvironment({ VERCEL_ENV: undefined, NODE_ENV: "development" })).toBe(false)
      expect(isGaProductionEnvironment({ VERCEL_ENV: undefined, NODE_ENV: "test" })).toBe(false)
      expect(isGaProductionEnvironment({})).toBe(false)
    })

    it("resolves Measurement ID only when both environment gate and ID format pass", () => {
      expect(
        resolveGaMeasurementId({
          NEXT_PUBLIC_GA_MEASUREMENT_ID: " G-GIVEVN2026 ",
          VERCEL_ENV: "production",
          NODE_ENV: "production",
        })
      ).toBe("G-GIVEVN2026")

      expect(
        resolveGaMeasurementId({
          NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-GIVEVN2026",
          VERCEL_ENV: "preview",
          NODE_ENV: "production",
        })
      ).toBeNull()

      expect(
        resolveGaMeasurementId({
          NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-GIVEVN2026",
          VERCEL_ENV: undefined,
          NODE_ENV: "development",
        })
      ).toBeNull()

      expect(
        resolveGaMeasurementId({
          NEXT_PUBLIC_GA_MEASUREMENT_ID: "",
          VERCEL_ENV: "production",
          NODE_ENV: "production",
        })
      ).toBeNull()

      expect(
        resolveGaMeasurementId({
          NEXT_PUBLIC_GA_MEASUREMENT_ID: "invalid-id",
          VERCEL_ENV: "production",
          NODE_ENV: "production",
        })
      ).toBeNull()
    })
  })

  describe("normalizeGaPathname & isGaSuppressedPathname", () => {
    it("normalizes pathnames by stripping query/hash, collapsing slashes, and trimming trailing slashes", () => {
      expect(normalizeGaPathname("/")).toBe("/")
      expect(normalizeGaPathname("///")).toBe("/")
      expect(normalizeGaPathname("/chien-dich/xay-truong/?ref=ab12#donate")).toBe("/chien-dich/xay-truong")
      expect(normalizeGaPathname("//donations//GIV-12345/?token=secret")).toBe("/donations/GIV-12345")
      expect(normalizeGaPathname("minh-bach/")).toBe("/minh-bach")
      expect(normalizeGaPathname(null)).toBeNull()
      expect(normalizeGaPathname(undefined)).toBeNull()
      expect(normalizeGaPathname("")).toBeNull()
      expect(normalizeGaPathname("?only=query")).toBeNull()
    })

    it("suppresses empty paths and all sensitive or embed prefixes", () => {
      expect(GA_SUPPRESSED_PATH_PREFIXES).toEqual([
        "/embed",
        "/donations",
        "/invites",
        "/auth",
        "/admin",
        "/quan-ly",
        "/me",
      ])

      expect(isGaSuppressedPathname(null)).toBe(true)
      expect(isGaSuppressedPathname(undefined)).toBe(true)
      expect(isGaSuppressedPathname("")).toBe(true)

      for (const prefix of GA_SUPPRESSED_PATH_PREFIXES) {
        expect(isGaSuppressedPathname(prefix)).toBe(true)
        expect(isGaSuppressedPathname(`${prefix}/`)).toBe(true)
        expect(isGaSuppressedPathname(`${prefix}/sub-path/123`)).toBe(true)
        expect(isGaSuppressedPathname(`${prefix.toUpperCase()}/SubPath?code=secret#hash`)).toBe(true)
        expect(isGaSuppressedPathname(`/${prefix}/sub-path`)).toBe(true)
      }
    })

    it("allows public marketing, campaign, transparency, legal, and public media routes", () => {
      for (const publicPath of [
        "/",
        "/chien-dich",
        "/chien-dich/xay-truong-vung-cao",
        "/chien-dich/xay-truong-vung-cao/sao-ke",
        "/chien-dich/xay-truong-vung-cao/bao-cao",
        "/danh-muc/giao-duc",
        "/to-chuc",
        "/u/quy-hy-vong",
        "/minh-bach",
        "/kiem-tra-sao-ke",
        "/nghi-dinh-93",
        "/bao-mat",
        "/dieu-khoan",
        "/gioi-thieu",
        "/lien-he",
        "/media/public/campaigns/123/cover.webp",
      ]) {
        expect(isGaSuppressedPathname(publicPath), `Expected ${publicPath} not to be suppressed`).toBe(false)
      }
    })
  })

  describe("buildGaScriptSrc & buildGaInitScript", () => {
    it("builds safe script src and privacy-hardened gtag config for valid Measurement IDs", () => {
      expect(buildGaScriptSrc("G-GIVEVN2026")).toBe("https://www.googletagmanager.com/gtag/js?id=G-GIVEVN2026")

      const initScript = buildGaInitScript("G-GIVEVN2026")
      expect(initScript).toContain("window.dataLayer = window.dataLayer || [];")
      expect(initScript).toContain("function gtag(){window.dataLayer.push(arguments);}")
      expect(initScript).toContain('gtag("js", new Date());')
      expect(initScript).toContain(
        'gtag("config", "G-GIVEVN2026", { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false, send_page_view: false });'
      )
    })

    it("returns null / empty string for invalid or untrusted Measurement IDs", () => {
      expect(buildGaScriptSrc("")).toBeNull()
      expect(buildGaScriptSrc("G-123456';alert(1)//")).toBeNull()
      expect(buildGaInitScript("")).toBe("")
      expect(buildGaInitScript("G-123456';alert(1)//")).toBe("")
    })
  })

  describe("buildGaPageViewPayload & recordGaPageView", () => {
    it("builds a query-stripped page_view payload for public paths and blocks suppressed paths", () => {
      expect(
        buildGaPageViewPayload("G-GIVEVN2026", "/chien-dich/xay-truong?token=secret#section", "https://give.vn/")
      ).toEqual({
        page_path: "/chien-dich/xay-truong",
        page_location: "https://give.vn/chien-dich/xay-truong",
        send_to: "G-GIVEVN2026",
      })

      expect(buildGaPageViewPayload("G-GIVEVN2026", "/donations/GIV-SECRET", "https://give.vn")).toBeNull()
      expect(buildGaPageViewPayload("G-GIVEVN2026", "/invites/INV-SECRET", "https://give.vn")).toBeNull()
      expect(buildGaPageViewPayload("G-GIVEVN2026", "/quan-ly/chien-dich", "https://give.vn")).toBeNull()
      expect(buildGaPageViewPayload("G-GIVEVN2026", "/me/campaigns", "https://give.vn")).toBeNull()
      expect(buildGaPageViewPayload("invalid", "/chien-dich", "https://give.vn")).toBeNull()
    })

    it("dispatches page_view via window.gtag or queues in window.dataLayer only for allowed routes", () => {
      const gtagSpy = vi.fn()
      window.gtag = gtagSpy

      expect(recordGaPageView("G-GIVEVN2026", "/minh-bach?secret=123", "https://give.vn")).toBe(true)
      expect(gtagSpy).toHaveBeenCalledTimes(1)
      expect(gtagSpy).toHaveBeenCalledWith("event", "page_view", {
        page_path: "/minh-bach",
        page_location: "https://give.vn/minh-bach",
        send_to: "G-GIVEVN2026",
      })

      // Suppressed route never calls gtag.
      expect(recordGaPageView("G-GIVEVN2026", "/donations/GIV-999999", "https://give.vn")).toBe(false)
      expect(gtagSpy).toHaveBeenCalledTimes(1)

      // When window.gtag is not defined yet, queues in window.dataLayer.
      Reflect.deleteProperty(window, "gtag")
      expect(recordGaPageView("G-GIVEVN2026", "/bao-mat", "https://give.vn")).toBe(true)
      expect(window.dataLayer).toEqual([
        [
          "event",
          "page_view",
          {
            page_path: "/bao-mat",
            page_location: "https://give.vn/bao-mat",
            send_to: "G-GIVEVN2026",
          },
        ],
      ])
    })
  })

  describe("Decree 13 allowlisted public events: sanitizeGaPublicEventPayload & recordGaPublicEvent (DOS/Give#769)", () => {
    it("exports the exact 6 allowlisted public event names", () => {
      expect(GA_PUBLIC_EVENT_NAMES).toEqual([
        "share_click",
        "report_print_click",
        "explore_filter_apply",
        "statement_checker_sample",
        "statement_checker_file",
        "statement_ai_summary_click",
      ])
    })

    it("validates short uppercase bank codes and rejects phone numbers, CCCD, account numbers, amounts, filenames, URLs, and emails", () => {
      for (const valid of ["MB", "VCB", "BIDV", "ACB", "TCB", "VPBANK", "VIETINBANK", "TECHCOMBANK_BIZ", "BANK-01"]) {
        expect(isValidGaPublicBankCode(valid), valid).toBe(true)
      }
      expect(isValidGaPublicBankCode("  MB  ")).toBe(true)

      for (const invalid of [
        "",
        "A",
        "mb",
        "Vcb",
        "A".repeat(21),
        "0912345678",
        "079123456789",
        "19034567890123",
        "VCB0912345678",
        "500000",
        "100",
        "---",
        "___",
        "saoke.pdf",
        "https://give.vn",
        "donor@give.vn",
        null,
        undefined,
        970422,
      ]) {
        expect(isValidGaPublicBankCode(invalid), String(invalid)).toBe(false)
      }
    })

    it("accepts every valid allowlisted event payload and strips any unknown PII-bearing keys", () => {
      const gtagSpy = vi.fn()
      window.gtag = gtagSpy
      window.location.href = "https://give.vn/chien-dich"

      // 1. share_click
      expect(
        recordGaPublicEvent("share_click", {
          channel: "zalo",
          surface: "campaign",
          ...({
            url: "https://give.vn/chien-dich/secret",
            title: "Nguyễn Văn A 0912345678",
            email: "donor@give.vn",
          } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "share_click", {
        channel: "zalo",
        surface: "campaign",
      })

      expect(
        sanitizeGaPublicEventPayload("share_click", {
          channel: "copy",
          surface: "organizer_profile",
        })
      ).toEqual({
        channel: "copy",
        surface: "organizer_profile",
      })

      for (const channel of ["telegram", "threads", "linkedin"] as const) {
        expect(sanitizeGaPublicEventPayload("share_click", { channel, surface: "campaign" })).toEqual({
          channel,
          surface: "campaign",
        })
      }

      // Invalid optional surface is dropped rather than forwarded.
      expect(
        sanitizeGaPublicEventPayload("share_click", {
          channel: "copy",
          surface: "https://give.vn/secret" as never,
        })
      ).toEqual({ channel: "copy" })

      // 2. report_print_click
      expect(
        recordGaPublicEvent("report_print_click", {
          doc_type: "decree93_report",
          ...({ slug: "xay-truong", amount: 50000000 } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "report_print_click", {
        doc_type: "decree93_report",
      })

      // 3. explore_filter_apply (NEVER forwards raw q or category text)
      expect(
        recordGaPublicEvent("explore_filter_apply", {
          campaign_type: "charity",
          status: "live",
          sort: "recent_statement",
          has_search_query: true,
          has_category: false,
          ...({ q: "Nguyễn Văn A 0912345678", category: "y-te" } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "explore_filter_apply", {
        campaign_type: "charity",
        status: "live",
        sort: "recent_statement",
        has_search_query: true,
        has_category: false,
      })

      // 4. statement_checker_sample
      expect(
        recordGaPublicEvent("statement_checker_sample", {
          bank_code: "  VCB  ",
          ...({ account_number: "19034567890123" } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_checker_sample", {
        bank_code: "VCB",
      })

      // 5. statement_checker_file (NEVER forwards filename or file_size)
      expect(
        recordGaPublicEvent("statement_checker_file", {
          file_kind: "pdf",
          ...({
            filename: "sao-ke-nguyen-van-a-0912345678.pdf",
            file_size: 1048576,
            cccd: "079123456789",
          } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_checker_file", {
        file_kind: "pdf",
      })

      // 6. statement_ai_summary_click
      expect(
        recordGaPublicEvent("statement_ai_summary_click", {
          source: "local_file",
          ...({ rows: ["secret"] } as Record<string, unknown>),
        })
      ).toBe(true)
      expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_ai_summary_click", {
        source: "local_file",
      })

      expect(gtagSpy).toHaveBeenCalledTimes(6)
      const serializedCalls = JSON.stringify(gtagSpy.mock.calls)
      expect(serializedCalls).not.toContain("0912345678")
      expect(serializedCalls).not.toContain("079123456789")
      expect(serializedCalls).not.toContain("19034567890123")
      expect(serializedCalls).not.toContain("donor@give.vn")
      expect(serializedCalls).not.toContain("sao-ke-nguyen-van-a")
      expect(serializedCalls).not.toContain("50000000")
    })

    it("rejects unknown events, malformed bags, non-allowlisted enums, string search queries, and PII bank_code attempts", () => {
      const gtagSpy = vi.fn()
      window.gtag = gtagSpy
      window.location.href = "https://give.vn/"

      expect(recordGaPublicEvent("custom_leak" as never, { q: "secret" } as never)).toBe(false)
      expect(recordGaPublicEvent("share_click", null as never)).toBe(false)
      expect(recordGaPublicEvent("share_click", ["native"] as never)).toBe(false)
      expect(recordGaPublicEvent("share_click", { channel: "unknown_channel" as never })).toBe(false)
      expect(recordGaPublicEvent("report_print_click", { doc_type: "invoice" as never })).toBe(false)
      expect(
        recordGaPublicEvent("explore_filter_apply", {
          has_search_query: "trường học" as unknown as boolean,
          q: "trường học",
        } as never)
      ).toBe(false)
      expect(recordGaPublicEvent("explore_filter_apply", {})).toBe(false)
      expect(recordGaPublicEvent("statement_checker_sample", { bank_code: "mb" })).toBe(false)
      expect(recordGaPublicEvent("statement_checker_sample", { bank_code: "0912345678" })).toBe(false)
      expect(recordGaPublicEvent("statement_checker_file", { file_kind: "sao-ke.pdf" as never })).toBe(false)
      expect(recordGaPublicEvent("statement_ai_summary_click", { source: "upload" as never })).toBe(false)

      expect(gtagSpy).not.toHaveBeenCalled()
    })

    it("blocks all public events on /embed/*, /admin/*, /quan-ly/*, /me/*, /auth/*, /donations/*, and /invites/* routes", () => {
      const gtagSpy = vi.fn()
      window.gtag = gtagSpy

      for (const restrictedUrl of [
        "https://give.vn/embed/chien-dich/xay-truong",
        "https://give.vn/admin/campaigns",
        "https://give.vn/quan-ly/chien-dich",
        "https://give.vn/me/campaigns",
        "https://give.vn/auth/callback?code=secret",
        "https://give.vn/donations/GVA7K3M9P",
        "https://give.vn/invites/INV-SECRET-TOKEN",
      ]) {
        window.location.href = restrictedUrl
        expect(recordGaPublicEvent("share_click", { channel: "copy" }), restrictedUrl).toBe(false)
        expect(recordGaPublicEvent("report_print_click", { doc_type: "decree93_report" }), restrictedUrl).toBe(false)
        expect(recordGaPublicEvent("statement_checker_sample", { bank_code: "MB" }), restrictedUrl).toBe(false)
      }

      expect(gtagSpy).not.toHaveBeenCalled()
    })

    it("no-ops cleanly without touching dataLayer when window.gtag is absent and never throws when window.gtag throws", () => {
      window.location.href = "https://give.vn/kiem-tra-sao-ke"
      Reflect.deleteProperty(window, "gtag")
      Reflect.deleteProperty(window, "dataLayer")

      expect(recordGaPublicEvent("statement_checker_sample", { bank_code: "MB" })).toBe(false)
      expect(window.dataLayer).toBeUndefined()

      window.gtag = () => {
        throw new Error("Blocked by content blocker")
      }
      expect(() =>
        recordGaPublicEvent("share_click", { channel: "native", surface: "statement_checker" })
      ).not.toThrow()
      expect(recordGaPublicEvent("share_click", { channel: "native", surface: "statement_checker" })).toBe(false)
    })
  })
})
