import { describe, expect, it } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningLinkInspectionSummary } from "@/lib/ai-screening/types"

import {
  buildCheckerShareLink,
  buildSmartLinkPillMeta,
  detectSmartCheckerInput,
  formatPlainDisclaimerVi,
  formatPlainDisplayCopyVi,
  getLinkFallbackNotice,
  hasShareableCheckerTarget,
  sanitizeDeepLinkUrl,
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

  it("does not misclassify dotted phones, VND currency amounts, non-http schemes, or embedded-credential URLs as external links, and still recognizes scheme-less host:port URLs", () => {
    expect(detectSmartCheckerInput("0912.345.678").kind).toBe("phone")
    expect(detectSmartCheckerInput("1234.5678.9012").kind).toBe("bank_account")
    expect(detectSmartCheckerInput("50.000.000đ").kind).toBe("text")
    expect(detectSmartCheckerInput("50.000.000₫").kind).toBe("text")
    expect(detectSmartCheckerInput("100.000vnd").kind).toBe("text")
    expect(detectSmartCheckerInput("javascript:alert(1)").kind).toBe("text")
    expect(detectSmartCheckerInput("mailto:demo@example.com").kind).toBe("text")
    expect(detectSmartCheckerInput("https://user:pass@facebook.com/post").kind).toBe("text")

    const hostPort = detectSmartCheckerInput("evil.xyz:8443/ung-ho")
    expect(hostPort.kind).toBe("url")
    expect(hostPort.normalizedUrl).toBe("https://evil.xyz:8443/ung-ho")
    expect(hostPort.linkTarget?.hasSuspiciousTld).toBe(true)
  })

  it("strips internal banking/vendor jargon from display copy without corrupting real campaign facts or domain names", () => {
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
    expect(formatPlainDisplayCopyVi("Tên miền napas-verify.xyz có dấu hiệu giả mạo")).toBe(
      "Tên miền napas-verify.xyz có dấu hiệu giả mạo"
    )
    expect(formatPlainDisplayCopyVi("Tra cứu tại dosafe.vn và napas.com.vn")).toBe(
      "Tra cứu tại dosafe.vn và napas.com.vn"
    )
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

    for (const status of ["login_wall", "timeout", "error"] as const) {
      const okNotice = getLinkFallbackNotice({ ...base, fetchStatus: status }, { linkAlertLookupCompleted: true })
      expect(okNotice).not.toBeNull()
      expect(okNotice?.fetchStatus).toBe(status)
      expect(okNotice?.summaryVi).toContain("facebook.com")
      expect(okNotice?.summaryVi).toContain("đã kiểm tra độ an toàn tên miền và đối chiếu cảnh báo")
      expect(okNotice?.summaryVi).toContain("dán")
      expect(okNotice?.summaryVi).toContain("chỉnh sửa ảnh")

      const incompleteNotice = getLinkFallbackNotice(
        { ...base, fetchStatus: status },
        { linkAlertLookupCompleted: false }
      )
      expect(incompleteNotice?.summaryVi).toContain("cấu trúc tên miền")
      expect(incompleteNotice?.summaryVi).toContain("chưa hoàn tất đối chiếu cảnh báo riêng")
      expect(incompleteNotice?.summaryVi).not.toContain("đã kiểm tra độ an toàn tên miền và đối chiếu cảnh báo")
    }

    // SSRF-blocked status MUST report Give's refusal due to non-public/invalid address and NEVER claim a safety check even if linkAlertLookupCompleted were passed
    const blockedNotice = getLinkFallbackNotice(
      { ...base, domain: "internal.test", fetchStatus: "blocked" },
      { linkAlertLookupCompleted: true }
    )
    expect(blockedNotice).not.toBeNull()
    expect(blockedNotice?.fetchStatus).toBe("blocked")
    expect(blockedNotice?.titleVi).toContain("địa chỉ đích không hợp lệ hoặc nội bộ")
    expect(blockedNotice?.summaryVi).toContain("không nên bấm mở liên kết này")
    expect(blockedNotice?.summaryVi).not.toContain("đã kiểm tra độ an toàn")
    expect(blockedNotice?.summaryVi).not.toContain("chặn truy cập tự động")

    for (const status of ["fetched", "oembed", "skipped"] as const) {
      expect(getLinkFallbackNotice({ ...base, fetchStatus: status })).toBeNull()
    }
    expect(getLinkFallbackNotice(null)).toBeNull()
    expect(getLinkFallbackNotice(undefined)).toBeNull()
  })
})

