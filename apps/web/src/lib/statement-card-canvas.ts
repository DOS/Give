import {
  buildCampaignDossierCardModel,
  renderCampaignDossierCardCanvas,
  type CampaignDossierCardInput,
  type CampaignDossierCardMetric,
  type CampaignDossierCardModel,
} from "./campaign-dossier-card-canvas"
import { encodeQrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and browser-local Canvas 2D renderer for the
 * `/chien-dich/[slug]/sao-ke` 1080x1080 PNG Statement Transparency Card
 * (Give v119D, DOS/Give#1591).
 *
 * Money parsing, reconciliation caveats, the `<= 99%` explained cap, non-VND
 * handling, and the Decree 13 / `GV...` / `#1208` screens all come from the
 * Decree 93 dossier card, so both cards always report the same ledger the same
 * way. This module only swaps in statement copy, the statement URL and QR, and
 * the filename. It adds no user-supplied text of its own: the only variable
 * part is the slug the dossier builder already validated.
 */

export const STATEMENT_CARD_SIZE = 1080 as const
export const STATEMENT_CARD_EYEBROW = "SAO KÊ CÔNG KHAI"
export const STATEMENT_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const STATEMENT_CARD_QR_CAPTION = "Quét để mở sao kê công khai, không phải mã chuyển tiền"
export const STATEMENT_CARD_DISCLAIMER =
  "Give không giữ tiền · 0% phí nền tảng. Số liệu tổng hợp từ sao kê công khai của tài khoản nhận; không phải kiểm toán độc lập, tư vấn pháp lý hay chứng từ thuế."

/** Labels match the received / spent / refunded / remaining totals on the statement page. */
const METRIC_LABELS = ["ĐÃ NHẬN (VND)", "ĐÃ CHI (VND)", "ĐÃ HOÀN (VND)", "CÒN LẠI (VND)"] as const

/** Public aggregates only: donor data, account numbers, memos, and `GV...` codes have no field here. */
export type StatementCardInput = Pick<
  CampaignDossierCardInput,
  | "campaignTitle"
  | "slug"
  | "organizerName"
  | "organizerVerified"
  | "organizerKindLabel"
  | "asset"
  | "isNonVndCampaign"
  | "excludedNonVndCount"
  | "paidVnd"
  | "disbursedVnd"
  | "refundedVnd"
  | "remainingVnd"
  | "explainedOutVnd"
  | "unexplainedOutVnd"
  | "unexplainedOutCount"
  | "disbursementsExplainedPercent"
  | "lastStatementAt"
  | "generatedAt"
  | "origin"
> & {
  readonly isReconciled: boolean
}

export interface StatementCardModel extends Omit<CampaignDossierCardModel, "canonicalReportUrl" | "shortReportUrl"> {
  readonly canonicalStatementUrl: string
  readonly shortStatementUrl: string
}

/** The dossier builder's own copy sends readers to the dossier; this card sends them to the statement. */
function toStatementCopy(text: string): string {
  return text.replace("trên hồ sơ gốc", "trên sao kê gốc").replace("trên hồ sơ trực tuyến", "trên sao kê trực tuyến")
}

/**
 * Builds the statement card model. Returns `null` (fail-closed) when the slug is
 * invalid or the assembled copy fails the dossier builder's safety gate.
 */
export function buildStatementCardModel(input: StatementCardInput): StatementCardModel | null {
  const base = buildCampaignDossierCardModel(input)
  if (!base) return null

  const { canonicalReportUrl, shortReportUrl, ...shared } = base
  const canonicalStatementUrl = canonicalReportUrl.replace(/\/bao-cao$/, "/sao-ke")
  const shortStatementUrl = shortReportUrl.replace(/\/bao-cao$/, "/sao-ke")
  const relabel = (index: 0 | 1 | 2 | 3): CampaignDossierCardMetric => ({
    ...base.metrics[index],
    label: METRIC_LABELS[index],
  })

  return {
    ...shared,
    eyebrow: STATEMENT_CARD_EYEBROW,
    metaLine: base.metaLine.replace(shortReportUrl, shortStatementUrl),
    metrics: [relabel(0), relabel(1), relabel(2), relabel(3)],
    explainedSummary: { ...base.explainedSummary, subText: toStatementCopy(base.explainedSummary.subText) },
    caveatLines: base.caveatLines.map(toStatementCopy),
    canonicalStatementUrl,
    shortStatementUrl,
    qr: encodeQrMatrix(canonicalStatementUrl),
    qrEyebrow: STATEMENT_CARD_QR_EYEBROW,
    qrCaption: STATEMENT_CARD_QR_CAPTION,
    disclaimerLine: STATEMENT_CARD_DISCLAIMER,
    footerLine: `${shortStatementUrl} · Sao kê công khai`,
    filename: `give-sao-ke-${base.slug}.png`,
  }
}

/** Renders the 1080x1080 card with the shared dossier layout. Returns `false` without a 2D context. */
export function renderStatementCardCanvas(canvas: HTMLCanvasElement, model: StatementCardModel): boolean {
  const { canonicalStatementUrl, shortStatementUrl, ...shared } = model
  return renderCampaignDossierCardCanvas(canvas, {
    ...shared,
    canonicalReportUrl: canonicalStatementUrl,
    shortReportUrl: shortStatementUrl,
  })
}
