// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildGaInitScript,
  buildGaPageViewPayload,
  buildGaScriptSrc,
  GA_SUPPRESSED_PATH_PREFIXES,
  isGaProductionEnvironment,
  isGaSuppressedPathname,
  normalizeGaPathname,
  parseGaMeasurementId,
  recordGaPageView,
  resolveGaMeasurementId,
} from "./ga4"

afterEach(() => {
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
      expect(GA_SUPPRESSED_PATH_PREFIXES).toEqual(["/embed", "/donations", "/invites", "/auth", "/admin", "/me"])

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
})
