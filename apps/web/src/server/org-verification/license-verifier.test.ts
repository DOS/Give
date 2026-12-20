import { describe, expect, it, vi } from "vitest"

import type { DosafeDocForgeryResult } from "@/lib/dosafe-doc-forgery"
import {
  ORG_LICENSE_MAX_UPLOAD_BYTES,
  ORG_VERIFICATION_DISCLAIMER_VI,
  OrgLicenseVerificationReportSchema,
} from "@/lib/org-verification"
import { verifyOrgLicenseImage } from "./license-verifier"

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])
const FIXED_DATE = new Date("2026-12-20T12:00:00.000Z")

const MOCK_PASS_RESULT: DosafeDocForgeryResult = {
  verdict: "PASS",
  finalScore: 0.06,
  layerScores: { classical: 0.04, vlmSemantic: 0.08 },
  extractedHints: {
    amountVnd: null,
    dateVn: null,
    bankHint: null,
    accountLast4: null,
    referenceCodes: [],
  },
  fieldChecks: { red_seal_consistent: true },
  reasons: [],
  reasoningVi: "Ảnh giấy phép đăng ký doanh nghiệp nhất quán, chưa phát hiện chỉnh sửa.",
  tamperRegions: [],
}

describe("verifyOrgLicenseImage", () => {
  it("rejects empty, oversized (> 4 MB), and spoofed non-image files BEFORE calling DOSafe", async () => {
    const detectForgeryMock = vi.fn()

    // Empty file
    const emptyReport = await verifyOrgLicenseImage(
      { bytes: new Uint8Array(0), filename: "gpkd.jpg", mimeType: "image/jpeg" },
      { detectForgeryImpl: detectForgeryMock, now: () => FIXED_DATE }
    )
    expect(OrgLicenseVerificationReportSchema.parse(emptyReport).serviceStatus).toBe("invalid_file")
    expect(emptyReport.overallStatus).toBe("invalid_file")
    expect(emptyReport.disclaimerVi).toBe(ORG_VERIFICATION_DISCLAIMER_VI)

    // Oversized (> 4 MB) valid JPEG header
    const oversized = new Uint8Array(ORG_LICENSE_MAX_UPLOAD_BYTES + 1)
    oversized.set(JPEG_BYTES)
    const bigReport = await verifyOrgLicenseImage(
      { bytes: oversized, filename: "huge-gpkd.jpg", mimeType: "image/jpeg" },
      { detectForgeryImpl: detectForgeryMock, now: () => FIXED_DATE }
    )
    expect(OrgLicenseVerificationReportSchema.parse(bigReport).serviceStatus).toBe("invalid_file")
    expect(bigReport.summaryVi).toContain("4 MB")

    // Spoofed PDF claiming to be JPEG
    const spoofedReport = await verifyOrgLicenseImage(
      { bytes: PDF_BYTES, filename: "fake.jpg", mimeType: "image/jpeg" },
      { detectForgeryImpl: detectForgeryMock, now: () => FIXED_DATE }
    )
    expect(OrgLicenseVerificationReportSchema.parse(spoofedReport).serviceStatus).toBe("invalid_file")
    expect(spoofedReport.summaryVi).toContain("magic bytes")

    expect(detectForgeryMock).not.toHaveBeenCalled()
  })

  it("delegates valid JPEG/PNG/WebP images to DOSafe and returns PASS, REVIEW, and REJECT reports", async () => {
    // JPEG -> PASS (even if caller sent wrong mimeType, magic-byte MIME is passed)
    const passMock = vi.fn().mockResolvedValue({ status: "ok", result: MOCK_PASS_RESULT })
    const passReport = await verifyOrgLicenseImage(
      { bytes: JPEG_BYTES, filename: "gpkd.jpg", mimeType: "application/octet-stream" },
      { detectForgeryImpl: passMock, clientIdSeed: "org-123", now: () => FIXED_DATE }
    )
    expect(passMock).toHaveBeenCalledTimes(1)
    expect(passMock.mock.calls[0][0].mimeType).toBe("image/jpeg")
    expect(passMock.mock.calls[0][0].filename).toBe("business-license.jpg")
    expect(OrgLicenseVerificationReportSchema.parse(passReport)).toMatchObject({
      serviceStatus: "ok",
      overallStatus: "passed",
      tone: "brand",
      checkedAtIso: "2026-12-20T12:00:00.000Z",
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    })

    // PNG -> REVIEW
    const reviewMock = vi.fn().mockResolvedValue({
      status: "ok",
      result: {
        ...MOCK_PASS_RESULT,
        verdict: "REVIEW",
        finalScore: 0.58,
        tamperRegions: [{ x: 12, y: 18, w: 80, h: 30, score: 0.62 }],
      },
    })
    const reviewReport = await verifyOrgLicenseImage(
      { bytes: PNG_BYTES, filename: "qdtl.png" },
      { detectForgeryImpl: reviewMock, now: () => FIXED_DATE }
    )
    expect(reviewMock.mock.calls[0][0].mimeType).toBe("image/png")
    expect(reviewMock.mock.calls[0][0].filename).toBe("business-license.png")
    expect(OrgLicenseVerificationReportSchema.parse(reviewReport).overallStatus).toBe("needs_review")
    expect(reviewReport.tone).toBe("warning")

    // WebP -> REJECT
    const rejectMock = vi.fn().mockResolvedValue({
      status: "ok",
      result: {
        ...MOCK_PASS_RESULT,
        verdict: "REJECT",
        finalScore: 0.94,
        tamperRegions: [{ x: 50, y: 50, w: 120, h: 40, score: 0.95 }],
        reasoningVi: "Vùng tên pháp nhân có dấu hiệu ghép chữ; SĐT 0901234567.",
      },
    })
    const rejectReport = await verifyOrgLicenseImage(
      { bytes: WEBP_BYTES, filename: "gpkd.webp" },
      { detectForgeryImpl: rejectMock, now: () => FIXED_DATE }
    )
    expect(rejectMock.mock.calls[0][0].mimeType).toBe("image/webp")
    expect(rejectMock.mock.calls[0][0].filename).toBe("business-license.webp")
    expect(OrgLicenseVerificationReportSchema.parse(rejectReport).overallStatus).toBe("warning")
    expect(rejectReport.tone).toBe("danger")
    expect(rejectReport.summaryVi).not.toContain("0901234567")
  })

  it("ignores adversarial user-supplied filenames and forwards fixed magic-byte business-license.<ext>", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            verdict: "PASS",
            final_score: 0.05,
            layer_scores: { classical: 0.03, vlm_semantic: 0.07 },
            reasoning_vi: "Hợp lệ.",
            tamper_regions: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
    )

    const cases = [
      {
        bytes: JPEG_BYTES,
        rawFilename: 'evil"\r\nContent-Type: text/html\r\n\r\n<script>.png',
        expectedFilename: "business-license.jpg",
      },
      {
        bytes: PNG_BYTES,
        rawFilename: `../../etc/passwd\u0000${"x".repeat(2000)}.jpg`,
        expectedFilename: "business-license.png",
      },
      {
        bytes: WEBP_BYTES,
        rawFilename: 'license "quoted" \n\t file.jpeg',
        expectedFilename: "business-license.webp",
      },
    ] as const

    for (const testCase of cases) {
      mockFetch.mockClear()
      const report = await verifyOrgLicenseImage(
        { bytes: testCase.bytes, filename: testCase.rawFilename },
        { fetchImpl: mockFetch, clientIdSeed: "org-hygiene", now: () => FIXED_DATE }
      )
      expect(OrgLicenseVerificationReportSchema.parse(report).overallStatus).toBe("passed")
      expect(mockFetch).toHaveBeenCalledTimes(1)
      const body = mockFetch.mock.calls[0][1]?.body
      expect(body).toBeInstanceOf(FormData)
      const uploaded = (body as FormData).get("file")
      expect(uploaded).toBeInstanceOf(File)
      expect((uploaded as File).name).toBe(testCase.expectedFilename)
    }
  })

  it("handles DOSafe timeout, rate_limited, unavailable, skipped, and unexpected throws fail-open", async () => {
    for (const status of ["timeout", "rate_limited", "unavailable", "skipped"] as const) {
      const mock = vi.fn().mockResolvedValue({ status })
      const report = await verifyOrgLicenseImage(
        { bytes: JPEG_BYTES, filename: "gpkd.jpg" },
        { detectForgeryImpl: mock, now: () => FIXED_DATE }
      )
      expect(OrgLicenseVerificationReportSchema.parse(report)).toMatchObject({
        serviceStatus: status,
        overallStatus: "unavailable",
        tone: "neutral",
        dosafe: null,
        disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
      })
    }

    const throwingMock = vi.fn().mockRejectedValue(new Error("unexpected crash"))
    const crashReport = await verifyOrgLicenseImage(
      { bytes: JPEG_BYTES, filename: "gpkd.jpg" },
      { detectForgeryImpl: throwingMock, now: () => FIXED_DATE }
    )
    expect(OrgLicenseVerificationReportSchema.parse(crashReport)).toMatchObject({
      serviceStatus: "unavailable",
      overallStatus: "unavailable",
      dosafe: null,
    })
  })

  it("works end-to-end with real detectDosafeDocForgery via fetchImpl (zero AI Gateway spend)", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          verdict: "PASS",
          final_score: 0.09,
          layer_scores: { classical: 0.05, vlm_semantic: 0.11 },
          reasoning_vi: "Không phát hiện dấu hiệu chỉnh sửa bất thường.",
          tamper_regions: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const report = await verifyOrgLicenseImage(
      { bytes: PNG_BYTES, filename: "gpkd-2026.png" },
      { fetchImpl: mockFetch, clientIdSeed: "org-e2e", now: () => FIXED_DATE }
    )

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.dos.ai/v1/dosafe/detect-doc-forgery")
    expect(OrgLicenseVerificationReportSchema.parse(report).overallStatus).toBe("passed")
  })
})
