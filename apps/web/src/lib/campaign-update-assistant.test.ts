import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildDeterministicUpdateCoachFallback,
  CAMPAIGN_UPDATE_AI_DISCLAIMER_VI,
  CampaignUpdateAiResponseSchema,
  CampaignUpdateCoachSuggestionsSchema,
  CampaignUpdateLocalResultSchema,
  evaluateCampaignUpdateLocal,
  redactUpdateDraftPii,
  scanUpdateDraftPii,
} from "./campaign-update-assistant"

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url))
const ENGINE_SOURCE = readFileSync(resolve(CURRENT_DIR, "campaign-update-assistant.ts"), "utf8")

describe("campaign-update-assistant client-boundary safety", () => {
  it("contains zero server-only, src/server, supabase, ai, or node:* runtime imports", () => {
    expect(ENGINE_SOURCE).not.toMatch(/["']server-only["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']@\/server\//)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']ai["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']node:/)
  })
})

describe("Decree 13/2023 PII detector & 1-click VND-safe auto-masker", () => {
  describe("zero false-positive guards (VND amounts, dates, times, URLs, @give.vn)", () => {
    it("never flags or masks VND currency amounts (including after bank names)", () => {
      const title = "Giải ngân đợt 1: 15.000.000 đ mua nhu yếu phẩm"
      const body = [
        "Tổng số tiền đã chi: 15.000.000 đ và 500,000 VND tiền vận chuyển.",
        "Ngân sách dự kiến cho giai đoạn tiếp theo là 100.000.000 VNĐ, phí phụ 20.000₫ và 50 triệu đồng dự phòng.",
        "Chuyển qua Vietcombank 15.000.000 đ và BIDV: 100.000.000 VNĐ cho nhà cung cấp.",
        "Tổng quy mô chương trình liên tỉnh ước tính 84.300.000.000 đ.",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title, body })
      expect(scan.findings).toEqual([])
      expect(scan.hasHighSeverityPii).toBe(false)
      expect(scan.hasOffPlatformSolicitation).toBe(false)
      expect(scan.totalMatches).toBe(0)

      const redacted = redactUpdateDraftPii({ title, body })
      expect(redacted.changed).toBe(false)
      expect(redacted.redactedCount).toBe(0)
      expect(redacted.title).toBe(title)
      expect(redacted.body).toBe(body)
    })

    it("never flags or masks calendar dates or time strings", () => {
      const title = "Cập nhật ngày 13/12/2026 lúc 14:30"
      const body = [
        "Ngày thực hiện: 13/12/2026 (ISO: 2026-12-13, định dạng chấm: 13.12.2026).",
        "Thời gian bàn giao lúc 14:30 và kết thúc lúc 17:45:00.",
        "Sao kê Vietcombank 13.12.2026 và đối soát MB 2026-12-13 đã hoàn tất.",
        "Đã kiểm tra hồ sơ bệnh án ngày 13/12/2026 tại bệnh viện.",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title, body })
      expect(scan.findings).toEqual([])
      const redacted = redactUpdateDraftPii({ title, body })
      expect(redacted.changed).toBe(false)
      expect(redacted.body).toBe(body)
    })

    it("never false-positives or corrupts date+time timestamps, date ranges, bank date headers, or 1-trillion dot-grouped numbers", () => {
      const cases = [
        "Ngày 09.12.2026 14:30",
        "Ngày 09.12.2026 14.30",
        "Giai đoạn 01.12.2026-15.12.2026",
        "05.12.2026-15.12.2026",
        "Sao kê Vietcombank 13.12.2026 14:30",
        "Tổng quy mô 1.000.000.000.000 (chưa VAT)",
      ]

      for (const line of cases) {
        const scan = scanUpdateDraftPii({ title: line, body: line })
        expect(scan.findings, `unexpected finding for: ${line}`).toEqual([])
        expect(scan.totalMatches, `unexpected match for: ${line}`).toBe(0)
        const redacted = redactUpdateDraftPii({ title: line, body: line })
        expect(redacted.changed, `unexpected redaction for: ${line}`).toBe(false)
        expect(redacted.title).toBe(line)
        expect(redacted.body).toBe(line)
      }
    })

    it("never flags or corrupts http(s) URLs and Markdown links, while still masking visible link text and mailto emails", () => {
      const body = [
        "Xem sao kê công khai tại https://give.vn/chien-dich/0912345678?ref=079094012345&acc=19036512345678.",
        "Bấm vào [xem biên bản đợt 1](https://example.com/reports/079094012345/0912345678) để đối chiếu.",
        "Liên hệ hỗ trợ nền tảng qua hi@give.vn, support@give.vn hoặc [hỗ trợ](mailto:support@give.vn).",
        "Link có SĐT trong nhãn: [gọi 0912 345 678](https://give.vn/chien-dich/0912345678).",
        "Link mailto cá nhân: [email](mailto:nguoidung@gmail.com).",
      ].join("\n")

      const redacted = redactUpdateDraftPii({ title: "Báo cáo đợt 1", body })
      expect(redacted.changed).toBe(true)
      // All http(s) URLs preserved byte-for-byte
      expect(redacted.body).toContain("https://give.vn/chien-dich/0912345678?ref=079094012345&acc=19036512345678")
      expect(redacted.body).toContain("https://example.com/reports/079094012345/0912345678")
      expect(redacted.body).toContain("https://give.vn/chien-dich/0912345678")
      // @give.vn whitelisted
      expect(redacted.body).toContain("hi@give.vn")
      expect(redacted.body).toContain("support@give.vn")
      expect(redacted.body).toContain("mailto:support@give.vn")
      // Visible Markdown link label phone & personal mailto email masked
      expect(redacted.body).toContain("[gọi ****5678](https://give.vn/chien-dich/0912345678)")
      expect(redacted.body).toContain("[email](mailto:[đã che email])")
      expect(redacted.body).not.toContain("nguoidung@gmail.com")
    })
  })

  describe("all 5 Decree 13 PII categories + off-platform solicitation", () => {
    it("detects and masks VN mobile phone numbers (03/05/07/08/09, +84, 84) to ****XXXX", () => {
      const body = [
        "SĐT 1: 0912345678",
        "SĐT 2: 038.123.4567",
        "SĐT 3: 056-123-4568",
        "SĐT 4: 070 123 4569",
        "SĐT 5: 088 123 4570",
        "SĐT 6: +84 912 345 671",
        "SĐT 7: 84912345672",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title: "Gọi 0987 654 321", body })
      expect(scan.hasHighSeverityPii).toBe(true)
      const titleFinding = scan.findings.find((f) => f.field === "title" && f.kind === "vn_phone")
      const bodyFinding = scan.findings.find((f) => f.field === "body" && f.kind === "vn_phone")
      expect(titleFinding?.count).toBe(1)
      expect(titleFinding?.maskedSamples).toEqual(["****4321"])
      expect(bodyFinding?.count).toBe(7)
      // Never leak raw numbers in maskedSamples
      for (const sample of [...(titleFinding?.maskedSamples ?? []), ...(bodyFinding?.maskedSamples ?? [])]) {
        expect(sample).toMatch(/^\*\*\*\*\d{4}$/)
      }

      const redacted = redactUpdateDraftPii({ title: "Gọi 0987 654 321", body })
      expect(redacted.title).toBe("Gọi ****4321")
      expect(redacted.body).toContain("****5678")
      expect(redacted.body).toContain("****4567")
      expect(redacted.body).toContain("****4568")
      expect(redacted.body).toContain("****4569")
      expect(redacted.body).toContain("****4570")
      expect(redacted.body).toContain("****5671")
      expect(redacted.body).toContain("****5672")
      expect(redacted.body).not.toMatch(/0912345678|038\.123\.4567|\+84 912/)
    })

    it("detects and masks labeled CCCD/CMND and standalone 12-digit CCCD starting with 0", () => {
      const body = [
        "CCCD: 079 094 012 345",
        "CMND: 024123456",
        "CMND: 215.123.456",
        "Căn cước công dân số 001098012345",
        "Chứng minh nhân dân: 215-123-456",
        "Mã công dân đứng tên: 079094099888",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title: "Hồ sơ", body })
      expect(scan.hasHighSeverityPii).toBe(true)
      const finding = scan.findings.find((f) => f.kind === "cccd_cmnd")
      expect(finding?.count).toBe(6)
      expect(finding?.maskedSamples).toEqual(["[đã che CCCD/CMND]"])

      const redacted = redactUpdateDraftPii({ title: "Hồ sơ", body })
      expect(redacted.body).toContain("CCCD: [đã che CCCD/CMND]")
      expect(redacted.body).toContain("CMND: [đã che CCCD/CMND]")
      expect(redacted.body).toContain("Căn cước công dân số [đã che CCCD/CMND]")
      expect(redacted.body).toContain("Chứng minh nhân dân: [đã che CCCD/CMND]")
      expect(redacted.body).toContain("Mã công dân đứng tên: [đã che CCCD/CMND]")
      expect(redacted.body).not.toMatch(/079 094|024123456|215\.123\.456|001098012345|215-123-456|079094099888/)
    })

    it("classifies 12-digit 0-prefixed bank accounts as bank_account rather than standalone cccd_cmnd", () => {
      const body = ["MBBank: 012345678901", "STK VCB: 001100123456", "012345678901 (MBBank)"].join("\n")

      const scan = scanUpdateDraftPii({ title: "Thông tin", body })
      expect(scan.findings.find((f) => f.kind === "cccd_cmnd")).toBeUndefined()
      const bankFinding = scan.findings.find((f) => f.kind === "bank_account")
      expect(bankFinding?.count).toBe(3)
      expect(bankFinding?.maskedSamples).toEqual(expect.arrayContaining(["****8901", "****3456"]))

      const redacted = redactUpdateDraftPii({ title: "Thông tin", body })
      expect(redacted.body).toBe(["MBBank: ****8901", "STK VCB: ****3456", "****8901 (MBBank)"].join("\n"))
    })

    it("detects and masks 8–19 digit bank accounts with bank/STK context while preserving bank prefix", () => {
      const body = [
        "STK Vietcombank: 19036512345678",
        "Số tài khoản MBBank - 0912345678",
        "VCB 1023456789",
        "Ngân hàng BIDV: 2151 0001 2345 67",
        "Hoặc 19036599887766 (Techcombank)",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title: "Cập nhật", body })
      expect(scan.hasHighSeverityPii).toBe(true)
      const finding = scan.findings.find((f) => f.kind === "bank_account")
      expect(finding?.count).toBe(5)

      const redacted = redactUpdateDraftPii({ title: "Cập nhật", body })
      expect(redacted.body).toContain("STK Vietcombank: ****5678")
      expect(redacted.body).toContain("Số tài khoản MBBank - ****5678")
      expect(redacted.body).toContain("VCB ****6789")
      expect(redacted.body).toContain("Ngân hàng BIDV: ****4567")
      expect(redacted.body).toContain("****7766 (Techcombank)")
      expect(redacted.body).not.toMatch(/19036512345678|1023456789|2151 0001|19036599887766/)
    })

    it("flags off-platform solicitation as warning-only without corrupting prose", () => {
      const body =
        "Mọi người có thể chuyển khoản trực tiếp vào STK hoặc gửi qua MoMo / ZaloPay vào tài khoản cá nhân giúp nhóm."

      const scan = scanUpdateDraftPii({ title: "Cập nhật", body })
      expect(scan.hasOffPlatformSolicitation).toBe(true)
      expect(scan.hasHighSeverityPii).toBe(false)
      const finding = scan.findings.find((f) => f.kind === "off_platform_solicitation")
      expect(finding?.severity).toBe("high")

      const redacted = redactUpdateDraftPii({ title: "Cập nhật", body })
      expect(redacted.changed).toBe(false)
      expect(redacted.redactedCount).toBe(0)
      expect(redacted.body).toBe(body)
      expect(redacted.hasOffPlatformSolicitation).toBe(true)

      // Charity physical gift delivery prose must NOT trigger off-platform solicitation
      const charityDelivery = "Nhóm đã chuyển trực tiếp 50 phần quà tới Trường Tiểu học xã Mường Nhé."
      const deliveryScan = scanUpdateDraftPii({ title: "Cập nhật", body: charityDelivery })
      expect(deliveryScan.hasOffPlatformSolicitation).toBe(false)
      expect(deliveryScan.findings).toEqual([])

      // Explicit direct payment or wallet solicitation IS still flagged
      expect(
        scanUpdateDraftPii({ title: "Cập nhật", body: "Vui lòng chuyển thẳng vào STK bên dưới." })
          .hasOffPlatformSolicitation
      ).toBe(true)
      expect(
        scanUpdateDraftPii({ title: "Cập nhật", body: "Có thể chuyển khoản trực tiếp để ủng hộ." })
          .hasOffPlatformSolicitation
      ).toBe(true)
    })

    it("detects and masks personal emails (including end-of-sentence and spoofed @give.vn subdomains) while whitelisting @give.vn", () => {
      const body = "Liên hệ nguyenvana@gmail.com. Hoặc hi@give.vn.evil.com. Còn hỗ trợ chính thức là hi@give.vn."

      const scan = scanUpdateDraftPii({ title: "Cập nhật", body })
      expect(scan.hasHighSeverityPii).toBe(false)
      const finding = scan.findings.find((f) => f.kind === "email")
      expect(finding?.severity).toBe("medium")
      expect(finding?.count).toBe(2)
      expect(finding?.maskedSamples).toEqual(["[đã che email]"])

      const redacted = redactUpdateDraftPii({ title: "Cập nhật", body })
      expect(redacted.body).toBe("Liên hệ [đã che email]. Hoặc [đã che email]. Còn hỗ trợ chính thức là hi@give.vn.")
    })

    it("detects and masks labeled beneficiary sensitive IDs while preserving trailing periods and skipping date values", () => {
      const body = [
        "Mã bệnh nhân: BN-2026-8891.",
        "Số hồ sơ bệnh án: 2026/001234.",
        "Đã kiểm tra hồ sơ bệnh án: 13/12/2026.",
        "Mã thẻ BHYT: GD4791234567890.",
        "Mã học sinh: HS-0412 lớp 5A.",
      ].join("\n")

      const scan = scanUpdateDraftPii({ title: "Cập nhật điều trị", body })
      expect(scan.hasHighSeverityPii).toBe(true)
      const finding = scan.findings.find((f) => f.kind === "beneficiary_sensitive_id")
      expect(finding?.count).toBe(4)
      expect(finding?.maskedSamples).toEqual(["[đã che mã định danh]"])

      const redacted = redactUpdateDraftPii({ title: "Cập nhật điều trị", body })
      expect(redacted.body).toContain("Mã bệnh nhân: [đã che mã định danh].")
      expect(redacted.body).toContain("Số hồ sơ bệnh án: [đã che mã định danh].")
      expect(redacted.body).toContain("Đã kiểm tra hồ sơ bệnh án: 13/12/2026.")
      expect(redacted.body).toContain("Mã thẻ BHYT: [đã che mã định danh].")
      expect(redacted.body).toContain("Mã học sinh: [đã che mã định danh] lớp 5A.")
      expect(redacted.body).not.toMatch(/BN-2026-8891|2026\/001234|GD4791234567890|HS-0412/)
    })

    it("is idempotent after 1-click redaction", () => {
      const dirty = {
        title: "Liên hệ 0912345678 - CCCD 079094012345",
        body: "STK VCB: 19036512345678, email test@gmail.com, mã bệnh nhân: BN-2026-9912, đã chi 15.000.000 đ ngày 13/12/2026.",
      }
      const once = redactUpdateDraftPii(dirty)
      expect(once.changed).toBe(true)
      const rescan = scanUpdateDraftPii({ title: once.title, body: once.body })
      expect(rescan.redactableMatches).toBe(0)
      expect(rescan.hasHighSeverityPii).toBe(false)
      const twice = redactUpdateDraftPii({ title: once.title, body: once.body })
      expect(twice.changed).toBe(false)
      expect(twice.title).toBe(once.title)
      expect(twice.body).toBe(once.body)
    })
  })

  describe("ReDoS bounded timing (< 50 ms on 10k pathological inputs)", () => {
    it("scans and redacts 10k pathological strings in under 50 ms", () => {
      const payloads = [
        "0 ".repeat(5_000),
        "0.0.0.0.0.0.0.0.0.0.0a".repeat(500),
        "Vietcombank ".repeat(900) + "9".repeat(200),
        "a.b.c@".repeat(1_800),
        "Mã bệnh nhân: " + "A-".repeat(5_000),
        "https://give.vn/" + "0912345678/".repeat(1_000),
      ]

      for (const pathological of payloads) {
        const start = performance.now()
        scanUpdateDraftPii({ title: pathological, body: pathological })
        redactUpdateDraftPii({ title: pathological, body: pathological })
        const elapsedMs = performance.now() - start
        expect(elapsedMs).toBeLessThan(50)
      }
    })
  })
})

