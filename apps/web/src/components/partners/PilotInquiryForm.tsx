import { submitPilotInquiry } from "@/app/actions/partner-inquiry"
import type { PartnerTrack } from "@/lib/partner-inquiry"

import { PilotInquiryFormClient, type PartnerInquiryAction } from "./PilotInquiryFormClient"

export type { PartnerInquiryAction } from "./PilotInquiryFormClient"

export interface PilotInquiryFormProps {
  track: PartnerTrack
  id?: string
  action?: PartnerInquiryAction
  initialSearch?: string
}

/**
 * Reusable partner pilot inquiry form for `/doanh-nghiep` and `/don-vi-to-chuc`.
 *
 * Kept as a Server Component wrapper so callers can render `<PilotInquiryForm track="..." />`
 * directly without wiring the Server Action prop manually, while keeping the
 * `"use client"` interactive form completely isolated from `src/server` modules
 * (`client-boundary.test.ts`).
 */
export function PilotInquiryForm({ track, id, action = submitPilotInquiry, initialSearch }: PilotInquiryFormProps) {
  return <PilotInquiryFormClient track={track} id={id} action={action} initialSearch={initialSearch} />
}
