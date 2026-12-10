import { z } from "zod"

export const PARTNER_TRACKS = ["sponsor", "organizer"] as const
export type PartnerTrack = (typeof PARTNER_TRACKS)[number]

export interface PartnerScaleOption<T extends string = string> {
  readonly value: T
  readonly label: string
}

export const SPONSOR_BUDGET_OPTIONS = [
  { value: "under_50m", label: "Dưới 50 triệu ₫" },
  { value: "50m_200m", label: "50 – 200 triệu ₫" },
  { value: "200m_500m", label: "200 – 500 triệu ₫" },
  { value: "over_500m", label: "Trên 500 triệu ₫" },
] as const satisfies readonly PartnerScaleOption[]

export const ORGANIZER_GOAL_OPTIONS = [
  { value: "under_100m", label: "Dưới 100 triệu ₫" },
  { value: "100m_500m", label: "100 – 500 triệu ₫" },
  { value: "over_500m", label: "Trên 500 triệu ₫" },
  { value: "recurring_program", label: "Chương trình định kỳ dài hạn" },
] as const satisfies readonly PartnerScaleOption[]

export type SponsorBudgetTier = (typeof SPONSOR_BUDGET_OPTIONS)[number]["value"]
export type OrganizerGoalTier = (typeof ORGANIZER_GOAL_OPTIONS)[number]["value"]
export type PartnerScaleTier = SponsorBudgetTier | OrganizerGoalTier

export const SPONSOR_BUDGET_VALUES = [
  "under_50m",
  "50m_200m",
  "200m_500m",
  "over_500m",
] as const satisfies readonly SponsorBudgetTier[]

export const ORGANIZER_GOAL_VALUES = [
  "under_100m",
  "100m_500m",
  "over_500m",
  "recurring_program",
] as const satisfies readonly OrganizerGoalTier[]

export const PARTNER_INQUIRY_FIELDS = [
  "track",
  "contactName",
  "organization",
  "email",
  "phone",
  "scale",
  "notes",
] as const

export type PartnerInquiryField = (typeof PARTNER_INQUIRY_FIELDS)[number]

export interface PartnerInquiryResult {
  ok: boolean
  message?: string
  fieldErrors?: Partial<Record<PartnerInquiryField, string>>
  submittedAt?: number
}

export const PARTNER_INQUIRY_SUCCESS_MESSAGE =
  "Cảm ơn bạn đã gửi thông tin. Đội ngũ Give sẽ liên hệ trong 1–2 ngày làm việc."

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g
const HAS_CONTROL_OR_NEWLINE = /[\u0000-\u001f\u007f-\u009f]/
const PHONE_ALLOWED_CHARS = /^[+\d\s-]+$/
const NOTES_DISALLOWED_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g

/**
 * Strips CR, LF, and control characters, collapses consecutive whitespace to a
 * single space, and trims — safe for single-line email headers and display names.
 */
export function sanitizeHeaderText(value: string): string {
  return value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim()
}

const contactNameSchema = z
  .string({ error: "Vui lòng nhập họ tên người liên hệ." })
  .transform((value) => sanitizeHeaderText(value))
  .pipe(
    z
      .string()
      .min(2, "Vui lòng nhập họ tên người liên hệ (tối thiểu 2 ký tự).")
      .max(100, "Họ tên người liên hệ tối đa 100 ký tự.")
  )

const organizationSchema = z
  .string({ error: "Vui lòng nhập tên tổ chức hoặc doanh nghiệp." })
  .transform((value) => sanitizeHeaderText(value))
  .pipe(
    z
      .string()
      .min(2, "Vui lòng nhập tên tổ chức hoặc doanh nghiệp (tối thiểu 2 ký tự).")
      .max(120, "Tên tổ chức hoặc doanh nghiệp tối đa 120 ký tự.")
  )

