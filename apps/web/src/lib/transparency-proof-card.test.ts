import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildTransparencyProofCardFilename,
  buildTransparencyProofCardModel,
  buildTransparencyVerificationUrl,
  escapeSvgXml,
  renderTransparencyProofCardSvg,
  scrubProofCardText,
  TRANSPARENCY_CHECKER_FOOTER,
  TRANSPARENCY_PLATFORM_TRUST_LINE,
  TRANSPARENCY_QR_NON_PAYMENT_CAPTION,
  TRANSPARENCY_SAMPLE_BADGE,
  TRANSPARENCY_TOTALS_PENDING_COPY,
} from "./transparency-proof-card"

describe("transparency-proof-card (Give v103D — DOS/Give#1414)", () => {
  it("builds exact 1:1 (1080x1080) and 9:16 (1080x1920) SVG cards for verified live give campaigns with exact VND formatting and /sao-ke QR", () => {
    const model = buildTransparencyProofCardModel({
      slug: "xay-truong-ban-may",
      title: "Xây điểm trường mầm non Bản Mây",
      organizerName: "Quỹ Vì Trẻ Em Vùng Cao",
      organizerVerified: true,
      campaignType: "give",
      raisedVnd: 125_500_000,
      goalVnd: 250_000_000,
      supportersCount: 142,
      reconciledCount: 138,
      verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
      origin: "https://give.vn",
    })

    expect(model.isSample).toBe(false)
    expect(model.sampleBadge).toBeNull()
    expect(model.totalsEyebrow).toBe("SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG")
    expect(model.raisedLabel).toBe("Đã nhận đối chiếu sao kê")
    expect(model.raisedVnd).toBe(125_500_000)
    expect(model.raisedText?.replace(/\u00a0/g, " ")).toBe("125.500.000 ₫")
    expect(model.goalText?.replace(/\u00a0/g, " ")).toBe("250.000.000 ₫")
    expect(model.percent).toBe(50)
    expect(model.verificationUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(model.shortVerificationUrl).toBe("give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(model.qr.size).toBeGreaterThanOrEqual(21)
    expect(model.qr.bits).toHaveLength(model.qr.size * model.qr.size)

    const squareSvg = renderTransparencyProofCardSvg(model, "square")
    expect(squareSvg).toContain('width="1080" height="1080" viewBox="0 0 1080 1080"')
    expect(squareSvg).toContain("SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG")
    expect(squareSvg).toContain("Xây điểm trường mầm non Bản Mây")
    expect(squareSvg).toContain("Quỹ Vì Trẻ Em Vùng Cao · Đã xác minh")
    expect(squareSvg.replace(/\u00a0/g, " ")).toContain("125.500.000 ₫")
    expect(squareSvg.replace(/\u00a0/g, " ")).toContain("250.000.000 ₫")
    expect(squareSvg).toContain("50%")
    expect(squareSvg).toContain(TRANSPARENCY_PLATFORM_TRUST_LINE)
    expect(squareSvg).toContain("Quét để xem sao kê công khai")
    expect(squareSvg).toContain("không phải mã chuyển tiền")
    expect(squareSvg).toContain(TRANSPARENCY_CHECKER_FOOTER)
    expect(squareSvg).toContain("give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(squareSvg).toContain('<path d="M')
    expect(squareSvg).not.toContain(TRANSPARENCY_SAMPLE_BADGE)
    expect(squareSvg).not.toMatch(/000201/)

    const storySvg = renderTransparencyProofCardSvg(model, "story")
    expect(storySvg).toContain('width="1080" height="1920" viewBox="0 0 1080 1920"')
    expect(storySvg).toContain(TRANSPARENCY_PLATFORM_TRUST_LINE)
    expect(storySvg).toContain("Quét để xem sao kê công khai")
    expect(storySvg).toContain("không phải mã chuyển tiền")
    expect(storySvg).toContain(TRANSPARENCY_CHECKER_FOOTER)
    expect(storySvg).toContain("138 giao dịch đã đối chiếu")
    expect(storySvg).toContain('<path d="M')
    expect(storySvg).not.toContain(TRANSPARENCY_SAMPLE_BADGE)
    expect(storySvg).not.toMatch(/000201/)
  })

  it("reserves bank-reconciled claims strictly for verified positive-inflow give campaigns (handles back, 0 VND, and unexplained-outflow campaigns honestly)", () => {
    // 1. Back (reward/pledge) campaign: pledged commitments, never bank-reconciled
    const backModel = buildTransparencyProofCardModel({
      slug: "ky-su-dai-viet",
      title: "Kỳ Sử Đại Việt",
      campaignType: "back",
      raisedVnd: 180_000_000,
      goalVnd: 200_000_000,
      verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
    })
    expect(backModel.totalsEyebrow).toBe("SỐ TIỀN CAM KẾT CÔNG KHAI")
    expect(backModel.raisedLabel).toBe("Đã cam kết công khai")
    const backSvg = renderTransparencyProofCardSvg(backModel, "square")
    expect(backSvg).toContain("SỐ TIỀN CAM KẾT CÔNG KHAI")
    expect(backSvg).not.toContain("SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG")

    // 2. Zero-inflow give campaign (0 VND)
    const zeroGiveModel = buildTransparencyProofCardModel({
      slug: "chien-dich-0-dong",
      title: "Chiến dịch mới mở",
      campaignType: "give",
      raisedVnd: 0,
      goalVnd: 100_000_000,
      verifiedStatementBadge: "Sao kê công khai",
    })
    expect(zeroGiveModel.totalsEyebrow).toBe("SAO KÊ CÔNG KHAI TRÊN GIVE.VN")
    expect(zeroGiveModel.raisedLabel).toBe("Đã ghi nhận công khai")
    expect(renderTransparencyProofCardSvg(zeroGiveModel, "square")).not.toContain("SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG")

    // 3. Unexplained-outflow give campaign (verifiedStatementBadge === null)
    const unexplainedGiveModel = buildTransparencyProofCardModel({
      slug: "chien-dich-can-doi-chieu",
      title: "Chiến dịch đang bổ sung chứng từ",
      campaignType: "give",
      raisedVnd: 90_000_000,
      goalVnd: 100_000_000,
      verifiedStatementBadge: null,
    })
    expect(unexplainedGiveModel.totalsEyebrow).toBe("SAO KÊ CÔNG KHAI TRÊN GIVE.VN")
    expect(unexplainedGiveModel.raisedLabel).toBe("Đã ghi nhận công khai")
    expect(renderTransparencyProofCardSvg(unexplainedGiveModel, "square")).not.toContain(
      "SỐ LIỆU ĐỐI CHIẾU SAO KÊ NGÂN HÀNG"
    )
  })

  it("respects showProgressBar: false by hiding both the progress bar and percentage while still rendering Story reconciled count", () => {
    const model = buildTransparencyProofCardModel({
      slug: "an-tien-do",
      title: "Chiến dịch ẩn thanh tiến độ",
      campaignType: "give",
      raisedVnd: 60_000_000,
      goalVnd: 100_000_000,
      reconciledCount: 24,
      verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
      showProgressBar: false,
    })

    expect(model.showProgressBar).toBe(false)
    const squareSvg = renderTransparencyProofCardSvg(model, "square")
    const storySvg = renderTransparencyProofCardSvg(model, "story")
    expect(squareSvg).not.toContain(">60%<")
    expect(storySvg).not.toContain(">60%<")
    expect(storySvg).toContain("24 giao dịch đã đối chiếu")
  })

  it("labels sample campaigns with 'Dự án mẫu' and routes QR strictly to /trai-nghiem/<slug>", () => {
    const model = buildTransparencyProofCardModel({
      slug: "nuoc-sach-ban-may",
      title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
      organizerName: "Quỹ Nước Sạch Bản Mây",
      raisedVnd: 300_000_000,
      goalVnd: 300_000_000,
      isSample: true,
      origin: "https://give.vn",
    })

    expect(model.isSample).toBe(true)
    expect(model.sampleBadge).toBe(TRANSPARENCY_SAMPLE_BADGE)
    expect(model.verificationUrl).toBe("https://give.vn/trai-nghiem/nuoc-sach-ban-may")
    expect(model.shortVerificationUrl).toBe("give.vn/trai-nghiem/nuoc-sach-ban-may")

    const svg = renderTransparencyProofCardSvg(model, "square")
    expect(svg).toContain(TRANSPARENCY_SAMPLE_BADGE)
    expect(svg).toContain("SỐ LIỆU MINH HỌA · DỰ ÁN MẪU")
    expect(svg).toContain("give.vn/trai-nghiem/nuoc-sach-ban-may")
    expect(svg).not.toContain("/sao-ke")
    expect(svg).not.toMatch(/000201/)
    expect(svg).not.toMatch(/\b9704\d{2}\b/)
  })

  it("strictly XML-escapes special characters (<>&\"') and never emits double ellipses", () => {
    expect(escapeSvgXml(`<script>alert("x" & 'y')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
    )

    const model = buildTransparencyProofCardModel({
      slug: "test-xss",
      title: `Cứu trợ <script>alert(1)</script> & "Bản Mây" '2026' siêu dài để kiểm tra dấu ba chấm đơn không lặp lại khi cắt dòng`,
      organizerName: `Quỹ <img onerror=alert(1)> & Đối tác`,
      raisedVnd: 10_000_000,
      goalVnd: 50_000_000,
    })

    const squareSvg = renderTransparencyProofCardSvg(model, "square")
    const storySvg = renderTransparencyProofCardSvg(model, "story")

    for (const svg of [squareSvg, storySvg]) {
      expect(svg).not.toContain("<script>")
      expect(svg).not.toContain("<img")
      expect(svg).not.toContain("……")
      expect(svg).toContain("&lt;script&gt;")
      expect(svg).toContain("&amp;")
    }
  })

  it("enforces Decree 13 zero-PII and zero-bank-account scrubbing across all formats while preserving year ranges, dates, and VND amounts in linear time", () => {
    // Preserves year ranges, formatted dates, and VND amounts
    expect(scrubProofCardText("Học bổng năm học 2026-2027 · mục tiêu 300.000.000 ₫ (20/05/2026)", 200)).toBe(
      "Học bổng năm học 2026-2027 · mục tiêu 300.000.000 ₫ (20/05/2026)"
    )

    // Redacts trailing-period, glued STK, dot-grouped, space-grouped (including 2-digit tail), landlines, and currency-suffixed PII
    const leakyCases = [
      { input: "STK 19034567890123.", forbidden: ["19034567890123", "0123"] },
      { input: "STK19034567890123", forbidden: ["19034567890123", "0123"] },
      { input: "Chuyển vào 1903.4567.8901.23", forbidden: ["1903", "4567", "8901", "23"] },
      { input: "Tài khoản 1903 4567 8901 23", forbidden: ["1903", "4567", "8901", "23"] },
      { input: "Tài khoản 19 0345 6789 0123", forbidden: ["19", "0345", "6789", "0123"] },
      { input: "CCCD 001204009999.", forbidden: ["001204009999", "9999"] },
      { input: "CCCD 0012.0304.5678", forbidden: ["0012", "0304", "5678"] },
      { input: "Gọi (024) 3812 3456 ngay", forbidden: ["024", "3812", "3456"] },
      { input: "STK 19034567890123 đ", forbidden: ["19034567890123"] },
      { input: "0912345678 đ", forbidden: ["0912345678"] },
      {
        input: "Liên hệ +84 987 654 321 hoặc donor@example.com",
        forbidden: ["987", "654", "321", "donor@example.com"],
      },
    ]
    for (const { input, forbidden } of leakyCases) {
      const cleaned = scrubProofCardText(input, 200)
      for (const token of forbidden) {
        expect(cleaned, `input=${input}`).not.toContain(token)
      }
    }

    // ReDoS linear-time guard (< 250ms on 50k chars)
    const start = performance.now()
    expect(scrubProofCardText("a.".repeat(25_000), 100)).toBeTruthy()
    expect(scrubProofCardText(`a@${"a.".repeat(15_000)}!`, 100)).toBeTruthy()
    expect(performance.now() - start).toBeLessThan(250)
  })

  it("handles missing or invalid financial totals gracefully without fabricating VND numbers or overlapping text", () => {
    for (const missingRaised of [null, undefined, Number.NaN, -500] as const) {
      const model = buildTransparencyProofCardModel({
        slug: "chien-dich-moi",
        title: "Chiến dịch mới khởi tạo",
        raisedVnd: missingRaised,
        goalVnd: 80_000_000,
      })
      expect(model.raisedVnd).toBeNull()
      expect(model.raisedText).toBeNull()
      expect(model.percent).toBeNull()
      expect(model.showProgressBar).toBe(false)

      const svg = renderTransparencyProofCardSvg(model, "square")
      expect(svg).toContain("Sao kê công khai đang được cập nhật")
      expect(svg).not.toMatch(/>0[\s\u00a0]*₫</)
      expect(svg.replace(/\u00a0/g, " ")).toContain("Mục tiêu: 80.000.000 ₫")

      // Verify clean non-overlapping vertical separation between 2nd pending line and goal line
      const pendingLine2Match = svg.match(/<text x="100" y="(\d+)"[^>]*>Give\.vn<\/text>/)
      const goalMatch = svg
        .replace(/\u00a0/g, " ")
        .match(/<text x="100" y="(\d+)"[^>]*>Mục tiêu: 80\.000\.000 ₫<\/text>/)
      expect(pendingLine2Match).not.toBeNull()
      expect(goalMatch).not.toBeNull()
      expect(Number(goalMatch![1]) - Number(pendingLine2Match![1])).toBeGreaterThanOrEqual(30)
    }

    const noGoalModel = buildTransparencyProofCardModel({
      slug: "khong-muc-tieu",
      title: "Chiến dịch không có tổng",
      raisedVnd: null,
      goalVnd: null,
    })
    expect(noGoalModel.goalText).toBeNull()
    expect(renderTransparencyProofCardSvg(noGoalModel, "story")).toContain(
      TRANSPARENCY_TOTALS_PENDING_COPY.slice(0, 24)
    )
  })

  it("sanitizes unsafe origins, slugs, and export filenames cleanly", () => {
    expect(buildTransparencyVerificationUrl("xay-truong", { origin: "javascript:alert(1)" })).toEqual({
      url: "https://give.vn/chien-dich/xay-truong/sao-ke",
      shortUrl: "give.vn/chien-dich/xay-truong/sao-ke",
    })

    expect(buildTransparencyVerificationUrl("   ", { origin: "https://give.vn" })).toEqual({
      url: "https://give.vn/kiem-tra",
      shortUrl: "give.vn/kiem-tra",
    })

    expect(buildTransparencyProofCardFilename("nuoc-sach-ban-may", "square", "png")).toBe(
      "give-the-minh-bach-nuoc-sach-ban-may-1x1.png"
    )
    expect(buildTransparencyProofCardFilename("nuoc-sach-ban-may", "story", "svg")).toBe(
      "give-the-minh-bach-nuoc-sach-ban-may-9x16.svg"
    )
    expect(TRANSPARENCY_QR_NON_PAYMENT_CAPTION).toBe("Quét để xem sao kê công khai — không phải mã chuyển tiền")
  })

  it("stays strictly browser-local with zero server-only, Supabase, or AI SDK imports", () => {
    const src = readFileSync(resolve(__dirname, "./transparency-proof-card.ts"), "utf8")
    expect(src).not.toMatch(/import\s+["']server-only["']/)
    expect(src).not.toMatch(/from\s+["']@\/server\//)
    expect(src).not.toMatch(/from\s+["']@\/lib\/supabase/)
    expect(src).not.toMatch(/from\s+["']ai["']/)
    expect(src).not.toMatch(/from\s+["']@ai-sdk\//)
  })
})
