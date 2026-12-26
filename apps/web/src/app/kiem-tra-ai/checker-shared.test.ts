import { describe, expect, it } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningLinkInspectionSummary } from "@/lib/ai-screening/types"

import {
  buildSmartLinkPillMeta,
  detectSmartCheckerInput,
  formatPlainDisclaimerVi,
  formatPlainDisplayCopyVi,
  getLinkFallbackNotice,
} from "./checker-shared"

describe("formatPlainDisclaimerVi (DOS/Give#1140)", () => {
  it("falls back to SCREENING_DISCLAIMER_VI (rewritten to plain Vietnamese) when raw is undefined or blank", () => {
    const expected = SCREENING_DISCLAIMER_VI.replace(/dữ liệu đối chiếu DOSafe/gi, "dữ liệu cảnh báo an toàn").replace(
      /\bDOSafe\b/gi,
      "hệ thống cảnh báo an toàn"
    )
    expect(formatPlainDisclaimerVi(undefined)).toBe(expected)
    expect(formatPlainDisclaimerVi("")).toBe(expected)
    expect(formatPlainDisclaimerVi("   \n\t  ")).toBe(expected)
    expect(formatPlainDisclaimerVi(undefined)).not.toMatch(/DOSafe/i)
    expect(formatPlainDisclaimerVi(undefined)).toContain("dữ liệu cảnh báo an toàn")
  })

  it("rewrites 'dữ liệu đối chiếu DOSafe' and standalone 'DOSafe' case-insensitively", () => {
    expect(formatPlainDisclaimerVi("Dựa trên dữ liệu đối chiếu DOSafe và quy tắc cộng đồng.")).toBe(
      "Dựa trên dữ liệu cảnh báo an toàn và quy tắc cộng đồng."
    )
    expect(formatPlainDisclaimerVi("Đối chiếu nhanh qua dosafe không thay thế xác minh pháp lý.")).toBe(
      "Đối chiếu nhanh qua hệ thống cảnh báo an toàn không thay thế xác minh pháp lý."
    )
  })

  it("preserves already plain-Vietnamese disclaimer strings while trimming surrounding whitespace", () => {
    expect(formatPlainDisclaimerVi("  Kết quả chỉ mang tính tham khảo.  ")).toBe("Kết quả chỉ mang tính tham khảo.")
  })
})