describe("evaluateCampaignUpdateLocal (0–100 transparency scorer & visibility honesty nudge)", () => {
  it("scores a thorough, clean give update >= 80 (ready) with all 5 checks passing", () => {
    const result = evaluateCampaignUpdateLocal({
      title: "Hoàn thành giải ngân đợt 1 hỗ trợ 50 học sinh xã Mường Nhé",
      body: [
        "## Kết quả triển khai đợt 1 (ngày 13/12/2026)",
        "- Đã giải ngân 15.000.000 đ mua 50 phần quà và sách vở tại Trường Tiểu học xã Mường Nhé.",
        "- Đại diện nhà trường và UBND xã đã ký xác nhận biên bản bàn giao đầy đủ.",
        "",
        "## Kế hoạch bước tiếp theo",
        "- Dự kiến tuần tới nhóm sẽ tiếp tục triển khai đợt 2 theo mốc tiến độ đã công bố và đăng trọn bộ sao kê lên Give.",
      ].join("\n"),
      visibility: "public",
      campaignType: "give",
      canPublish: true,
      milestones: [{ title: "Đợt 1: Hỗ trợ 50 học sinh xã Mường Nhé", targetAmountVnd: 15_000_000 }],
    })

    expect(result.score).toBe(100)
    expect(result.tier).toBe("ready")
    expect(result.checks).toHaveLength(5)
    expect(result.checks.every((c) => c.status === "pass")).toBe(true)
    expect(result.visibilityHonestyNudgeVi).toBeNull()
    expect(result.recommendedVisibility).toBe("public")
  })

  it("accepts back-campaign fulfillment cues (sản xuất, giao quà, vận chuyển, đóng gói)", () => {
    const result = evaluateCampaignUpdateLocal({
      title: "Hoàn tất sản xuất lô đầu và chuẩn bị đóng gói giao quà",
      body: [
        "## Tiến độ sản xuất (13/12/2026)",
        "- Xưởng đã hoàn thiện 120 sản phẩm (đạt 80% tổng số lượng đặt trước).",
        "- Đội ngũ đang kiểm định từng bộ sản phẩm trước khi đóng gói và bàn giao đơn vị vận chuyển.",
        "- Dự kiến giao quà tới toàn bộ người ủng hộ trong tuần tới.",
      ].join("\n"),
      visibility: "backers",
      campaignType: "back",
      canPublish: true,
    })

    expect(result.score).toBeGreaterThanOrEqual(80)
    expect(result.tier).toBe("ready")
    expect(result.visibilityHonestyNudgeVi).toBeNull()
    expect(result.recommendedVisibility).toBe("backers")
  })

  it("rates an incomplete minimal draft < 50 (incomplete)", () => {
    const result = evaluateCampaignUpdateLocal({
      title: "Hi",
      body: "Cảm ơn mọi người rất nhiều.",
      visibility: "public",
      campaignType: "give",
    })

    expect(result.score).toBeLessThan(50)
    expect(result.tier).toBe("incomplete")
  })

  it("caps total score <= 79 when high-severity PII or off-platform solicitation is present", () => {
    const withPhone = evaluateCampaignUpdateLocal({
      title: "Hoàn thành giải ngân đợt 1 hỗ trợ 50 học sinh xã Mường Nhé",
      body: [
        "## Kết quả đợt 1 ngày 13/12/2026",
        "- Đã chi 15.000.000 đ trao 50 phần quà tại Trường Tiểu học xã Mường Nhé.",
        "- Dự kiến tuần tới tiếp tục triển khai mốc đợt 2.",
        "- Mọi thắc mắc gọi 0912 345 678 gặp điều phối viên.",
      ].join("\n"),
      visibility: "public",
      campaignType: "give",
    })
    expect(withPhone.pii.hasHighSeverityPii).toBe(true)
    expect(withPhone.score).toBeLessThanOrEqual(79)
    expect(withPhone.tier).not.toBe("ready")

    const withOffPlatform = evaluateCampaignUpdateLocal({
      title: "Hoàn thành giải ngân đợt 1 hỗ trợ 50 học sinh xã Mường Nhé",
      body: [
        "## Kết quả đợt 1 ngày 13/12/2026",
        "- Đã chi 15.000.000 đ trao 50 phần quà tại Trường Tiểu học xã Mường Nhé.",
        "- Dự kiến tuần tới tiếp tục triển khai mốc đợt 2.",
        "- Ai muốn góp thêm có thể chuyển qua MoMo giúp nhóm nhé.",
      ].join("\n"),
      visibility: "public",
      campaignType: "give",
    })
    expect(withOffPlatform.pii.hasOffPlatformSolicitation).toBe(true)
    expect(withOffPlatform.score).toBeLessThanOrEqual(79)
    expect(withOffPlatform.tier).not.toBe("ready")
  })

  it("emits a calm Decree 93 Art. 19 visibility honesty warn nudge for give + backers financial updates and avoids literal 'Đăng công khai' when !canPublish", () => {
    const baseInput = {
      title: "Báo cáo giải ngân đợt 1 và đối chiếu sao kê",
      body: [
        "## Tổng kết thu chi đợt 1 ngày 13/12/2026",
        "- Đã giải ngân 15.000.000 đ theo hóa đơn và biên bản bàn giao có xác nhận của bệnh viện.",
        "- Dự kiến tuần tới sẽ hoàn tất đợt 2 và cập nhật tiếp.",
      ].join("\n"),
      visibility: "backers" as const,
      campaignType: "give" as const,
    }

    const publishable = evaluateCampaignUpdateLocal({ ...baseInput, canPublish: true })
    expect(publishable.visibilityHonestyNudgeVi).toBeTruthy()
    expect(publishable.recommendedVisibility).toBe("public")
    const privacyCheck = publishable.checks.find((c) => c.id === "visibility_and_privacy")
    expect(privacyCheck?.status).toBe("warn")
    expect(privacyCheck?.articleRef).toContain("Điều 19")

    const draftOnly = evaluateCampaignUpdateLocal({ ...baseInput, canPublish: false })
    expect(draftOnly.visibilityHonestyNudgeVi).toBeTruthy()
    expect(draftOnly.recommendedVisibility).toBe("public")
    expect(draftOnly.visibilityHonestyNudgeVi).not.toContain("Đăng công khai")
    expect(draftOnly.checks.find((c) => c.id === "visibility_and_privacy")?.detailVi).not.toContain("Đăng công khai")
  })

  it("does not emit visibility honesty nudge for back campaigns or public updates", () => {
    const backCampaign = evaluateCampaignUpdateLocal({
      title: "Báo cáo hóa đơn sản xuất lô 1",
      body: "Đã thanh toán hóa đơn 15.000.000 đ và tổng kết thu chi cho xưởng sản xuất ngày 13/12/2026, dự kiến tuần tới giao quà.",
      visibility: "backers",
      campaignType: "back",
    })
    expect(backCampaign.visibilityHonestyNudgeVi).toBeNull()
    expect(backCampaign.recommendedVisibility).toBe("backers")
  })

  it("redacts and bounds long or PII-bearing matchedMilestone titles inside checks[3].detailVi", () => {
    const longMilestone =
      "Mốc học bổng xã Mường Nhé liên hệ 0912345678 và CCCD 079094012345 " +
      "chi tiết bổ sung rất dài để vượt ngưỡng 400 ký tự của schema kiểm tra ".repeat(6)

    const result = evaluateCampaignUpdateLocal({
      title: "Hoàn thành trao học bổng xã Mường Nhé đợt 1",
      body: [
        "## Kết quả triển khai ngày 13/12/2026",
        "- Đã giải ngân 15.000.000 đ trao 50 phần quà học bổng xã Mường Nhé.",
        "- Dự kiến tuần tới tiếp tục đợt 2 theo tiến độ.",
      ].join("\n"),
      visibility: "public",
      campaignType: "give",
      milestones: [{ title: longMilestone, targetAmountVnd: 15_000_000 }],
    })

    const milestoneCheck = result.checks.find((c) => c.id === "milestone_or_next_step")
    expect(milestoneCheck?.status).toBe("pass")
    expect(milestoneCheck?.detailVi.length).toBeLessThanOrEqual(400)
    expect(milestoneCheck?.detailVi).not.toContain("0912345678")
    expect(milestoneCheck?.detailVi).not.toContain("079094012345")
    expect(CampaignUpdateLocalResultSchema.safeParse(result).success).toBe(true)
  })
})

