import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * Plain-language guard for primary public UI surfaces (DOS/Give#1027 UX Wave 1B,
 * expanded in DOS/Give#1052 UX Wave 3D, DOS/Give#1062 UX Wave 3E,
 * DOS/Give#1072 UX Wave 4A & 4C, DOS/Give#1083 UX Wave 5B & 5C,
 * DOS/Give#1094 UX Wave 6A, DOS/Give#1105 UX Waves 7A–7C,
 * DOS/Give#1116 UX Waves 8A–8C, DOS/Give#1127 Give v78 surfaces,
 * and DOS/Give#1140 Give v79A plain-Vietnamese surfaces).
 *
 * Scans visible JSX text, string literals, and template literals in primary public
 * donor/organizer surfaces (excluding comments, import/export specifiers, TypeScript
 * type annotations, equality enum discriminators like `channel === "tingee"`, and
 * technical non-visible JSX attributes like `className`/`href`) so internal
 * fintech/vendor/implementation jargon never regresses into everyday UI.
 *
 * `TrustLine.tsx` is explicitly allowed one quiet `Nghị định 93` link to `/minh-bach`
 * among the Wave 1B homepage/chrome surfaces; `/bao-mat` maintains its own dedicated
 * `FORBIDDEN_JARGON_REGEX` legal-policy guard in `app/bao-mat/page.test.ts`.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const WAVE_1B_HOME_CHROME_SURFACES = [
  "app/page.tsx",
  "app/HomeContent.tsx",
  "components/layout/SiteHeader.tsx",
  "components/CampaignCard.tsx",
  "components/home/FeaturedReceipt.tsx",
  "components/demo/SampleFeaturedReceipt.tsx",
  "components/ui/TrustLine.tsx",
] as const

const PRIMARY_PUBLIC_SURFACES = [
  ...WAVE_1B_HOME_CHROME_SURFACES,
  "app/opengraph-image.tsx",
  "components/TransferDetails.tsx",
  "app/quan-ly/sao-ke/page.tsx",
  "app/quan-ly/sao-ke/UploadForm.tsx",
  "app/quan-ly/sao-ke/ReceiptForgeryVerifier.tsx",
  "app/chien-dich/[slug]/sao-ke/page.tsx",
  "app/quan-ly/dong-gop/page.tsx",
  "app/kiem-tra-sao-ke/page.tsx",
  "app/kiem-tra-sao-ke/opengraph-image.tsx",
  "app/don-vi-to-chuc/page.tsx",
  "app/don-vi-to-chuc/opengraph-image.tsx",
  "app/don-vi-to-chuc/OrganizerCommitteePitchCard.tsx",
  "app/nha-sang-tao/page.tsx",
  "app/nha-sang-tao/FoundingCreatorPlaybookSwitcher.tsx",
  "app/nha-sang-tao/loading.tsx",
  "app/nha-sang-tao/error.tsx",
  "lib/founding-creator-verticals.ts",
  "app/doanh-nghiep/page.tsx",
  "app/doanh-nghiep/opengraph-image.tsx",
  "lib/organizer-committee-pitch.ts",
  "app/de-xuat-csr/page.tsx",
  "app/de-xuat-csr/opengraph-image.tsx",
  "components/partners/PartnerFaqAccordion.tsx",
  "lib/csr-proposal.ts",
  "app/kiem-tra-sao-ke/StatementCheckerClient.tsx",
  "components/statement/StatementAiSummaryCard.tsx",
  "app/tro-ly/page.tsx",
  "app/tro-ly/opengraph-image.tsx",
  "app/tro-ly/AssistantPageClient.tsx",
  "components/assistant/DosClawChatPanel.tsx",
  "app/to-chuc/page.tsx",
  "app/to-chuc/OrganizerFilterSheet.tsx",
  "app/u/[handle]/page.tsx",
  "app/u/[handle]/OrganizerCampaignsFilter.tsx",
  "app/u/[handle]/opengraph-image.tsx",
  "app/nghi-dinh-93/page.tsx",
  "app/nghi-dinh-93/opengraph-image.tsx",
  "app/du-toan/page.tsx",
  "app/du-toan/opengraph-image.tsx",
  "app/tao-poster-qr/page.tsx",
  "app/tao-poster-qr/PosterStudioClient.tsx",
  "app/tao-poster-qr/opengraph-image.tsx",
  "lib/decree-93-checklist.ts",
  "app/danh-muc/page.tsx",
  "app/danh-muc/[slug]/page.tsx",
  "app/danh-muc/[slug]/CategoryFilterSheet.tsx",
  "app/gioi-thieu/page.tsx",
  "app/gioi-thieu/opengraph-image.tsx",
  "app/lien-he/page.tsx",
  "app/minh-bach/page.tsx",
  "app/minh-bach/opengraph-image.tsx",
  "app/minh-bach/OpenLedgerSection.tsx",
  "app/dieu-khoan/page.tsx",
  "app/email/unsubscribe/page.tsx",
  "app/email/confirm/page.tsx",
  "components/campaign/CampaignEmailAlertBox.tsx",
  "app/chien-dich/[slug]/dong-hanh/PublicPledgePreview.tsx",
  "app/chien-dich/[slug]/opengraph-image.tsx",
  "app/chien-dich/[slug]/cap-nhat/page.tsx",
  "app/chien-dich/[slug]/cap-nhat/opengraph-image.tsx",
  "lib/campaign-updates-hub.ts",
  "app/chien-dich/[slug]/ap-phich/page.tsx",
  "app/chien-dich/[slug]/bao-cao/page.tsx",
  "app/chien-dich/[slug]/bao-cao/ReportToolbar.tsx",
  "app/chien-dich/[slug]/doi-ung/page.tsx",
  "app/chien-dich/[slug]/doi-ung/PrintCertificateButton.tsx",
  "app/u/[handle]/report/page.tsx",
  "app/u/[handle]/report/PrintOrganizerReportButton.tsx",
  "components/layout/SiteFooter.tsx",
  "app/trai-nghiem/[slug]/page.tsx",
  "app/trai-nghiem/[slug]/opengraph-image.tsx",
  "app/trai-nghiem/DemoShowcase.tsx",
  "components/assistant/sse-client.ts",
  "components/campaign/CampaignPreflightAssistant.tsx",
  "components/campaign/CampaignUpdateAssistant.tsx",
  "components/campaign/ClosingImpactAssistant.tsx",
  "components/disbursements/DisbursementEvidenceAiMasker.tsx",
  "app/kiem-tra/AiCheckerClient.tsx",
  "app/kiem-tra/KiemTraModToolkit.tsx",
  "app/kiem-tra/page.tsx",
  "app/kiem-tra/opengraph-image.tsx",
  "app/kiem-tra/checker-shared.ts",
  "lib/og-cards.ts",
  "app/embed/kiem-tra/page.tsx",
  "app/embed/kiem-tra/error.tsx",
  "app/embed/kiem-tra/loading.tsx",
  "app/embed/ho-so/not-found.tsx",
  "app/embed/ho-so/[handle]/page.tsx",
  "app/embed/ho-so/[handle]/error.tsx",
  "app/embed/ho-so/[handle]/loading.tsx",
  "lib/organizer-trust-badge.ts",
  "components/organizer/OrganizerTrustBadgeKit.tsx",
  "lib/ai-screening/checker-presets.ts",
  "lib/ai-screening/community-reply.ts",
  "lib/ai-screening/embed-snippet.ts",
  "app/quan-ly/chien-dich/[id]/AiPrecheckCard.tsx",
  "app/quan-ly/chien-dich/[id]/OrganizerAssistantCard.tsx",
  "lib/campaign-starter-templates.ts",
  "components/campaign/CampaignStarterTemplates.tsx",
  "app/tao-chien-dich/PublicLaunchStepPreview.tsx",
  "lib/public-guides.ts",
  "app/huong-dan/page.tsx",
  "app/huong-dan/opengraph-image.tsx",
  "app/huong-dan/error.tsx",
  "app/huong-dan/[slug]/page.tsx",
  "app/huong-dan/[slug]/opengraph-image.tsx",
  "app/huong-dan/[slug]/error.tsx",
  "lib/organizer-faq-replies.ts",
  "components/organizer/OrganizerFaqReplyKit.tsx",
  "lib/campaign-share-caption.ts",
  "lib/statement-share-caption.ts",
  "lib/llms-txt.ts",
  "lib/organizer-share-caption.ts",
  "lib/platform-transparency-share.ts",
  "lib/csr-certificate-caption.ts",
  "lib/csr-executive-brief.ts",
  "lib/decree-93-share-caption.ts",
  "lib/rss-feed.ts",
  "lib/web-manifest.ts",
  "lib/statement-checker/share-kit.ts",
  "lib/budget-card-canvas.ts",
  "lib/platform-embed.ts",
  "app/embed/minh-bach/page.tsx",
  "app/embed/minh-bach/error.tsx",
  "app/embed/minh-bach/loading.tsx",
  "app/minh-bach/PlatformEmbedDisclosure.tsx",
  "app/kiem-tra-sao-ke/StatementAuditShareKit.tsx",
  "app/du-toan/BudgetCardExportButton.tsx",
  "components/ShareButtons.tsx",
  "lib/decree-93-card-canvas.ts",
  "lib/csr-card-canvas.ts",
  "lib/category-embed.ts",
  "app/nghi-dinh-93/Decree93CardExportButton.tsx",
  "app/de-xuat-csr/CsrCardExportButton.tsx",
  "app/danh-muc/[slug]/CategoryEmbedDisclosure.tsx",
  "app/embed/danh-muc/[slug]/page.tsx",
  "app/embed/danh-muc/[slug]/error.tsx",
  "app/embed/danh-muc/[slug]/loading.tsx",
  "app/embed/danh-muc/not-found.tsx",
  "lib/statement-checker/audit-card-canvas.ts",
  "lib/organizer-pitch-card-canvas.ts",
  "lib/guide-card-canvas.ts",
  "app/kiem-tra-sao-ke/StatementAuditCardExportButton.tsx",
  "app/don-vi-to-chuc/OrganizerPitchCardExportButton.tsx",
  "app/huong-dan/[slug]/GuideChecklistCardExportButton.tsx",
  "lib/platform-card-canvas.ts",
  "app/minh-bach/PlatformCardExportButton.tsx",
  "lib/organizer-directory-embed.ts",
  "app/to-chuc/OrganizerDirectoryEmbedDisclosure.tsx",
  "app/embed/to-chuc/page.tsx",
  "app/embed/to-chuc/error.tsx",
  "app/embed/to-chuc/loading.tsx",
  "lib/json-feed.ts",
  "lib/about-fact-card.ts",
  "app/gioi-thieu/AboutPressKitCard.tsx",
  "lib/csr-executive-card-canvas.ts",
  "app/doanh-nghiep/CsrExecutiveCardExportButton.tsx",
  "lib/csr-certificate-card-canvas.ts",
  "app/chien-dich/[slug]/doi-ung/CsrCertificateCardExportButton.tsx",
  "lib/organizer-dossier-card-canvas.ts",
  "app/u/[handle]/report/OrganizerDossierCardExportButton.tsx",
  "lib/category-cause-card.ts",
  "app/danh-muc/[slug]/CategoryShareKit.tsx",
  "lib/rpc-retry.ts",
  "lib/campaign-dossier-card-canvas.ts",
  "app/chien-dich/[slug]/bao-cao/CampaignDossierCardExportButton.tsx",
  "lib/theme.ts",
  "components/layout/ThemeSwitcher.tsx",
  "lib/well-known.ts",
  "lib/statement-card-canvas.ts",
  "app/chien-dich/[slug]/sao-ke/StatementCardExportButton.tsx",
  "lib/campaign-updates-card-canvas.ts",
  "app/chien-dich/[slug]/cap-nhat/CampaignUpdatesCardExportButton.tsx",
  "components/embed/EmbedErrorCard.tsx",
  "app/embed/[slug]/(widget)/error.tsx",
  "app/embed/doi-ung/[slug]/error.tsx",
  "app/embed/u/[handle]/error.tsx",
  "lib/organizer-directory-export.ts",
  "lib/guides-search.ts",
  "app/huong-dan/GuidesDirectoryFilter.tsx",
  "lib/categories-index-share.ts",
  "app/danh-muc/CategoriesBenchmarkShareKit.tsx",
  "lib/public-json-exports.ts",
  "lib/organizer-search.ts",
  "app/to-chuc/OrganizerLiveSearch.tsx",
  "app/email/unsubscribe/error.tsx",
  "app/plans/stop/error.tsx",
  "lib/category-feeds.ts",
  "lib/organizer-directory-card-canvas.ts",
  "app/to-chuc/OrganizerDirectoryCardExportButton.tsx",
  "components/campaign/CampaignMomentumStrip.tsx",
  "lib/ambassador-share-card.ts",
  "lib/organizer-thank-donor.ts",
  "app/chien-dich/ExploreSearchBar.tsx",
  "lib/annual-giving-card-canvas.ts",
  "app/quan-ly/dong-gop/bao-cao/AnnualGivingCardExportButton.tsx",
  "lib/receipt-card-canvas.ts",
  "app/(public)/donations/[code]/ReceiptCardExportButton.tsx",
  "lib/ambassador-certificate-card-canvas.ts",
  "app/quan-ly/dai-su/chung-nhan/AmbassadorCertificateCardExportButton.tsx",
  "lib/pledge-receipt-card-canvas.ts",
  "app/quan-ly/ung-ho/[code]/PledgeReceiptCardExportButton.tsx",
  "app/chien-dich/[slug]/sao-ke/StatementSearchBar.tsx",
  "lib/monthly-plan-ics.ts",
  "lib/campaign-calendar-ics.ts",
  "components/campaign/CampaignCalendarReminderButton.tsx",
  "app/chien-dich/[slug]/cap-nhat/PrintUpdatesButton.tsx",
  "app/quan-ly/sao-ke/PrintStatementsButton.tsx",
  "app/quan-ly/theo-doi/FollowingSearchEnhancer.tsx",
  "app/quan-ly/thong-bao/NoticeSearchInput.tsx",
  "app/quan-ly/chien-dich/[id]/giai-ngan/PrintDisbursementsButton.tsx",
  "app/quan-ly/tai-khoan/PrintAccountsButton.tsx",
  "app/quan-ly/dinh-ky/MonthlyPlanIcsButton.tsx",
  "app/quan-ly/chien-dich/OrganizerPortfolioSearchInput.tsx",
  "app/quan-ly/chien-dich/CampaignFilterBar.tsx",
  "app/tao-chien-dich/StartCampaignForm.tsx",
  "app/huong-dan/[slug]/PrintGuideButton.tsx",
  "app/quan-ly/chien-dich/PrintMyCampaignsButton.tsx",
  "app/quan-ly/chien-dich/[id]/chua-khop/PrintUnmatchedButton.tsx",
  "app/quan-ly/ung-ho/PrintBackerPledgesButton.tsx",
  "app/quan-ly/chien-dich/[id]/nguoi-ung-ho/PrintSupportersButton.tsx",
  "app/quan-ly/chien-dich/[id]/giao-qua/PrintFulfillmentButton.tsx",
  "app/lien-he/PrintContactButton.tsx",
  "app/dieu-khoan/PrintTermsButton.tsx",
  "app/bao-mat/PrintPrivacyButton.tsx",
  "app/don-vi-to-chuc/PrintOrganizersButton.tsx",
  "app/doanh-nghiep/PrintSponsorsButton.tsx",
  "app/admin/audit/PrintAuditButton.tsx",
  "app/admin/compliance/PrintComplianceButton.tsx",
  "app/chien-dich/[slug]/ap-phich/PrintPosterButton.tsx",
  "app/chien-dich/[slug]/bao-cao/PrintReportButton.tsx",
  "app/chien-dich/[slug]/sao-ke/PrintStatementButton.tsx",
  "app/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi/PrintPackingSlipsButton.tsx",
  "app/quan-ly/dai-su/chung-nhan/PrintCertificateButton.tsx",
  "app/quan-ly/dong-gop/PrintContributionsButton.tsx",
  "app/quan-ly/dong-gop/bao-cao/PrintAnnualReportButton.tsx",
  "app/admin/unmatched/PrintUnmatchedAdminButton.tsx",
  "app/admin/refunds/PrintRefundsAdminButton.tsx",
  "app/admin/accounts/PrintAccountsButton.tsx",
  "app/admin/reports/PrintReportsButton.tsx",
  "lib/crowdfunding-readiness.ts",
  "lib/crowdfunding-readiness-card-canvas.ts",
  "app/du-toan-goi-von/CrowdfundingReadinessPanel.tsx",
  "lib/crowdfunding-tier-planner.ts",
  "app/du-toan-goi-von/CrowdfundingTierPlannerPanel.tsx",
] as const

const BANNED_JARGON_RULES: readonly { label: string; pattern: RegExp }[] = [
  { label: "NAPAS", pattern: /\bNAPAS\b/i },
  { label: "BIN ", pattern: /\bBIN\s|\bBIN\b/ },
  { label: "DOSafe", pattern: /DOSafe/i },
  { label: "Tingee", pattern: /Tingee/i },
  { label: "DOS Claw", pattern: /DOS\s*Claw/i },
  { label: "AER", pattern: /\bAER\b/ },
  { label: "bốn mắt", pattern: /bốn mắt/i },
  { label: "4 lớp", pattern: /4 lớp/i },
  { label: "gemini-", pattern: /gemini-/i },
  { label: "Đăng nhập bằng DOS.Me", pattern: /Đăng nhập bằng DOS\.Me/i },
  { label: "0% giữ tiền", pattern: /0%\s*giữ\s*(?:hộ\s*)?tiền/i },
]

/** Technical JSX attributes whose string values are never shown to visitors as copy. */
const TECHNICAL_JSX_ATTRS = new Set([
  "className",
  "href",
  "src",
  "sizes",
  "id",
  "name",
  "action",
  "method",
  "type",
  "role",
  "htmlFor",
  "variant",
  "size",
  "tone",
  "share",
  "default",
  "fetchPriority",
  "loading",
  "autoFocusSelector",
  "panelClassName",
  "summaryClassName",
  "buttonClassName",
  "backdropClassName",
])

function isInsideTypeNode(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent
  while (current) {
    if (ts.isTypeNode(current)) return true
    current = current.parent
  }
  return false
}

/**
 * Ignores internal enum/discriminator equality checks (e.g. `account.channel === "tingee"`)
 * which evaluate to a boolean and never render the string literal to users.
 */
function isEqualityComparisonOperand(node: ts.Node): boolean {
  const parent = node.parent
  if (!parent || !ts.isBinaryExpression(parent)) return false
  const op = parent.operatorToken.kind
  return (
    op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    op === ts.SyntaxKind.EqualsEqualsToken ||
    op === ts.SyntaxKind.ExclamationEqualsToken
  )
}

/**
 * Ignores internal enum/discriminator `switch` `case` labels (e.g. `case "dosafe":`)
 * which branch on internal enum keys and never render the string literal to users.
 */
function isSwitchCaseDiscriminator(node: ts.Node): boolean {
  return Boolean(node.parent && ts.isCaseClause(node.parent) && node.parent.expression === node)
}

function isTechnicalJsxAttrValue(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent
  while (current) {
    if (ts.isJsxAttribute(current)) {
      const attrName = ts.isIdentifier(current.name) ? current.name.text : current.name.getText()
      return TECHNICAL_JSX_ATTRS.has(attrName) || attrName.startsWith("data-")
    }
    if (ts.isJsxElement(current) || ts.isJsxSelfClosingElement(current) || ts.isBlock(current)) {
      return false
    }
    current = current.parent
  }
  return false
}

/**
 * Extracts visible text candidates (JSX text nodes, string literals, and template
 * literal chunks) from a TSX file while ignoring comments, module specifiers,
 * type literals, and technical non-copy JSX attributes.
 */
function extractVisibleStrings(source: string, fileName = "surface.tsx"): { line: number; text: string }[] {
  const scriptKind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKind)
  const results: { line: number; text: string }[] = []

  function record(node: ts.Node, raw: string) {
    const normalized = raw.replace(/\s+/g, " ").trim()
    if (!normalized) return
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    results.push({ line: line + 1, text: normalized })
  }

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      return
    }
    if (ts.isJsxText(node)) {
      record(node, node.getText(sf))
      return
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      if (
        !isInsideTypeNode(node) &&
        !isTechnicalJsxAttrValue(node) &&
        !isEqualityComparisonOperand(node) &&
        !isSwitchCaseDiscriminator(node)
      ) {
        record(node, node.text)
      }
      return
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return results
}

