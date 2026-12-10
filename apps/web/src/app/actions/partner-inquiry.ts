"use server"

import { headers } from "next/headers"

import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import {
  extractPartnerFieldErrors,
  PARTNER_INQUIRY_SUCCESS_MESSAGE,
  partnerInquirySchema,
  type PartnerInquiryResult,
} from "@/lib/partner-inquiry"
import { checkPartnerInquiryRateLimit, derivePartnerInquiryClientKey } from "@/server/partners/inquiry-rate-limit"
import { sendPartnerInquiry } from "@/server/partners/send-inquiry"

function readFormText(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
}

export async function submitPilotInquiry(
  _prevState: PartnerInquiryResult | null,
  formData: FormData
): Promise<PartnerInquiryResult> {
  // Honeypot guard: silently succeed without spending rate-limit capacity or
  // touching the email transport when automated bots fill the hidden field.
  const honeypot = readFormText(formData, "website")
  if (honeypot.length > 0) {
    return {
      ok: true,
      message: PARTNER_INQUIRY_SUCCESS_MESSAGE,
      submittedAt: Date.now(),
    }
  }

  const requestHeaders = await headers()
  const clientKey = derivePartnerInquiryClientKey(requestHeaders)
  const limit = checkPartnerInquiryRateLimit(clientKey)
  if (!limit.allowed) {
    return {
      ok: false,
      message: `Bạn vừa gửi nhiều yêu cầu liên tiếp. Vui lòng thử lại sau ít phút hoặc gửi email trực tiếp tới ${GIVE_CONTACT_EMAIL}.`,
      submittedAt: Date.now(),
    }
  }

  const rawPayload = {
    track: readFormText(formData, "track"),
    contactName: readFormText(formData, "contactName"),
    organization: readFormText(formData, "organization"),
    email: readFormText(formData, "email"),
    phone: readFormText(formData, "phone"),
    scale: readFormText(formData, "scale"),
    notes: readFormText(formData, "notes"),
    website: "",
  }

  const parsed = partnerInquirySchema.safeParse(rawPayload)
  if (!parsed.success) {
    return {
      ok: false,
      message: "Vui lòng kiểm tra lại các thông tin được đánh dấu bên dưới.",
      fieldErrors: extractPartnerFieldErrors(parsed.error),
      submittedAt: Date.now(),
    }
  }

  try {
    const dispatch = await sendPartnerInquiry(parsed.data)
    if (!dispatch.ok) {
      return {
        ok: false,
        message: `Hiện chưa thể gửi đăng ký tự động. Vui lòng thử lại sau hoặc gửi email trực tiếp tới ${GIVE_CONTACT_EMAIL}.`,
        submittedAt: Date.now(),
      }
    }
  } catch {
    console.error("partner inquiry action: unexpected dispatch error", {
      track: parsed.data.track,
    })
    return {
      ok: false,
      message: `Hiện chưa thể gửi đăng ký tự động. Vui lòng thử lại sau hoặc gửi email trực tiếp tới ${GIVE_CONTACT_EMAIL}.`,
      submittedAt: Date.now(),
    }
  }

  return {
    ok: true,
    message: PARTNER_INQUIRY_SUCCESS_MESSAGE,
    submittedAt: Date.now(),
  }
}
