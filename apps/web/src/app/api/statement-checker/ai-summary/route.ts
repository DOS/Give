import { NextResponse } from "next/server"

import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import { getMoneyTotals } from "@/lib/statement"
import {
  buildPublicCampaignAiSummaryInput,
  findForbiddenStatementSummaryKey,
  STATEMENT_AI_SUMMARY_MAX_BODY_BYTES,
  StatementAiSummaryApiRequestSchema,
} from "@/lib/statement-ai-summary"
import { fetchStatementBreakdown } from "@/lib/statement-breakdown"
import { dbAs } from "@/lib/supabase-anon"
import {
  checkStatementSummaryRateLimit,
  deriveStatementSummaryClientKey,
  generateStatementAiSummary,
  STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS,
} from "@/server/statement-summary/statement-summary-service"

export const dynamic = "force-dynamic"
export const maxDuration = 90

const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

function normalizeOriginHost(rawOriginOrHost: string | null): string | null {
  if (!rawOriginOrHost) return null
  try {
    const parsed = rawOriginOrHost.includes("://") ? new URL(rawOriginOrHost) : new URL(`https://${rawOriginOrHost}`)
    return parsed.host.toLowerCase()
  } catch {
    return null
  }
}

function isSameOriginRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase()
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false
  }

  const originHeader = request.headers.get("origin")
  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (!originHeader || !hostHeader) {
    return false
  }

  const originHost = normalizeOriginHost(originHeader)
  const expectedHost = normalizeOriginHost(hostHeader.split(",")[0]?.trim() ?? null)
  return Boolean(originHost && expectedHost && originHost === expectedHost)
}

async function readBoundedJsonBody(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; reason: "payload_too_large" | "invalid_json" }> {
  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader)
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false, reason: "payload_too_large" }
    }
  }

  if (!request.body) {
    return { ok: false, reason: "invalid_json" }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        totalBytes += value.byteLength
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined)
          return { ok: false, reason: "payload_too_large" }
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  try {
    const rawText = new TextDecoder().decode(merged)
    return { ok: true, data: JSON.parse(rawText) }
  } catch {
    return { ok: false, reason: "invalid_json" }
  }
}

export async function POST(request: Request) {
  let clientKey: string
  try {
    clientKey = deriveStatementSummaryClientKey(request.headers)
  } catch {
    return NextResponse.json(
      {
        error: "server_misconfigured",
        messageVi: "Tính năng tóm tắt sao kê bằng AI chưa được cấu hình khóa bảo mật trên máy chủ.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    )
  }

  if (!isSameOriginRequest(request)) {
    const crossOriginRateLimit = await checkStatementSummaryRateLimit(clientKey, {
      includeGlobalCap: false,
    })
    if (!crossOriginRateLimit.allowed && crossOriginRateLimit.reason === "store_unavailable") {
      return NextResponse.json(
        {
          error: "rate_limit_store_unavailable",
          messageVi: "Hệ thống bảo vệ lưu lượng AI đang bảo trì. Vui lòng thử lại sau ít phút.",
        },
        { status: 503, headers: NO_STORE_HEADERS }
      )
    }
    if (!crossOriginRateLimit.allowed) {
      return NextResponse.json(
        {
          error: "rate_limited",
          retryAfterSeconds: crossOriginRateLimit.retryAfterSeconds,
          messageVi: `Bạn đã dùng quá giới hạn tóm tắt sao kê bằng AI (${STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS} lần mỗi 15 phút). Vui lòng thử lại sau ${crossOriginRateLimit.retryAfterSeconds} giây.`,
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(crossOriginRateLimit.retryAfterSeconds),
          },
        }
      )
    }
    return NextResponse.json(
      {
        error: "cross_origin_forbidden",
        messageVi: "Yêu cầu bị từ chối do không cùng tên miền Give.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    )
  }

  const bodyResult = await readBoundedJsonBody(request, STATEMENT_AI_SUMMARY_MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    if (bodyResult.reason === "payload_too_large") {
      return NextResponse.json(
        {
          error: "payload_too_large",
          messageVi: "Dữ liệu gửi lên vượt quá giới hạn 4 KB cho phép.",
        },
        { status: 413, headers: NO_STORE_HEADERS }
      )
    }
    return NextResponse.json(
      {
        error: "invalid_json",
        messageVi: "Dữ liệu yêu cầu không đúng định dạng JSON.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    )
  }

  const forbiddenKey = findForbiddenStatementSummaryKey(bodyResult.data)
  if (forbiddenKey) {
    return NextResponse.json(
      {
        error: "forbidden_pii_field",
        field: forbiddenKey,
        messageVi:
          "Tuyệt đối không gửi dòng giao dịch, nội dung chuyển khoản, tên người ủng hộ, số tài khoản hoặc tên tệp lên máy chủ.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    )
  }

  const parsedRequest = StatementAiSummaryApiRequestSchema.safeParse(bodyResult.data)
  if (!parsedRequest.success) {
    return NextResponse.json(
      {
        error: "invalid_payload",
        messageVi: parsedRequest.error.issues[0]?.message ?? "Dữ liệu tổng hợp sao kê không hợp lệ.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    )
  }

  const rateLimit = await checkStatementSummaryRateLimit(clientKey)
  if (!rateLimit.allowed && rateLimit.reason === "store_unavailable") {
    return NextResponse.json(
      {
        error: "rate_limit_store_unavailable",
        messageVi: "Hệ thống bảo vệ lưu lượng AI đang bảo trì. Vui lòng thử lại sau ít phút.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    )
  }

  if (!rateLimit.allowed) {
    const messageVi =
      rateLimit.reason === "global_daily_cap_exceeded"
        ? "Hệ thống tóm tắt sao kê bằng AI đã đạt hạn mức toàn sàn trong ngày. Vui lòng thử lại sau."
        : `Bạn đã dùng quá giới hạn tóm tắt sao kê bằng AI (${STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS} lần mỗi 15 phút). Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`
    return NextResponse.json(
      {
        error: "rate_limited",
        reason: rateLimit.reason,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        messageVi,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    )
  }

  if (parsedRequest.data.mode === "public_campaign") {
    const db = await dbAs()
    const campaign = await getCampaignBySlug(db, parsedRequest.data.slug)
    if (!campaign || !isPublicStatus(campaign.status)) {
      return NextResponse.json(
        {
          error: "campaign_not_found",
          messageVi: "Không tìm thấy chiến dịch công khai này.",
        },
        { status: 404, headers: NO_STORE_HEADERS }
      )
    }

    const [totals, breakdown] = await Promise.all([
      getMoneyTotals(db, campaign.id),
      fetchStatementBreakdown(db, campaign.id).catch(() => null),
    ])

    if (!totals) {
      return NextResponse.json(
        {
          error: "statement_not_found",
          messageVi: "Chưa có dữ liệu tổng hợp sao kê cho chiến dịch này.",
        },
        { status: 404, headers: NO_STORE_HEADERS }
      )
    }

    const campaignSummaryInput = buildPublicCampaignAiSummaryInput({
      campaign,
      totals,
      breakdown,
    })
    const summary = await generateStatementAiSummary(campaignSummaryInput)
    return NextResponse.json({ summary }, { status: 200, headers: NO_STORE_HEADERS })
  }

  const summary = await generateStatementAiSummary(parsedRequest.data)
  return NextResponse.json({ summary }, { status: 200, headers: NO_STORE_HEADERS })
}
