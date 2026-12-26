import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  classifyLinkTarget,
  classifyPlatformFromHostname,
  detectLookalikeDomainBrand,
  detectSuspiciousTld,
  formatLinkPlatformLabelVi,
  isKnownUrlShortener,
  LINK_PLATFORM_LABELS_VI,
  LINK_PLATFORMS,
  MAX_LINK_URL_CHARS,
  normalizeDisplayHostname,
} from "./link-target"

describe("link-target client-safe boundary", () => {
  it("contains zero server-only, src/server/*, node:*, supabase, or ai imports", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "link-target.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|@\/server\/|@\/lib\/supabase|ai)["']/)
    expect(source).not.toMatch(/import\s+["']server-only["']/)
  })
})

describe("classifyLinkTarget — platform & Vietnamese labels", () => {
  it("provides a non-empty Vietnamese label for every LinkPlatform", () => {
    for (const platform of LINK_PLATFORMS) {
      expect(LINK_PLATFORM_LABELS_VI[platform].length).toBeGreaterThan(0)
      expect(formatLinkPlatformLabelVi(platform)).toBe(LINK_PLATFORM_LABELS_VI[platform])
    }
  })

  it.each([
    ["https://give.vn/chien-dich/xay-truong-ban-may", "give", "Give.vn", "give.vn", "xay-truong-ban-may", false],
    ["https://beta.give.vn/chien-dich/nuoc-sach-2026/", "give", "Give.vn", "beta.give.vn", "nuoc-sach-2026", false],
    ["https://www.facebook.com/groups/tuthien/posts/123", "facebook", "Facebook", "facebook.com", null, false],
    ["https://m.facebook.com/story.php?story_fbid=123", "facebook", "Facebook", "m.facebook.com", null, false],
    ["https://fb.watch/abc123/", "facebook", "Facebook", "fb.watch", null, true],
    ["https://www.threads.net/@quy_minh_hoa/post/ABC", "threads", "Threads", "threads.net", null, false],
    ["https://www.threads.com/@quy_minh_hoa/post/ABC", "threads", "Threads", "threads.com", null, false],
    ["https://x.com/givevn/status/1234567890", "x", "X (Twitter)", "x.com", null, false],
    ["https://twitter.com/givevn/status/1234567890", "x", "X (Twitter)", "twitter.com", null, false],
    ["https://www.tiktok.com/@user/video/7123456789", "tiktok", "TikTok", "tiktok.com", null, false],
    ["https://vt.tiktok.com/ZSNabc123/", "tiktok", "TikTok", "vt.tiktok.com", null, true],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "YouTube", "youtube.com", null, false],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube", "YouTube", "youtu.be", null, false],
    ["https://t.me/tuthien_channel/42", "telegram", "Telegram", "t.me", null, false],
    ["https://zalo.me/0900000000", "zalo", "Zalo", "zalo.me", null, false],
    ["https://bit.ly/charity-2026", "shortener", "Link rút gọn", "bit.ly", null, true],
    ["https://tinyurl.com/abc123", "shortener", "Link rút gọn", "tinyurl.com", null, true],
    ["https://s.net.vn/abc", "shortener", "Link rút gọn", "s.net.vn", null, true],
    ["https://rebrand.ly/donate", "shortener", "Link rút gọn", "rebrand.ly", null, true],
    ["https://t.co/xyz123", "shortener", "Link rút gọn", "t.co", null, true],
    ["https://cutt.ly/abc", "shortener", "Link rút gọn", "cutt.ly", null, true],
    ["https://rb.gy/abc", "shortener", "Link rút gọn", "rb.gy", null, true],
    ["https://shorturl.at/abc", "shortener", "Link rút gọn", "shorturl.at", null, true],
    ["https://www.vnexpress.net/thoi-su/bai-viet-123.html", "website", "Trang web", "vnexpress.net", null, false],
  ] as const)(
    "classifies %s as platform=%s (%s), displayHost=%s, slug=%s, shortener=%s",
    (rawUrl, expectedPlatform, expectedLabel, expectedDisplayHost, expectedSlug, expectedShortener) => {
      const info = classifyLinkTarget(rawUrl)
      expect(info).not.toBeNull()
      expect(info?.platform).toBe(expectedPlatform)
      expect(info?.platformLabelVi).toBe(expectedLabel)
      expect(info?.displayHostname).toBe(expectedDisplayHost)
      expect(info?.giveCampaignSlug).toBe(expectedSlug)
      expect(info?.isShortener).toBe(expectedShortener)
      expect(info?.isHttps).toBe(true)
      expect(info?.isNonHttps).toBe(false)
    }
  )

  it("marks Facebook and Threads as mayRequireLoginWall and leaves other platforms false", () => {
    expect(classifyLinkTarget("https://www.facebook.com/post/1")?.mayRequireLoginWall).toBe(true)
    expect(classifyLinkTarget("https://www.threads.net/@u/post/1")?.mayRequireLoginWall).toBe(true)
    expect(classifyLinkTarget("https://www.threads.com/@u/post/1")?.mayRequireLoginWall).toBe(true)
    expect(classifyLinkTarget("https://x.com/u/status/1")?.mayRequireLoginWall).toBe(false)
    expect(classifyLinkTarget("https://example.com/campaign")?.mayRequireLoginWall).toBe(false)
  })

  it("flags non-HTTPS http:// URLs", () => {
    const info = classifyLinkTarget("http://example.com/donate")
    expect(info).not.toBeNull()
    expect(info?.protocol).toBe("http:")
    expect(info?.isHttps).toBe(false)
    expect(info?.isNonHttps).toBe(true)
  })

  it("normalizes trailing dots and leading www. cleanly", () => {
    expect(normalizeDisplayHostname("WWW.Example.COM.")).toBe("example.com")
    expect(normalizeDisplayHostname("m.facebook.com.")).toBe("m.facebook.com")
    expect(classifyPlatformFromHostname("WWW.TIKTOK.COM.")).toBe("tiktok")
    expect(isKnownUrlShortener("www.bit.ly")).toBe(true)
    expect(isKnownUrlShortener("vt.tiktok.com")).toBe(true)
    expect(isKnownUrlShortener("fb.watch")).toBe(true)
  })

  it("rejects non-http(s) schemes, embedded credentials, IP literals, single-label hosts, control chars, and oversized URLs", () => {
    for (const invalid of [
      "",
      "   ",
      "not a url",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "https://user:pass@example.com/donate",
      "https://user@example.com/donate",
      "https://@example.com/donate",
      "http://127.0.0.1/admin",
      "http://[::1]/admin",
      "http://localhost/test",
      "http://intranet/campaign",
      "https://example.com/\nnewline",
      `https://example.com/${"a".repeat(MAX_LINK_URL_CHARS)}`,
    ]) {
      expect(classifyLinkTarget(invalid), invalid).toBeNull()
    }
  })

  it("does not extract opengraph-image as a Give campaign slug", () => {
    expect(classifyLinkTarget("https://give.vn/chien-dich/opengraph-image")?.giveCampaignSlug).toBeNull()
  })
})