const emailSchema = z
  .string({ error: "Vui lòng nhập email công việc." })
  .refine((value) => !HAS_CONTROL_OR_NEWLINE.test(value), {
    message: "Email không hợp lệ.",
  })
  .transform((value) => value.trim().toLowerCase())
  .pipe(
    z
      .string()
      .min(1, "Vui lòng nhập email công việc.")
      .max(254, "Email tối đa 254 ký tự.")
      .email("Vui lòng nhập địa chỉ email hợp lệ (ví dụ: ten@congty.vn).")
  )

const phoneSchema = z
  .string()
  .optional()
  .default("")
  .refine((value) => !HAS_CONTROL_OR_NEWLINE.test(value), {
    message: "Số điện thoại không hợp lệ.",
  })
  .transform((value) => value.trim())
  .refine(
    (value) => {
      if (value === "") return true
      if (value.length < 8 || value.length > 20) return false
      if (!PHONE_ALLOWED_CHARS.test(value)) return false
      const digits = value.replace(/\D/g, "")
      return digits.length >= 8 && digits.length <= 15
    },
    {
      message: "Số điện thoại gồm 8–20 ký tự, chỉ chứa chữ số, dấu cách, + hoặc -.",
    }
  )

const notesSchema = z
  .string({ error: "Vui lòng mô tả ngắn nhu cầu thí điểm." })
  .transform((value) => value.replace(/\r\n?/g, "\n").replace(NOTES_DISALLOWED_CONTROL, "").trim())
  .pipe(
    z
      .string()
      .min(10, "Vui lòng chia sẻ ngắn mục tiêu hoặc nhu cầu (tối thiểu 10 ký tự).")
      .max(1500, "Nội dung tối đa 1.500 ký tự.")
  )

const websiteHoneypotSchema = z.string().optional().default("")

const baseFields = {
  contactName: contactNameSchema,
  organization: organizationSchema,
  email: emailSchema,
  phone: phoneSchema,
  notes: notesSchema,
  website: websiteHoneypotSchema,
}

const sponsorInquirySchema = z.object({
  track: z.literal("sponsor"),
  scale: z.enum(SPONSOR_BUDGET_VALUES, {
    error: "Vui lòng chọn ngân sách đối ứng dự kiến.",
  }),
  ...baseFields,
})

const organizerInquirySchema = z.object({
  track: z.literal("organizer"),
  scale: z.enum(ORGANIZER_GOAL_VALUES, {
    error: "Vui lòng chọn quy mô gây quỹ dự kiến.",
  }),
  ...baseFields,
})

export const partnerInquirySchema = z.discriminatedUnion("track", [sponsorInquirySchema, organizerInquirySchema], {
  error: "Vui lòng chọn nhóm đối tác hợp lệ.",
})

export type PartnerInquiryInput = z.infer<typeof partnerInquirySchema>

export function getPartnerScaleOptions(track: PartnerTrack): readonly PartnerScaleOption[] {
  return track === "sponsor" ? SPONSOR_BUDGET_OPTIONS : ORGANIZER_GOAL_OPTIONS
}

export function getPartnerScaleLabel(track: PartnerTrack, scale: string): string {
  const match = getPartnerScaleOptions(track).find((option) => option.value === scale)
  return match?.label ?? sanitizeHeaderText(scale)
}

export function getPartnerTrackLabel(track: PartnerTrack): string {
  return track === "sponsor" ? "Tài trợ đối ứng CSR" : "Nhà tổ chức / KOL"
}

const FIELD_SET = new Set<string>(PARTNER_INQUIRY_FIELDS)

export function extractPartnerFieldErrors(error: z.ZodError): Partial<Record<PartnerInquiryField, string>> {
  const fieldErrors: Partial<Record<PartnerInquiryField, string>> = {}
  for (const issue of error.issues) {
    const key = issue.path[0]
    if (typeof key === "string" && FIELD_SET.has(key)) {
      const field = key as PartnerInquiryField
      if (!fieldErrors[field]) {
        fieldErrors[field] = issue.message
      }
    }
  }
  return fieldErrors
}