describe("buildDeterministicUpdateCoachFallback & shared Zod schema", () => {
  it("pre-redacts PII, uses [điền ...] placeholders, caps topTipsVi <= 5, and satisfies shared Zod schema", () => {
    const input = {
      title: "Gọi 0912345678",
      body: "Liên hệ CCCD 079094012345 để nhận sao kê.",
      visibility: "backers" as const,
      campaignType: "give" as const,
      canPublish: false,
      tone: "milestone" as const,
    }
    const local = evaluateCampaignUpdateLocal(input)
    const coach = buildDeterministicUpdateCoachFallback(input, local)

    expect(coach.provider).toBe("deterministic")
    expect(coach.topTipsVi.length).toBeGreaterThan(0)
    expect(coach.topTipsVi.length).toBeLessThanOrEqual(5)
    expect(coach.recommendedVisibility).toBe("public")
    expect(coach.polishedTitle).not.toContain("0912345678")
    expect(coach.polishedBody).toBeTruthy()
    expect(coach.polishedBody).not.toContain("079094012345")
    expect(coach.polishedBody).toContain("[điền ")

    expect(CampaignUpdateCoachSuggestionsSchema.safeParse(coach).success).toBe(true)

    const fullResponse = {
      ok: true as const,
      scope: "content_only" as const,
      local,
      coach,
      disclaimerVi: CAMPAIGN_UPDATE_AI_DISCLAIMER_VI,
      checkedAt: "2026-12-14T01:00:00.000Z",
    }
    expect(CampaignUpdateAiResponseSchema.safeParse(fullResponse).success).toBe(true)
  })
})
