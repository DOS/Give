import { describe, expect, it } from "vitest"

import {
  extractPartnerFieldErrors,
  getPartnerScaleLabel,
  getPartnerScaleOptions,
  getPartnerTrackLabel,
  ORGANIZER_GOAL_OPTIONS,
  partnerInquirySchema,
  sanitizeHeaderText,
  SPONSOR_BUDGET_OPTIONS,
} from "./partner-inquiry"

const VALID_SPONSOR = {
  track: "sponsor" as const,
  contactName: "Nguyễn Minh Anh",
  organization: "Công ty Cổ phần ABC",
  email: "Minh.Anh@CongTy.VN",
  phone: "+84 912 345 678",
  scale: "50m_200m" as const,
  notes: "Chúng tôi muốn tài trợ đối ứng 1:1 cho chiến dịch học bổng mùa tựu trường.",
  website: "",
}

const VALID_ORGANIZER = {
  track: "organizer" as const,
  contactName: "Trần Quốc Bảo",
  organization: "Quỹ Nhịp Cầu Yêu Thương",
  email: "bao@nhipcau.org.vn",
  phone: "",
  scale: "recurring_program" as const,
  notes: "Tổ chức chương trình bữa cơm dinh dưỡng hằng tháng cho học sinh vùng cao.",
}

describe("sanitizeHeaderText", () => {
  it("strips CR, LF, and control characters and collapses whitespace", () => {
    expect(sanitizeHeaderText("  Công ty ABC\r\nBcc: attacker@evil.test\t\u0000  ")).toBe(
      "Công ty ABC Bcc: attacker@evil.test"
    )
    expect(sanitizeHeaderText("\r\n\t")).toBe("")
  })
})

describe("partnerInquirySchema", () => {
  it("accepts valid sponsor and organizer payloads and normalizes email/text", () => {
    const sponsor = partnerInquirySchema.safeParse(VALID_SPONSOR)
    expect(sponsor.success).toBe(true)
    if (sponsor.success) {
      expect(sponsor.data.email).toBe("minh.anh@congty.vn")
      expect(sponsor.data.scale).toBe("50m_200m")
      expect(sponsor.data.phone).toBe("+84 912 345 678")
    }

    const organizer = partnerInquirySchema.safeParse(VALID_ORGANIZER)
    expect(organizer.success).toBe(true)
    if (organizer.success) {
      expect(organizer.data.phone).toBe("")
      expect(organizer.data.website).toBe("")
      expect(organizer.data.scale).toBe("recurring_program")
    }
  })

  it("rejects mismatched scale tier across tracks", () => {
    const sponsorWithOrganizerTier = partnerInquirySchema.safeParse({
      ...VALID_SPONSOR,
      scale: "recurring_program",
    })
    expect(sponsorWithOrganizerTier.success).toBe(false)
    if (!sponsorWithOrganizerTier.success) {
      expect(extractPartnerFieldErrors(sponsorWithOrganizerTier.error).scale).toBeTruthy()
    }

    const organizerWithSponsorTier = partnerInquirySchema.safeParse({
      ...VALID_ORGANIZER,
      scale: "under_50m",
    })
    expect(organizerWithSponsorTier.success).toBe(false)
    if (!organizerWithSponsorTier.success) {
      expect(extractPartnerFieldErrors(organizerWithSponsorTier.error).scale).toBeTruthy()
    }
  })

  it("rejects CR/LF injection in email and enforces max email length 254", () => {
    const crlfEmail = partnerInquirySchema.safeParse({
      ...VALID_SPONSOR,
      email: "user@company.vn\r\nBcc: evil@attacker.test",
    })
    expect(crlfEmail.success).toBe(false)
    if (!crlfEmail.success) {
      expect(extractPartnerFieldErrors(crlfEmail.error).email).toBeTruthy()
    }

    const tooLongEmail = partnerInquirySchema.safeParse({
      ...VALID_SPONSOR,
      email: `${"a".repeat(245)}@example.vn`,
    })
    expect(tooLongEmail.success).toBe(false)
    if (!tooLongEmail.success) {
      expect(extractPartnerFieldErrors(tooLongEmail.error).email).toBeTruthy()
    }
  })

  it("validates optional Vietnamese and international phone numbers strictly when present", () => {
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "0912-345-678" }).success).toBe(true)
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "   " }).success).toBe(true)
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "12345" }).success).toBe(false)
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "--------" }).success).toBe(false)
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "0912345678abc" }).success).toBe(false)
    expect(partnerInquirySchema.safeParse({ ...VALID_SPONSOR, phone: "+84912345678\nBcc:x" }).success).toBe(false)
  })

  it("enforces contactName, organization, and notes bounds", () => {
    const invalid = partnerInquirySchema.safeParse({
      track: "sponsor",
      contactName: "A",
      organization: "X",
      email: "not-an-email",
      phone: "123",
      scale: "",
      notes: "Ngắn quá",
    })
    expect(invalid.success).toBe(false)
    if (!invalid.success) {
      const errors = extractPartnerFieldErrors(invalid.error)
      expect(errors.contactName).toBeTruthy()
      expect(errors.organization).toBeTruthy()
      expect(errors.email).toBeTruthy()
      expect(errors.phone).toBeTruthy()
      expect(errors.scale).toBeTruthy()
      expect(errors.notes).toBeTruthy()
    }

    const tooLongNotes = partnerInquirySchema.safeParse({
      ...VALID_SPONSOR,
      notes: "a".repeat(1501),
    })
    expect(tooLongNotes.success).toBe(false)
  })

  it("exposes Vietnamese option catalogs and labels for both tracks", () => {
    expect(SPONSOR_BUDGET_OPTIONS.map((o) => o.value)).toEqual(["under_50m", "50m_200m", "200m_500m", "over_500m"])
    expect(ORGANIZER_GOAL_OPTIONS.map((o) => o.value)).toEqual([
      "under_100m",
      "100m_500m",
      "over_500m",
      "recurring_program",
    ])
    expect(getPartnerScaleOptions("sponsor")).toBe(SPONSOR_BUDGET_OPTIONS)
    expect(getPartnerScaleOptions("organizer")).toBe(ORGANIZER_GOAL_OPTIONS)
    expect(getPartnerScaleLabel("sponsor", "200m_500m")).toContain("200")
    expect(getPartnerScaleLabel("organizer", "recurring_program")).toContain("định kỳ")
    expect(getPartnerTrackLabel("sponsor")).toContain("CSR")
    expect(getPartnerTrackLabel("organizer")).toContain("Nhà tổ chức")
  })
})