describe("SSRF-safe ?url= deep links & clean /kiem-tra?url=... share links (Give v102A, DOS/Give#1382)", () => {
  it("accepts safe public http(s) and scheme-less URLs, preserves long valid URLs up to 2048 chars, and strips PII query params & hashes", () => {
    expect(sanitizeDeepLinkUrl("https://www.facebook.com/share/p/test")).toBe("https://www.facebook.com/share/p/test")
    expect(sanitizeDeepLinkUrl("facebook.com/share/p/test")).toBe("https://facebook.com/share/p/test")
    expect(sanitizeDeepLinkUrl(["https://give.vn/chien-dich/hoc-bong-2026", "https://ignored.example"])).toBe(
      "https://give.vn/chien-dich/hoc-bong-2026"
    )
    expect(sanitizeDeepLinkUrl("https://facebook.com/groups/thiennguyen/posts/1234567890123456")).toBe(
      "https://facebook.com/groups/thiennguyen/posts/1234567890123456"
    )

    // Long valid URL within MAX_LINK_URL_CHARS (2048) survives without 500-char truncation
    const longValidUrl = `https://www.facebook.com/share/p/${"a".repeat(700)}`
    expect(sanitizeDeepLinkUrl(longValidUrl)).toBe(longValidUrl)

    // Strips sensitive PII/credential query params and PII hash fragments while preserving benign post params
    expect(
      sanitizeDeepLinkUrl(
        "https://facebook.com/permalink.php?story_fbid=123456789012345&id=100012345678901&phone=0903814275&stk=19034567891234&email=donor@example.com&cccd=079123456789#0903814275"
      )
    ).toBe("https://facebook.com/permalink.php?story_fbid=123456789012345&id=100012345678901")

    expect(sanitizeDeepLinkUrl("https://example.org/bai-viet?ref=0912345678&utm_source=zalo")).toBe(
      "https://example.org/bai-viet?utm_source=zalo"
    )

    // Trailing DNS root dot is normalized cleanly (parity with validateUrlSyntaxForSsrf)
    expect(sanitizeDeepLinkUrl("https://give.vn./chien-dich/hoc-bong-2026")).toBe(
      "https://give.vn/chien-dich/hoc-bong-2026"
    )

    // Valid date slugs and generic 11-digit social post IDs MUST NOT false-positive as phones
    expect(sanitizeDeepLinkUrl("https://give.vn/chien-dich/hoc-bong-09-2026-1234")).toBe(
      "https://give.vn/chien-dich/hoc-bong-09-2026-1234"
    )
    expect(sanitizeDeepLinkUrl("https://news.example.com/2026-09-12-345678")).toBe(
      "https://news.example.com/2026-09-12-345678"
    )
    expect(sanitizeDeepLinkUrl("https://example.com/photo_03_2026_0123.jpg")).toBe(
      "https://example.com/photo_03_2026_0123.jpg"
    )
    expect(sanitizeDeepLinkUrl("https://facebook.com/posts/84912345678")).toBe("https://facebook.com/posts/84912345678")

    // Strips separated +84 / (090) phones, spaced/accented bank accounts, separated CCCDs, and SPA hashbang tokens
    expect(
      sanitizeDeepLinkUrl(
        "https://facebook.com/post/123?note=call%20%2B84%20912%20345%20678&b=contact%20(090)%20381%204275&c=stk%2019034567891234&d=cccd%20079%20123%20456%20789&ok=1#!token=eyJabc"
      )
    ).toBe("https://facebook.com/post/123?ok=1")
    expect(sanitizeDeepLinkUrl("https://example.org/app#/callback?access_token=secret123")).toBe(
      "https://example.org/app"
    )
    expect(
      sanitizeDeepLinkUrl(
        "https://example.org/pay?accountNumber=19034567891234&account-no=99887766&accountName=NGUYEN%20VAN%20A&phone_number=84912345678&so_tai_khoan=12345678&campaign=ok#!accessToken=xyz"
      )
    ).toBe("https://example.org/pay?campaign=ok")
    expect(
      sanitizeDeepLinkUrl("https://qr.sepay.vn/img?acc=0010000000355&acc_no=12345678&bank_number=99887766&bank=VCB")
    ).toBe("https://qr.sepay.vn/img?bank=VCB")
  })

  it("rejects oversized URLs, unsafe schemes, private/IP literals, internal TLDs, credentials, non-default ports, and path PII", () => {
    const rejectedInputs = [
      undefined,
      "",
      "   ",
      `https://facebook.com/share/p/${"a".repeat(2050)}`,
      "javascript:alert(1)",
      "JAVASCRIPT:alert(document.cookie)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.com/file.txt",
      "mailto:donor@example.com",
      "tel:0912345678",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/internal",
      "http://192.168.1.1/",
      "http://[::1]/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://localhost/admin",
      "http://api.localhost/test",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://printer.local/status",
      "https://user:pass@facebook.com/post/1",
      "https://facebook.com:8443/post/1",
      "https://facebook.com/post\n/injected",
      "https://zalo.me/0903814275",
      "https://zalo.me/84903814275",
      "https://zalo.me/091-234-5678",
      "https://zalo.me/091.234.5678",
      "https://zalo.me/%30%39%30%33%38%31%34%32%37%35",
      "https://t.me/+84912345678",
      "https://example.org/lien-he-+84-912-345-678",
      "https://example.org/lien-he-84-912-345-678",
      "https://example.org/079123456789",
      "https://example.org/ho-so-079-123-456-789",
      "https://example.org/donor@example.com",
      "https://example.org/stk/19034567891234",
      "https://example.org/tài-khoản/19034567891234",
      "https://img.vietqr.io/image/970436-19034567891234-compact.png?accountName=NGUYEN%20VAN%20A",
      "https://api.vietqr.io/image/VCB-0011012345678-print.jpg",
    ]
    for (const bad of rejectedInputs) {
      expect(sanitizeDeepLinkUrl(bad), String(bad)).toBe("")
    }
  })

  it("builds clean https://give.vn/kiem-tra?url=... share links for external/campaign checks and falls back cleanly to https://give.vn/kiem-tra for phone/bank/PII inputs", () => {
    expect(buildCheckerShareLink("https://give.vn/chien-dich/hoc-bong-2026")).toBe(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-2026"
    )
    expect(buildCheckerShareLink("/chien-dich/hoc-bong-2026")).toBe(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-2026"
    )
    expect(buildCheckerShareLink("facebook.com/share/p/test?phone=0903814275")).toBe(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Ffacebook.com%2Fshare%2Fp%2Ftest"
    )
    expect(hasShareableCheckerTarget("https://www.facebook.com/share/p/test")).toBe(true)
    expect(hasShareableCheckerTarget("https://give.vn/chien-dich/hoc-bong-2026")).toBe(true)

    // Phone-only, bank-account-only, free-text, PII-in-path URLs (including Give slugs embedding PII), and unsafe URLs MUST fall back cleanly with zero PII
    for (const nonShareable of [
      "",
      "0912345678",
      "+84 912 345 678",
      "19034567891234",
      "STK 0123456789 Vietcombank NGUYEN VAN A",
      "https://give.vn/chien-dich/lien-he-0903814275",
      "/chien-dich/0903814275",
      "https://give.vn/chien-dich/stk-19034567891234",
      "https://zalo.me/0912345678",
      "https://zalo.me/091-234-5678",
      "https://zalo.me/091.234.5678",
      "https://example.org/079123456789",
      "https://example.org/donor@example.com",
      "http://127.0.0.1/admin",
      "javascript:alert(1)",
      "Xin ủng hộ cháu bé mổ tim gấp",
    ]) {
      expect(buildCheckerShareLink(nonShareable), nonShareable).toBe("https://give.vn/kiem-tra")
      expect(hasShareableCheckerTarget(nonShareable), nonShareable).toBe(false)
    }
  })
})