function findJargonViolations(source: string, fileName = "surface.tsx"): string[] {
  const violations: string[] = []
  for (const entry of extractVisibleStrings(source, fileName)) {
    for (const rule of BANNED_JARGON_RULES) {
      if (rule.pattern.test(entry.text)) {
        violations.push(
          `${fileName}:${entry.line} matched banned term "${rule.label}" in ${JSON.stringify(entry.text)}`
        )
      }
    }
  }
  return violations
}

describe("plain-language guard on primary public surfaces (DOS/Give#1027, #1052, #1062, #1072, #1083, #1094, #1105, #1116, #1127, #1140)", () => {
  it("catches banned jargon in JSX text, string literals, template literals, and visible props while ignoring comments, imports, data-* attributes, and enum equality/switch checks", () => {
    const cleanWithCommentAndImport = `
      // Tingee NAPAS DOSafe DOS Claw AER BIN 970416 bốn mắt 4 lớp gemini-2.5 0% giữ hộ tiền
      import { x } from "@/server/channels/tingee/public-copy"
      export function Demo({ channel, provider, source }: { channel: string; provider: string; source: string }) {
        const auto = channel === "tingee"
        const ai = provider === "dosclaw"
        let sourceLabel = "Quy tắc Give"
        switch (source) {
          case "dosafe":
            sourceLabel = "Kiểm tra an toàn tự động"
            break
        }
        return (
          <a href="/minh-bach" className="text-muted" data-ai-summary-provider="dosclaw">
            {auto || ai ? sourceLabel : "Theo Nghị định 93 ↗"}
          </a>
        )
      }
    `
    expect(findJargonViolations(cleanWithCommentAndImport)).toEqual([])

    const leakySamples = [
      `export const a = <p>Hỗ trợ 47 ngân hàng NAPAS</p>`,
      `export const b = <p>Nhập mã BIN ngân hàng</p>`,
      `export const c = <p>Quét tự động bởi DOSafe</p>`,
      `export const d = <p>Kết nối Tingee ngay</p>`,
      `export const d2 = <p>Hỏi Trợ lý AI DOS Claw</p>`,
      `export const d3 = <p>Bằng chứng AER 1:1</p>`,
      `export const e = <p>Duyệt bốn mắt trước khi chi</p>`,
      `export const f = <p>Xác minh 4 lớp an toàn</p>`,
      `export const g = <p>Mô hình gemini-2.5-flash</p>`,
      `export const h = <a href="/auth/login">Đăng nhập bằng DOS.Me</a>`,
      `export const i = <p>0% giữ hộ tiền trên hệ thống</p>`,
      `export const i2 = <p>0% giữ tiền trung gian</p>`,
      `export const i3 = <p>{channel === "tingee" ? "Kết nối Tingee" : "Sao kê"}</p>`,
      "export const j = `Đối soát tự động qua ${bank} NAPAS`",
      `export const k = <input aria-label="Nhập BIN ngân hàng" />`,
      `export const l = <p>\n        Đăng nhập\n        bằng DOS.Me\n      </p>`,
      `export const m = <p>\n        Duyệt bốn\n        mắt trước khi chi\n      </p>`,
    ]
    for (const sample of leakySamples) {
      expect(findJargonViolations(sample).length, sample).toBeGreaterThan(0)
    }
  })

  it.each(PRIMARY_PUBLIC_SURFACES)("%s contains zero banned technical/vendor jargon in visible strings", (relPath) => {
    const source = readFileSync(join(SRC, relPath), "utf8")
    expect(findJargonViolations(source, relPath)).toEqual([])
  })

  it("allows /minh-bach and at most 1 quiet Decree 93 link in TrustLine.tsx across Wave 1B homepage/chrome surfaces", () => {
    const decreeMatches = WAVE_1B_HOME_CHROME_SURFACES.flatMap((relPath) => {
      const source = readFileSync(join(SRC, relPath), "utf8")
      return extractVisibleStrings(source, relPath)
        .filter((entry) => /Nghị định 93/i.test(entry.text))
        .map((entry) => ({ relPath, ...entry }))
    })
    expect(decreeMatches).toHaveLength(1)
    expect(decreeMatches[0].relPath).toBe("components/ui/TrustLine.tsx")
    expect(decreeMatches[0].text).toBe("Theo Nghị định 93 ↗")
  })

  it("forbids bare 7-day purge and 1-click unsubscribe regressions across campaign email alert surfaces (DOS/Give#1495)", () => {
    const CAMPAIGN_EMAIL_ALERT_SURFACES = [
      "components/campaign/CampaignEmailAlertBox.tsx",
      "server/email/campaign-alerts.ts",
      "app/email/confirm/page.tsx",
    ] as const
    const FORBIDDEN_ALERT_COPY_RULES: readonly { label: string; pattern: RegExp }[] = [
      { label: "1 cú nhấp chuột", pattern: /1\s+cú\s+nhấp\s+chuột/i },
      { label: "bare tự xóa sau 7 ngày", pattern: /tự\s+xóa\s+sau\s+7\s+ngày(?=[.,;]|$)/i },
    ]
    const findAlertCopyViolations = (source: string, fileName: string) => {
      const violations: string[] = []
      for (const entry of extractVisibleStrings(source, fileName)) {
        for (const rule of FORBIDDEN_ALERT_COPY_RULES) {
          if (rule.pattern.test(entry.text)) {
            violations.push(
              `${fileName}:${entry.line} matched forbidden alert copy "${rule.label}" in ${JSON.stringify(entry.text)}`
            )
          }
        }
      }
      return violations
    }

    // Self-check: catches regressions while allowing /bao-mat v1.3 phrasing
    expect(
      findAlertCopyViolations(
        `export const ok = <p>Hủy nhận email bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi thư. Email chưa xác nhận tự xóa sau 7 ngày kể từ khi liên kết xác nhận (hiệu lực 48 giờ) hết hạn.</p>`,
        "ok.tsx"
      )
    ).toEqual([])
    expect(
      findAlertCopyViolations(
        `export const bad1 = <p>Hủy nhận email bất cứ lúc nào bằng 1 cú nhấp chuột.</p>`,
        "bad1.tsx"
      ).length
    ).toBeGreaterThan(0)
    expect(
      findAlertCopyViolations(`export const bad2 = <p>dữ liệu chưa xác nhận sẽ tự xóa sau 7 ngày.</p>`, "bad2.tsx")
        .length
    ).toBeGreaterThan(0)
    expect(
      findAlertCopyViolations(
        `export const bad3 = <p>email chưa xác nhận tự xóa sau 7 ngày, email đã hủy</p>`,
        "bad3.tsx"
      ).length
    ).toBeGreaterThan(0)

    for (const relPath of CAMPAIGN_EMAIL_ALERT_SURFACES) {
      const source = readFileSync(join(SRC, relPath), "utf8")
      expect(findAlertCopyViolations(source, relPath)).toEqual([])
    }
  })
})