describe("Smart Input 2.0 platform classification & fallback helpers (Give v101E, DOS/Give#1371)", () => {
  it.each([
    ["https://give.vn/chien-dich/hoc-bong-2026", "give_campaign", "give", "Give.vn"],
    ["/chien-dich/hoc-bong-2026", "give_campaign", "give", "Give.vn"],
    ["facebook.com/groups/thiennguyen/posts/123", "url", "facebook", "Facebook"],
    ["threads.net/@quy_abc/post/abc123", "url", "threads", "Threads"],
    ["https://threads.com/@quy_abc/post/abc123", "url", "threads", "Threads"],
    ["x.com/charity_vn/status/123456", "url", "x", "X (Twitter)"],
    ["https://twitter.com/charity_vn/status/123456", "url", "x", "X (Twitter)"],
    ["tiktok.com/@thiennguyen/video/7123456", "url", "tiktok", "TikTok"],
    ["youtu.be/dQw4w9WgXcQ", "url", "youtube", "YouTube"],
    ["t.me/charity_group", "url", "telegram", "Telegram"],
    ["zalo.me/g/abc123", "url", "zalo", "Zalo"],
    ["bit.ly/quy-khan-cap", "url", "shortener", "Link rút gọn"],
    ["example.org/bai-viet/ung-ho", "url", "website", "Trang web"],
  ] as const)("detects %s as %s with platform %s (%s)", (raw, expectedKind, expectedPlatform, expectedLabel) => {
    const detected = detectSmartCheckerInput(raw)
    expect(detected.kind).toBe(expectedKind)
    expect(detected.needsBankSelector).toBe(false)
    expect(detected.linkTarget?.platform).toBe(expectedPlatform)
    expect(detected.linkTarget?.platformLabelVi).toBe(expectedLabel)
    if (expectedKind === "url") {
      expect(detected.normalizedUrl).toMatch(/^https?:\/\//)
    }
  })

  it("does not misclassify dotted phones, non-http schemes, or embedded-credential URLs as external links, and still recognizes scheme-less host:port URLs", () => {
    expect(detectSmartCheckerInput("0912.345.678").kind).toBe("phone")
    expect(detectSmartCheckerInput("1234.5678.9012").kind).toBe("bank_account")
    expect(detectSmartCheckerInput("javascript:alert(1)").kind).toBe("text")
    expect(detectSmartCheckerInput("mailto:demo@example.com").kind).toBe("text")
    expect(detectSmartCheckerInput("https://user:pass@facebook.com/post").kind).toBe("text")

    const hostPort = detectSmartCheckerInput("evil.xyz:8443/ung-ho")
    expect(hostPort.kind).toBe("url")
    expect(hostPort.normalizedUrl).toBe("https://evil.xyz:8443/ung-ho")
    expect(hostPort.linkTarget?.hasSuspiciousTld).toBe(true)
  })

  it("strips internal banking/vendor jargon from display copy (DOSafe, NAPAS, BIN, 4 lớp) without corrupting real campaign facts like 'Xây 4 lớp học'", () => {
    expect(formatPlainDisplayCopyVi("Ngân hàng Minh họa (BIN 970436)")).toBe("Ngân hàng Minh họa")
    expect(formatPlainDisplayCopyVi("Ngân hàng NAPAS hợp lệ (VCB)")).toBe("Ngân hàng Việt Nam hợp lệ (VCB)")
    expect(formatPlainDisplayCopyVi("Mã BIN ngân hàng không nằm trong danh sách NAPAS chuẩn của Give")).toBe(
      "Mã ngân hàng không nằm trong danh sách ngân hàng Việt Nam chuẩn của Give"
    )
    expect(formatPlainDisplayCopyVi("Sàng lọc 4 lớp qua DOSafe")).toBe(
      "Sàng lọc nhiều bước qua hệ thống cảnh báo an toàn"
    )
    expect(formatPlainDisplayCopyVi("Xây 4 lớp học cho học sinh vùng cao")).toBe("Xây 4 lớp học cho học sinh vùng cao")
    expect(formatPlainDisplayCopyVi("Xây 24 lớp học ở miền núi")).toBe("Xây 24 lớp học ở miền núi")
  })

  it("maps LinkTargetInfo to semantic platform pills and calm Vietnamese hints", () => {
    const give = detectSmartCheckerInput("https://give.vn/chien-dich/hoc-bong-2026")
    expect(buildSmartLinkPillMeta(give.linkTarget!)).toEqual({
      platform: "give",
      labelVi: "Give.vn",
      tone: "brand",
    })

    const fb = detectSmartCheckerInput("facebook.com/keu-goi-khan")
    const fbPill = buildSmartLinkPillMeta(fb.linkTarget!)
    expect(fbPill.tone).toBe("info")
    expect(fbPill.labelVi).toBe("Facebook")
    expect(fbPill.hintVi).toContain("giới hạn đọc bài tự động")

    const threads = detectSmartCheckerInput("threads.net/@quy/post/1")
    const threadsPill = buildSmartLinkPillMeta(threads.linkTarget!)
    expect(threadsPill.tone).toBe("info")
    expect(threadsPill.labelVi).toBe("Threads")
    expect(threadsPill.hintVi).toContain("Threads")

    const shortener = detectSmartCheckerInput("https://bit.ly/ung-ho")
    const shortenerPill = buildSmartLinkPillMeta(shortener.linkTarget!)
    expect(shortenerPill.tone).toBe("warning")
    expect(shortenerPill.labelVi).toBe("Link rút gọn")
    expect(shortenerPill.hintVi).toContain("ẩn địa chỉ đích")

    const httpOnly = detectSmartCheckerInput("http://example.org/ung-ho")
    const httpPill = buildSmartLinkPillMeta(httpOnly.linkTarget!)
    expect(httpPill.tone).toBe("warning")
    expect(httpPill.hintVi).toContain("HTTPS")

    const lookalike = detectSmartCheckerInput("https://give-tuthien.xyz/ung-ho")
    const lookalikePill = buildSmartLinkPillMeta(lookalike.linkTarget!)
    expect(lookalikePill.tone).toBe("danger")
    expect(lookalikePill.hintVi).toContain("Give.vn")
  })

  it("returns honest fallback notices for unreadable fetch statuses and null for readable/skipped statuses", () => {
    const base: ScreeningLinkInspectionSummary = {
      urlMasked: "facebook.com/groups/demo/posts/123",
      platform: "facebook",
      platformLabelVi: "Facebook",
      domain: "facebook.com",
      isHttps: true,
      isShortener: false,
      fetchStatus: "login_wall",
      fetchNoteVi: "Facebook yêu cầu đăng nhập.",
      extractedPhoneCount: 0,
      extractedBankAccountCount: 0,
    }

    for (const status of ["login_wall", "blocked", "timeout", "error"] as const) {
      const okNotice = getLinkFallbackNotice({ ...base, fetchStatus: status }, "ok")
      expect(okNotice).not.toBeNull()
      expect(okNotice?.fetchStatus).toBe(status)
      expect(okNotice?.summaryVi).toContain("facebook.com")
      expect(okNotice?.summaryVi).toContain("đã kiểm tra độ an toàn và đối chiếu cảnh báo")
      expect(okNotice?.summaryVi).toContain("dán")
      expect(okNotice?.summaryVi).toContain("chỉnh sửa ảnh")

      const degradedNotice = getLinkFallbackNotice({ ...base, fetchStatus: status }, "unavailable")
      expect(degradedNotice?.summaryVi).toContain("cấu trúc tên miền")
      expect(degradedNotice?.summaryVi).toContain("chưa hoàn tất đầy đủ")
      expect(degradedNotice?.summaryVi).not.toContain("đã kiểm tra độ an toàn và đối chiếu cảnh báo")
    }

    for (const status of ["fetched", "oembed", "skipped"] as const) {
      expect(getLinkFallbackNotice({ ...base, fetchStatus: status })).toBeNull()
    }
    expect(getLinkFallbackNotice(null)).toBeNull()
    expect(getLinkFallbackNotice(undefined)).toBeNull()
  })
})
