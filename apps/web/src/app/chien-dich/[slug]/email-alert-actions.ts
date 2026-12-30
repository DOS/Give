"use server"

import { headers } from "next/headers"

import { NEUTRAL_SUBSCRIBE_MESSAGE } from "@/lib/campaign-email-alerts"
import { deriveCampaignAlertClientKey, subscribeToCampaignEmailAlerts } from "@/server/email/campaign-alerts"

export type CampaignEmailAlertActionState =
  { status: "idle" } | { status: "success"; message: string } | { status: "error"; message: string }

/**
 * Zero-login double opt-in email alert subscription action for `/chien-dich/[slug]`
 * (DOS/Give#1178). Works without a DOS.Me session, validates & rate-limits via
 * ephemeral HMAC IP keys, ignores honeypot spam bots silently, and always
 * returns a neutral Vietnamese confirmation message to prevent email enumeration.
 */
export async function subscribeCampaignEmailAlert(
  campaignId: string,
  _state: CampaignEmailAlertActionState,
  formData: FormData
): Promise<CampaignEmailAlertActionState> {
  // Honeypot spam trap: bots that fill the hidden `website` field get a silent
  // neutral success without touching the database or sending any email.
  const honeypot = String(formData.get("website") ?? "").trim()
  if (honeypot.length > 0) {
    return { status: "success", message: NEUTRAL_SUBSCRIBE_MESSAGE }
  }

  const email = String(formData.get("email") ?? "")
  const reqHeaders = await headers()
  const clientKey = deriveCampaignAlertClientKey(reqHeaders)

  const result = await subscribeToCampaignEmailAlerts({
    campaignId,
    email,
    clientKey,
    asyncDelivery: true,
  })

  if (!result.ok) {
    return { status: "error", message: result.message }
  }
  return { status: "success", message: result.message }
}