describe("lookalike domains and suspicious TLDs", () => {
  it("flags typosquatting/lookalike charity, Give, and VN bank domains", () => {
    for (const [host, expectedBrand] of [
      ["give-vn.com", "Give.vn"],
      ["givevn.org", "Give.vn"],
      ["give.vn.attacker.com", "Give.vn"],
      ["give.vn-donate.com", "Give.vn"],
      ["give.xyz", "Give.vn"],
      ["www.give.xyz", "Give.vn"],
      ["donate.give.com.vn", "Give.vn"],
      ["mttq-cuutro.com", "Mặt trận Tổ quốc Việt Nam (MTTQ)"],
      ["mattran-vn.org", "Mặt trận Tổ quốc Việt Nam (MTTQ)"],
      ["mattran-cuutro.org", "Mặt trận Tổ quốc Việt Nam (MTTQ)"],
      ["chuthapdo-tuthien.net", "Hội Chữ thập đỏ Việt Nam"],
      ["vietcombank-support.xyz", "Vietcombank"],
      ["vietcombank247.com", "Vietcombank"],
      ["vietcombank.com.vn.verify.top", "Vietcombank"],
      ["mbbank-tuthien.click", "MBBank"],
      ["techcombank-verify.com", "Techcombank"],
      ["techcombankonline.com", "Techcombank"],
      ["bidv-smartbanking.top", "BIDV"],
      ["secure-bidv.com", "BIDV"],
      ["napas.com.vn.attacker.com", "NAPAS"],
      ["napas247.com", "NAPAS"],
      ["momo-tuthien.xyz", "MoMo"],
      ["momo.vn.attacker.com", "MoMo"],
      ["momo.vn-verify.com", "MoMo"],
      ["zalopayvn.com", "ZaloPay"],
    ] as const) {
      const detected = detectLookalikeDomainBrand(host)
      expect(detected, host).toBe(expectedBrand)
      const info = classifyLinkTarget(`https://${host}/donate`)
      expect(info?.isLookalikeDomain, host).toBe(true)
      expect(info?.lookalikeBrand, host).toBe(expectedBrand)
    }
  })

  it("NEVER false-positives on official domains, .gov.vn, or unrelated legitimate domains", () => {
    for (const safeHost of [
      "give.vn",
      "beta.give.vn",
      "mattran.org.vn",
      "www.mattran.org.vn",
      "redcross.org.vn",
      "hanoi.gov.vn",
      "vietcombank.com.vn",
      "vcbdigibank.vietcombank.com.vn",
      "mbbank.com.vn",
      "techcombank.com",
      "techcombank.com.vn",
      "bidv.com.vn",
      "vietinbank.vn",
      "vietinbank.com.vn",
      "agribank.com.vn",
      "vpbank.com.vn",
      "vpbanks.com.vn",
      "lpbank.com.vn",
      "lienvietpostbank.com.vn",
      "napas.com.vn",
      "momo.vn",
      "zalopay.vn",
      "forgive.org",
      "thanksgiving.com",
      "vnexpress.net",
      "facebook.com",
    ]) {
      expect(detectLookalikeDomainBrand(safeHost), safeHost).toBeNull()
    }
  })

  it("flags suspicious TLDs (.xyz, .top, .click, .tk, .ml, .cf, .gq)", () => {
    for (const tld of ["xyz", "top", "click", "tk", "ml", "cf", "gq"]) {
      expect(detectSuspiciousTld(`charity-donate.${tld}`)).toBe(tld)
      const info = classifyLinkTarget(`https://charity-donate.${tld}/post`)
      expect(info?.hasSuspiciousTld).toBe(true)
      expect(info?.suspiciousTld).toBe(tld)
    }
    expect(detectSuspiciousTld("example.org")).toBeNull()
    expect(detectSuspiciousTld("give.vn")).toBeNull()
  })
})
