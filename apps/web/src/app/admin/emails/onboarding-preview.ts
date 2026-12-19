import "server-only"

import {
  ONBOARDING_EMAIL_KINDS,
  ONBOARDING_EMAIL_LABELS,
  type OnboardingEmailKind,
} from "@/lib/admin-ops-health-workbench"
import { DEFAULT_EMAIL_FROM, emailLinkOrigin } from "@/server/email/provider"
import { renderEmail, type OutboxEmail } from "@/server/email/templates"

/** Fixed non-PII sample display name used for the server-rendered organizer preview. */
export const SAMPLE_ONBOARDING_DISPLAY_NAME = "Nguyễn Minh Anh"
const DEFAULT_PREVIEW_ORIGIN = "https://give.vn"

const ONBOARDING_TRIGGER_SUMMARIES: Readonly<Record<OnboardingEmailKind, string>> = {
  give_welcome: "Gửi 1 lần sau khi tài khoản đăng nhập Give.vn lần đầu.",
  organizer_welcome: "Gửi 1 lần khi người dùng bắt đầu tổ chức chiến dịch trên Give.vn.",
}

export interface OnboardingEmailPreview {
  kind: OnboardingEmailKind
  label: string
  triggerSummary: string
  from: string
  subject: string
  html: string
  text: string
}

export interface BuildOnboardingPreviewOptions {
  origin?: string
  from?: string
  sampleDisplayName?: string
}

function sampleOutboxEmail(kind: OnboardingEmailKind, sampleDisplayName: string): OutboxEmail {
  return {
    id: `preview-${kind}`,
    kind,
    category: "transactional",
    // Never read by renderEmail() and never rendered in the preview; kept empty so no raw email string exists.
    to_email: "",
    payload: kind === "organizer_welcome" ? { display_name: sampleDisplayName } : {},
    attempt: 1,
    idempotency_key: `preview:${kind}`,
    unsubscribe_token: null,
    reference_code: null,
    tracking_token: null,
    stop_token: null,
  }
}

/**
 * Generates safe, read-only server-side previews for both Give.vn onboarding
 * email templates (`give_welcome` & `organizer_welcome`) using the live
 * `renderEmail()` renderer with fixed non-PII sample data (DOS/Give#968).
 */
export function buildOnboardingEmailPreviews(
  options: BuildOnboardingPreviewOptions = {}
): readonly OnboardingEmailPreview[] {
  const origin = options.origin?.trim() || emailLinkOrigin() || DEFAULT_PREVIEW_ORIGIN
  const from = options.from?.trim() || DEFAULT_EMAIL_FROM
  const sampleDisplayName = options.sampleDisplayName ?? SAMPLE_ONBOARDING_DISPLAY_NAME

  return ONBOARDING_EMAIL_KINDS.map((kind) => {
    const rendered = renderEmail(sampleOutboxEmail(kind, sampleDisplayName), origin)
    return {
      kind,
      label: ONBOARDING_EMAIL_LABELS[kind],
      triggerSummary: ONBOARDING_TRIGGER_SUMMARIES[kind],
      from,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    }
  })
}
