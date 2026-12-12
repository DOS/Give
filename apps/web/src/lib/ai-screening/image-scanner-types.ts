/**
 * Client-safe types, constants, and Zod v4 schemas for the Ephemeral Vision
 * Screenshot Scanner API (`/api/ai-checker/scan-image`, DOS/Give#615).
 *
 * INVARIANT: This module MUST remain pure TypeScript with ZERO imports from
 * `server-only`, `@/server/*`, `@/lib/supabase`, or `ai` so client components
 * can import types and constants safely.
 */

import { z } from "zod"

import type { ScreeningReport } from "./types"

export type TrustScreeningReport = ScreeningReport

/** Matches `apps/web/next.config.ts` and Vercel Functions 4.5 MB body ceiling. */
export const IMAGE_SCAN_MAX_BYTES = 4_500_000

export const IMAGE_SCAN_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export type ImageScanMimeType = (typeof IMAGE_SCAN_ALLOWED_MIME_TYPES)[number]

export const IMAGE_SCAN_SOURCE_KINDS = [
  "fundraising_post",
  "transfer_receipt",
  "statement_screenshot",
  "other",
] as const
export type ImageScanSourceKind = (typeof IMAGE_SCAN_SOURCE_KINDS)[number]

export const IMAGE_SCAN_CONFIDENCE_LEVELS = ["high", "medium", "low"] as const
export type ImageScanConfidence = (typeof IMAGE_SCAN_CONFIDENCE_LEVELS)[number]

export const ExtractedBankAccountSchema = z.object({
  accountNumber: z.string(),
  accountMasked: z.string(),
  bankName: z.string().nullable(),
  bankBin: z.string().nullable(),
  accountHolderName: z.string().nullable(),
})
export type ExtractedBankAccount = z.infer<typeof ExtractedBankAccountSchema>

export const ExtractedPhoneSchema = z.object({
  phone: z.string(),
  phoneMasked: z.string(),
})
export type ExtractedPhone = z.infer<typeof ExtractedPhoneSchema>

export const ImageScanExtractionSchema = z.object({
  sourceKind: z.enum(IMAGE_SCAN_SOURCE_KINDS),
  phones: z.array(ExtractedPhoneSchema),
  bankAccounts: z.array(ExtractedBankAccountSchema),
  organizerName: z.string().nullable(),
  campaignTitle: z.string().nullable(),
  storyExcerpt: z.string().nullable(),
  amountMentionedVnd: z.string().nullable(),
  visualRedFlags: z.array(z.string()),
  confidence: z.enum(IMAGE_SCAN_CONFIDENCE_LEVELS),
  containsNoFundraisingData: z.boolean(),
})
export type ImageScanExtraction = z.infer<typeof ImageScanExtractionSchema>

export const IMAGE_SCAN_ERROR_CODES = [
  "FORBIDDEN_ORIGIN",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "INVALID_IMAGE",
  "RATE_LIMITED",
  "AI_UNAVAILABLE",
  "SCAN_FAILED",
] as const
export type ImageScanErrorCode = (typeof IMAGE_SCAN_ERROR_CODES)[number]

export interface ImageScanResponse {
  ok: true
  extraction: ImageScanExtraction
  report: TrustScreeningReport | null
  message: string
}

export interface ImageScanErrorResponse {
  ok: false
  code: ImageScanErrorCode
  error: string
  retryAfterSeconds?: number
}

export type ImageScanApiResponse = ImageScanResponse | ImageScanErrorResponse
