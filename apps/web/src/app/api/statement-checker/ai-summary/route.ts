import { NextResponse, type NextRequest } from "next/server"

import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import { getMoneyTotals } from "@/lib/statement"
import {
  buildPublicCampaignAiSummaryInput,
  findForbiddenStatementSummaryKey,
  STATEMENT_AI_SUMMARY_MAX_BODY_BYTES,
  StatementAiSummaryApiRequestSchema,
} from "@/lib/statement-ai-summary"
import { fetchStatementBreakdown } from "@/lib/statement-breakdown"
import { dbAs } from "@/lib/supabase"
import { isSameOriginRequest, readBoundedJsonBody } from "@/server/dosclaw-chat"
import {
  checkStatementSummaryRateLimit,
  deriveStatementSummaryClientKey,
  generateStatementAiSummary,
  isDosClawConfigured,
  STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS,
} from "@/server/statement-summary/statement-summary-service"

export const dynamic = "force-dynamic"
export const maxDuration = 90

const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

function bodyErrorMessageVi(error: string, status: 400 | 413 | 415): string {
  if (status === 413 || error === "payload_too_large") {
    return "Dữ liệu gửi lên vượt quá giới hạn 4 KB cho phép."
  }
  if (status === 415 || error === "unsupported_media_type") {
    return "Định dạng yêu cầu không hợp lệ (cần Content-Type: application/json)."
  }
  if (error === "invalid_json" || error === "invalid_body") {
    return "Dữ liệu yêu cầu không đúng định dạng JSON."
  }
  return "Dữ liệu tổng hợp sao kê không hợp lệ."
}

export async function POST(request: NextRequest) {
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
    if (!crossOriginRateLimit.allowed && crossOriginRateLimit.scope === "store_unavailable") {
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
    return NextResponse.json(
      {
        error: bodyResult.error,
        messageVi: bodyErrorMessageVi(bodyResult.error, bodyResult.status),
      },
      { status: bodyResult.status, headers: NO_STORE_HEADERS }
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

  const dosClawConfigured = isDosClawConfigured()
  let rateLimit = await checkStatementSummaryRateLimit(clientKey, {
    includeGlobalCap: dosClawConfigured,
  })
  let forceDeterministic = !dosClawConfigured

  if (!rateLimit.allowed && rateLimit.scope === "global") {
    forceDeterministic = true
    rateLimit = await checkStatementSummaryRateLimit(clientKey, {
      includeGlobalCap: false,
    })
  }

  if (!rateLimit.allowed && rateLimit.scope === "client") {
    return NextResponse.json(
      {
        error: "rate_limited",
        scope: rateLimit.scope,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        messageVi: `Bạn đã dùng quá giới hạn tóm tắt sao kê bằng AI (${STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS} lần mỗi 15 phút). Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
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

  if (!rateLimit.allowed) {
    forceDeterministic = true
  }

  if (parsedRequest.data.mode === "public_campaign") {
    let campaign
    let totals
    let breakdown
    try {
      const db = dbAs()
      campaign = await getCampaignBySlug(db, parsedRequest.data.slug)
      if (!campaign || !isPublicStatus(campaign.status)) {
        return NextResponse.json(
          {
            error: "campaign_not_found",
            messageVi: "Không tìm thấy chiến dịch công khai này.",
          },
          { status: 404, headers: NO_STORE_HEADERS }
        )
      }

      ;[totals, breakdown] = await Promise.all([
        getMoneyTotals(db, campaign.id),
        fetchStatementBreakdown(db, campaign.id).catch(() => null),
      ])
    } catch {
      return NextResponse.json(
        {
          error: "statement_lookup_unavailable",
          messageVi: "Hệ thống sao kê tạm thời gián đoạn. Vui lòng thử lại sau ít phút.",
        },
        { status: 503, headers: NO_STORE_HEADERS }
      )
    }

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
    const summary = await generateStatementAiSummary(campaignSummaryInput, {
      forceDeterministic,
    })
    return NextResponse.json({ summary }, { status: 200, headers: NO_STORE_HEADERS })
  }

  const summary = await generateStatementAiSummary(parsedRequest.data, {
    forceDeterministic,
  })
  return NextResponse.json({ summary }, { status: 200, headers: NO_STORE_HEADERS })
}
