import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { ShareButtons } from "@/components/ShareButtons"
import { ButtonLink } from "@/components/ui/Button"
import {
  BankIcon,
  ChevronDownIcon,
  DownloadIcon,
  EyeIcon,
  HeartIcon,
  LedgerIcon,
  PrinterIcon,
  QrCodeIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import { siteOrigin } from "@/lib/auth/origin"
import { discoveryHref } from "@/lib/campaigns"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import {
  loadOpenLedgerRealtimeCoverage,
  loadOpenTransparencyLedger,
  type OpenLedgerRealtimeCoverage,
} from "@/lib/open-transparency-ledger"
import { loadPlatformStats, PLATFORM_STATS_CAMPAIGN_LIMIT, type PlatformStats } from "@/lib/platform-stats"
import {
  buildPlatformTransparencyDatasetJsonLd,
  buildPlatformTransparencyShareCaption,
  PLATFORM_TRANSPARENCY_SHARE_PATH,
} from "@/lib/platform-transparency-share"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { DossierIntegrityVerifier } from "./DossierIntegrityVerifier"
import { OpenLedgerSection } from "./OpenLedgerSection"
import { PlatformCardExportButton } from "./PlatformCardExportButton"
import { PlatformEmbedDisclosure } from "./PlatformEmbedDisclosure"

// RootLayout reads headers()/cookies() for CSP and session chrome, so route-segment ISR is bypassed;
// loadPlatformStats() and loadOpenTransparencyLedger() cache for 300s via unstable_cache.
const PAGE_TITLE = "Minh bạch & Sổ cái công khai"
const PLATFORM_SHARE_SHORT_TEXT =
  "Give không giữ tiền. Xem số liệu thực và sổ cái công khai toàn nền tảng (0% phí nền tảng)."

const JUMP_NAV_ITEMS = [
  { href: "#so-lieu-thuc", label: "Số liệu thực" },
  { href: "#hai-cach", label: "Cách tiền đi" },
  { href: "#kiem-chung", label: "Tự kiểm chứng" },
  { href: "#hoi-dap", label: "Hỏi đáp" },
] as const

function toPlainVietnameseBankScope(text: string): string {
  return text
    .replace(/Toàn bộ 47 ngân hàng NAPAS/g, "Các ngân hàng tại Việt Nam")
    .replace(/toàn bộ 47 ngân hàng NAPAS/g, "các ngân hàng tại Việt Nam")
    .replace(/47 ngân hàng NAPAS/g, "các ngân hàng tại Việt Nam")
}

export function generateMetadata(): Metadata {
  const realtime = getPublicTingeeRealtimeSummary()
  const description = realtime.isRealtimeEnabled
    ? `Give không giữ tiền. Tìm hiểu cách đối soát 2 lớp — tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê các ngân hàng tại Việt Nam qua mã VietQR GV…, quy tắc mỗi chiến dịch một tài khoản riêng theo Nghị định 93/2021 và số liệu công khai toàn nền tảng.`
    : "Give không giữ tiền. Tìm hiểu cách đối soát sao kê công khai cho các ngân hàng tại Việt Nam qua mã VietQR GV…, quy tắc mỗi chiến dịch một tài khoản riêng theo Nghị định 93/2021 và số liệu công khai toàn nền tảng."

  return {
    title: PAGE_TITLE,
    description,
    alternates: { canonical: "/minh-bach" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${PAGE_TITLE} · Give`,
      description,
      url: "/minh-bach",
      images: [
        {
          url: "/minh-bach/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Minh bạch & Sổ cái công khai · Give",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${PAGE_TITLE} · Give`,
      description,
      images: ["/minh-bach/opengraph-image"],
    },
  }
}

const COUNT = new Intl.NumberFormat("vi-VN")

function formatCount(value: number): string {
  return COUNT.format(value)
}

export function buildTransparencyFaqs(
  realtime: PublicTingeeRealtimeSummary
): readonly { id: string; question: string; answer: string }[] {
  return [
    {
      id: "no-fund-holding",
      question: "Give có giữ tiền hay thu phí từ khoản ủng hộ không?",
      answer: realtime.isRealtimeEnabled
        ? `Không. Give không giữ tiền hộ, không thu phí nền tảng và không đứng làm tài khoản trung gian. Tiền ủng hộ đi thẳng từ ứng dụng ngân hàng của bạn vào tài khoản nhận riêng của chiến dịch. Give đối soát theo 2 lớp: tự động dưới 60 giây cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) và tải lên sao kê CSV/Excel cho các ngân hàng tại Việt Nam (kiêm lớp đối soát chéo chống trùng) để công khai cho cộng đồng cùng theo dõi.`
        : "Không. Give không giữ tiền hộ, không thu phí nền tảng và không đứng làm tài khoản trung gian. Tiền ủng hộ đi thẳng từ ứng dụng ngân hàng của bạn vào tài khoản nhận riêng của chiến dịch. Give đối soát công khai qua sao kê CSV/Excel cho các ngân hàng tại Việt Nam để cộng đồng cùng theo dõi.",
    },
    {
      id: "missing-code",
      question: "Nếu tôi quên ghi mã GV… khi chuyển khoản thì tiền có bị mất không?",
      answer:
        'Tiền của bạn vẫn đã vào thẳng tài khoản nhận của chiến dịch và vẫn xuất hiện công khai trên trang sao kê với nhãn "Chưa khớp với lượt ủng hộ nào", vẫn được tính vào số dư thực nhận của chiến dịch. Người tổ chức hoặc bộ phận tài chính của Give có thể đối chiếu và ghép giao dịch đó vào đúng khoản ủng hộ của bạn.',
    },
    {
      id: "account-verification",
      question: "Làm sao biết tài khoản nhận đúng là của người tổ chức?",
      answer:
        "Trước khi chiến dịch được duyệt mở gây quỹ, người tổ chức phải xác minh danh tính và chứng minh quyền sở hữu tài khoản bằng giao dịch thử mang mã xác minh XM… từ chính tài khoản đứng tên pháp lý của mình. Mỗi tài khoản chỉ gắn với duy nhất một chiến dịch đang hoạt động, theo tinh thần tách bạch tài khoản của Nghị định 93/2021.",
    },
    {
      id: "unexplained-out",
      question: "Điều gì xảy ra nếu người tổ chức rút tiền mà không giải trình?",
      answer:
        'Mọi giao dịch tiền ra khỏi tài khoản chiến dịch đều tự động hiện trên sao kê công khai với nhãn "Chưa giải trình" cho tới khi người tổ chức bổ sung mục đích chi và chứng từ liên quan. Tỷ lệ giải trình được tính tự động trên hồ sơ người tổ chức, đồng thời tài khoản đó không được mở khóa để dùng cho chiến dịch mới khi còn giao dịch chưa giải trình.',
    },
    {
      id: "back-goal-commitment",
      question: "Với dự án sáng tạo (Back), nếu không đạt mục tiêu thì tiền của tôi đi đâu?",
      answer:
        "Bạn không phải chuyển tiền ngay lúc cam kết. Give áp dụng cơ chế cam kết trước — góp sau: chỉ khi dự án đạt 100% mục tiêu trước thời hạn, hệ thống mới mở đợt thanh toán (mặc định 7 ngày) bằng VietQR. Nếu dự án không đạt mục tiêu, toàn bộ cam kết tự hủy và bạn không mất khoản tiền nào.",
    },
    {
      id: "donor-privacy",
      question: "Thông tin cá nhân của người ủng hộ có bị lộ trên sao kê công khai không?",
      answer:
        'Không. Trang sao kê và tệp CSV công khai của Give chỉ hiển thị thời gian, chiều giao dịch, số tiền, trạng thái khớp hoặc giải trình, mục đích chi (với khoản chi) và tên hiển thị bạn chọn (hoặc "Ẩn danh" nếu bạn chọn ẩn danh). Mã ủng hộ, tên chủ tài khoản ngân hàng, nội dung chuyển khoản gốc, email, số điện thoại và số tài khoản đầy đủ của người gửi không bao giờ được công khai trên Give. Lưu ý: ẩn danh áp dụng trên các trang của Give; nếu ngân hàng có trang sao kê công khai riêng cho tài khoản từ thiện, ngân hàng có thể hiển thị tên người chuyển theo quy định của ngân hàng đó.',
    },
  ]
}

/** Fail-closed default Transparency FAQs (Safe Mode, zero unverified realtime claims). */
export const TRANSPARENCY_FAQS: readonly { id: string; question: string; answer: string }[] =
  buildTransparencyFaqs(SAFE_MODE_TINGEE_SUMMARY)

/**
 * Public Transparency Charter & Live Platform Ledger (`/minh-bach`, DOS/Give#376).
 *
 * Security invariants:
 * - Reads live platform aggregates strictly through anonymous `dbAs()` via
 *   `loadPlatformStats()` (zero `dbService()`, zero PII, zero raw account numbers).
 * - Fails open cleanly (`stats === null`) so the static transparency charter
 *   always renders even when the database is temporarily unavailable.
 * - Uses `safeJsonLd(buildFaqPageJsonLd(...))` for structured FAQ data.
 */
export default async function TransparencyPage() {
  const [stats, openLedger] = await Promise.all([loadPlatformStats(), loadOpenTransparencyLedger()])
  const realtime = getPublicTingeeRealtimeSummary()
  const realtimeCoverage =
    stats && openLedger && realtime.isRealtimeEnabled
      ? await loadOpenLedgerRealtimeCoverage(openLedger, realtime)
      : null
  const transparencyFaqs = buildTransparencyFaqs(realtime)
  const origin = siteOrigin()
  const shareOrigin = sanitizeGiveShareOrigin(origin)
  const datasetJsonLd = buildPlatformTransparencyDatasetJsonLd({
    origin: shareOrigin,
    dateModified: openLedger?.generatedAt ?? null,
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(shareOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: PAGE_TITLE, path: PLATFORM_TRANSPARENCY_SHARE_PATH },
  ])
  const faqJsonLd = buildFaqPageJsonLd(transparencyFaqs)
  const platformShareCaptionInput = {
    stats: stats
      ? {
          publicCampaignCount: stats.publicCampaignCount,
          liveCampaignCount: stats.liveCampaignCount,
          totalVerifiedInflowVnd: stats.totalVerifiedInflowVnd,
          totalDisbursedVnd: stats.totalDisbursedVnd,
          totalExplainedOutVnd: stats.totalExplainedOutVnd,
          totalUnexplainedOutCount: stats.totalUnexplainedOutCount,
          disbursementsExplainedPercent: stats.disbursementsExplainedPercent,
          totalContributorsCount: stats.totalContributorsCount,
          excludedNonVndCampaignCount: stats.excludedNonVndCampaignCount,
          isTruncated: stats.isTruncated,
        }
      : null,
    origin: shareOrigin,
    limit: PLATFORM_STATS_CAMPAIGN_LIMIT,
  } as const
  const platformShareCaption = buildPlatformTransparencyShareCaption(platformShareCaptionInput)
  const hasPublicStats = stats !== null && stats.publicCampaignCount > 0

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(datasetJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <h1 className="max-w-[22ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Give không giữ tiền. Mọi đồng vào và ra đều có sao kê.
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Tiền ủng hộ đi thẳng từ ngân hàng của bạn vào tài khoản nhận riêng của từng chiến dịch. Give đối soát theo 2 lớp — tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê các ngân hàng tại Việt Nam (kiêm đối soát chéo chống trùng) — rồi công khai toàn bộ để ai cũng có thể tự kiểm chứng.`
                : "Tiền ủng hộ đi thẳng từ ngân hàng của bạn vào tài khoản nhận riêng của từng chiến dịch. Give đối soát công khai qua sao kê cho các ngân hàng tại Việt Nam để ai cũng có thể tự kiểm chứng."}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:items-center sm:gap-6">
              <ButtonLink href="/chien-dich" size="lg" className="max-sm:w-full">
                Khám phá chiến dịch
              </ButtonLink>
              <Link href="#kiem-chung" className="inline-flex min-h-11 items-center justify-center link">
                Cách tự kiểm chứng sao kê
              </Link>
            </div>
            <nav
              aria-label="Điều hướng nhanh trang minh bạch"
              data-jump-nav
              className="mt-6 flex flex-wrap items-center gap-2 print:hidden"
            >
              {JUMP_NAV_ITEMS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-11 items-center rounded bg-surface px-3 text-sm font-medium text-fg transition-colors duration-150 hover:bg-primary-soft hover:text-primary"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <PlatformLedgerStrip stats={stats} realtime={realtime} realtimeCoverage={realtimeCoverage} />

          <div data-platform-share-kit="" className="mt-6 min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-fg">Chia sẻ minh bạch Give.vn cho nhóm Zalo / Facebook</p>
                <InfoTip
                  id="platform-share-kit-info"
                  label="Giải thích nội dung bản tóm tắt minh bạch công khai khi chia sẻ"
                >
                  Bản tóm tắt ngắn gọn để dán thẳng vào nhóm Zalo hoặc Facebook: chỉ gồm số liệu tổng hợp công khai của
                  nền tảng (hoặc nguyên tắc minh bạch khi số liệu tạm thời chưa tải được), không chứa thông tin cá nhân,
                  số tài khoản hay mã ủng hộ.
                </InfoTip>
              </div>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                {hasPublicStats
                  ? "Sao chép sẵn bản tóm tắt số liệu công khai hoặc gửi nhanh đường dẫn sổ cái toàn nền tảng."
                  : "Sao chép sẵn tóm tắt nguyên tắc minh bạch không giữ tiền hoặc gửi nhanh đường dẫn trang này."}
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-4">
              <ShareButtons
                path={PLATFORM_TRANSPARENCY_SHARE_PATH}
                title={PAGE_TITLE}
                origin={origin}
                surface="other"
                shareText={PLATFORM_SHARE_SHORT_TEXT}
                platformCaption={platformShareCaptionInput}
                className="w-full max-w-xl"
              />
              <PlatformCardExportButton
                data={{
                  ...platformShareCaptionInput,
                  generatedAt: openLedger?.generatedAt ?? null,
                }}
                className="w-full max-w-xl lg:w-auto lg:max-w-sm lg:min-w-72 lg:shrink-0"
              />
            </div>

            <details data-platform-share-preview="" className="group/platform-share mt-3 border-t border-border pt-2">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <span>Xem trước nội dung tóm tắt Zalo / Facebook</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/platform-share:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <pre
                data-platform-share-caption-preview=""
                className="mt-3 rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
              >
                {platformShareCaption}
              </pre>
            </details>

            <PlatformEmbedDisclosure origin={origin} className="mt-2 border-t border-border pt-2" />
          </div>
        </div>
      </section>

      <OpenLedgerSection ledger={openLedger} />

      <section id="hai-cach" aria-labelledby="hai-cach-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <h2 id="hai-cach-heading" className="text-h2 text-balance">
          Hai hình thức gây quỹ, cùng một chuẩn minh bạch
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mỗi hình thức có dòng tiền riêng phù hợp với mục đích, nhưng đều giữ nguyên nguyên tắc không giữ tiền hộ và
          công khai sao kê.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <FlowPanel
            tone="primary"
            icon={<HeartIcon width={24} height={24} />}
            title="Từ thiện (Give)"
            summary="Góp bất kỳ số tiền nào bằng VietQR — tiền vào thẳng tài khoản riêng của chiến dịch."
            href={discoveryHref({ type: "give" })}
            linkLabel="Xem chiến dịch từ thiện"
            steps={[
              {
                title: "Nhận mã ủng hộ và mã VietQR riêng",
                body: (
                  <>
                    Hệ thống tạo mã ủng hộ dạng <RefCode>GV…</RefCode> cùng mã VietQR trỏ thẳng tới tài khoản nhận đã
                    xác minh của chiến dịch.
                  </>
                ),
              },
              {
                title: "Chuyển khoản trực tiếp qua ngân hàng",
                body: "Bạn chuyển tiền từ ứng dụng ngân hàng của mình. Tiền đi thẳng tới tài khoản chiến dịch, không qua trung gian Give.",
              },
              {
                title: realtime.isRealtimeEnabled
                  ? "Đối soát tự động dưới 60 giây hoặc sao kê và giải trình khoản chi"
                  : "Đối soát sao kê và giải trình khoản chi công khai",
                body: realtime.isRealtimeEnabled ? (
                  <>
                    Giao dịch khớp tự động dưới 60 giây cho {realtime.scopePhrase} hoặc cập nhật từ sao kê CSV/Excel cho
                    các ngân hàng tại Việt Nam theo mã <RefCode>GV…</RefCode>. Mọi khoản tiền ra đều phải công khai mục
                    đích chi và chứng từ.
                  </>
                ) : (
                  <>
                    Giao dịch cập nhật từ sao kê CSV/Excel cho các ngân hàng tại Việt Nam theo mã <RefCode>GV…</RefCode>
                    . Mọi khoản tiền ra đều phải công khai mục đích chi và chứng từ.
                  </>
                ),
              },
            ]}
          />

          <FlowPanel
            tone="accent"
            icon={<SparkIcon width={24} height={24} />}
            title="Dự án sáng tạo (Back)"
            summary="Cam kết trước, góp sau — bạn chỉ chuyển tiền khi dự án đạt đủ 100% mục tiêu."
            href={discoveryHref({ type: "back" })}
            linkLabel="Xem dự án sáng tạo"
            steps={[
              {
                title: "Chọn gói phần thưởng và xác nhận cam kết",
                body: "Bạn chọn mức đồng hành phù hợp. Ở bước này bạn chưa cần chuyển bất kỳ khoản tiền nào.",
              },
              {
                title: "Đạt 100% mục tiêu mới mở đợt thanh toán",
                body: (
                  <>
                    Khi dự án đạt mục tiêu trước hạn, Give mở cửa sổ thanh toán (mặc định 7 ngày) bằng VietQR kèm mã{" "}
                    <RefCode>GV…</RefCode> riêng cho từng cam kết.
                  </>
                ),
              },
              {
                title: "Không đạt mục tiêu, không phát sinh chuyển tiền",
                body: "Nếu dự án không đủ mục tiêu khi hết hạn, mọi cam kết tự động hủy — không cần chờ hoàn tiền.",
              },
            ]}
          />
        </div>
      </section>

      <section id="co-che" aria-labelledby="co-che-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <h2 id="co-che-heading" className="text-h2 text-balance">
          Give minh bạch thế nào mà không giữ tiền?
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Bốn lớp kiểm soát từ tài khoản nhận tới sổ cái giúp số liệu trên Give bám sát biến động thực tế tại ngân hàng.
        </p>

        <ul className="mt-6 grid gap-8 md:grid-cols-2 md:gap-6">
          <MechanismPoint
            icon={<QrCodeIcon width={24} height={24} />}
            title={
              realtime.isRealtimeEnabled
                ? "Đối soát VietQR bằng mã GV… (dưới 60 giây & sao kê)"
                : "Đối soát VietQR bằng mã GV… qua sao kê ngân hàng"
            }
            infoId={realtime.isRealtimeEnabled ? "mechanism-realtime-banks-info" : undefined}
            infoLabel={
              realtime.isRealtimeEnabled && realtime.infoTipLabel
                ? toPlainVietnameseBankScope(realtime.infoTipLabel)
                : undefined
            }
            infoText={
              realtime.isRealtimeEnabled && realtime.infoTipText
                ? toPlainVietnameseBankScope(realtime.infoTipText)
                : undefined
            }
          >
            Mỗi khoản đóng góp có một mã riêng (ví dụ <RefCode>GVA7K3M9P</RefCode>) không chứa ký tự dễ nhầm (0/O,
            1/I/L). Give chỉ ghi nhận &ldquo;đã nhận&rdquo; khi khớp giao dịch thực tế từ ngân hàng —{" "}
            {realtime.isRealtimeEnabled
              ? `tự động dưới 60 giây cho ${realtime.scopePhrase} hoặc qua sao kê CSV/Excel các ngân hàng tại Việt Nam (kiêm đối soát chéo chống trùng)`
              : "qua sao kê CSV/Excel cho các ngân hàng tại Việt Nam"}{" "}
            — không bao giờ xác nhận chỉ vì ai đó bấm &ldquo;tôi đã chuyển&rdquo;.
          </MechanismPoint>

          <MechanismPoint
            icon={<BankIcon width={24} height={24} />}
            title="Mỗi chiến dịch một tài khoản riêng (Nghị định 93/2021)"
          >
            Người tổ chức phải chứng minh quyền sở hữu tài khoản đứng tên pháp lý của mình bằng giao dịch thử mang mã{" "}
            <RefCode>XM…</RefCode>. Một tài khoản chỉ được gắn với duy nhất một chiến dịch đang chạy để tiền không bao
            giờ trộn lẫn.
          </MechanismPoint>

          <MechanismPoint
            icon={<LedgerIcon width={24} height={24} />}
            title="Sổ cái chỉ ghi thêm, không xóa sửa"
            infoId="mechanism-immutable-ledger-info"
            infoLabel="Giải thích quy tắc sổ cái chỉ ghi thêm và tách riêng khoản tự nạp"
            infoText="Khi cần điều chỉnh hoặc hoàn trả, hệ thống luôn ghi thêm một giao dịch đối ứng mới thay vì sửa dòng cũ. Khoản người tổ chức tự nạp thêm hoặc lãi ngân hàng cũng được tách riêng khỏi tổng tiền ủng hộ."
          >
            Mọi giao dịch vào và ra chỉ được ghi nối tiếp theo dữ liệu đối soát và sao kê ngân hàng, không ai có thể xóa
            hay sửa tay con số tổng.
          </MechanismPoint>

          <MechanismPoint icon={<EyeIcon width={24} height={24} />} title="Giải trình và chứng từ chi công khai">
            Mọi giao dịch tiền ra khỏi tài khoản chiến dịch tự động mang nhãn &ldquo;Chưa giải trình&rdquo; cho tới khi
            người tổ chức cập nhật mục đích chi và tải lên hóa đơn, biên lai hoặc ảnh bàn giao thực tế.
          </MechanismPoint>
        </ul>

        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
            Tự kiểm tra Nghị định 93 (10 tiêu chí &amp; biểu mẫu công khai) →
          </Link>
          <Link href="/kiem-tra" className="inline-flex min-h-11 items-center link">
            Kiểm tra rủi ro AI →
          </Link>
        </div>
      </section>

      <section
        id="kiem-chung"
        aria-labelledby="kiem-chung-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="kiem-chung-heading" className="text-h2 text-balance">
          Ai cũng có thể tự kiểm chứng độc lập
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Người ủng hộ, nhà báo hay kiểm toán viên không cần tài khoản Give vẫn có thể kiểm tra từng giao dịch của bất
          kỳ chiến dịch công khai nào.
        </p>

        <div className="mt-6 card p-4 sm:p-6 lg:p-8">
          <ol className="grid gap-6 md:grid-cols-3">
            <li className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
              <span className="inline-flex size-10 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                <SearchIcon width={20} height={20} />
              </span>
              <div className="mt-4 flex items-start gap-2">
                <h3 className="text-h3">1. Tra cứu trên trang sao kê</h3>
                <InfoTip
                  id="verify-step-search-info"
                  label="Các bộ lọc tra cứu sao kê và cách dùng mã ủng hộ GV"
                  className="mt-1 shrink-0"
                >
                  Hỗ trợ lọc theo Danh mục chi, Mốc mục tiêu, khoảng ngày hoặc tìm theo tên hiển thị, người nhận, mục
                  đích chi và 4 số cuối tài khoản nhận chi. Riêng mã <RefCode>GV…</RefCode> dùng để đối soát tự động và
                  tra cứu trạng thái khoản ủng hộ của chính bạn.
                </InfoTip>
              </div>
              <p className="mt-2 text-muted">
                Mở mục &ldquo;Sao kê&rdquo; của từng chiến dịch để xem trực tiếp mọi khoản Tiền vào, Tiền ra hoặc Chưa
                giải trình theo từng ngày và từng mốc chi tiêu.
              </p>
            </li>
            <li className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
              <span className="inline-flex size-10 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                <DownloadIcon width={20} height={20} />
              </span>
              <h3 className="mt-4 text-h3">2. Tải CSV về tự tính lại</h3>
              <p className="mt-2 text-muted">
                Chọn &ldquo;Tải CSV sao kê&rdquo; để mở toàn bộ giao dịch công khai bằng Excel hoặc Google Sheets, tự
                cộng lại tổng thu — tổng chi và đối chiếu với sao kê gốc từ ngân hàng.
              </p>
            </li>
            <li className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
              <span className="inline-flex size-10 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                <PrinterIcon width={20} height={20} />
              </span>
              <h3 className="mt-4 text-h3">3. In hoặc lưu bản PDF</h3>
              <p className="mt-2 text-muted">
                Chọn &ldquo;In / Lưu PDF&rdquo; trên trang sao kê để lưu bản in sạch dùng cho báo cáo cộng đồng, lưu trữ
                hồ sơ hoặc gửi cơ quan kiểm tra khi cần.
              </p>
            </li>
          </ol>

          <div className="mt-6 flex flex-col gap-3 border-t border-border pt-4 lg:flex-row lg:items-center lg:justify-between">
            <p className="max-w-[68ch] text-sm text-muted">
              Phát hiện giao dịch bất thường hoặc chứng từ sai lệch? Bạn có thể báo cáo trực tiếp trên trang chiến dịch
              hoặc gửi thông tin về{" "}
              <a href={GIVE_CONTACT_HREF} className="link">
                {GIVE_CONTACT_EMAIL}
              </a>
              .
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2">
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center link">
                Kiểm tra sao kê trên trình duyệt →
              </Link>
              <Link
                href="/huong-dan/sao-ke-cong-khai"
                data-guide-deep-link="sao-ke-cong-khai"
                className="inline-flex min-h-11 items-center link print:hidden"
              >
                Hướng dẫn xuất &amp; kiểm tra sao kê công khai →
              </Link>
              <Link
                href={discoveryHref({ status: "all", sort: "recently_audited" })}
                className="inline-flex min-h-11 items-center link"
              >
                Xem chiến dịch mới cập nhật sao kê
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section
        id="kiem-chung-ho-so"
        aria-labelledby="kiem-chung-ho-so-heading"
        className="container-page scroll-mt-24 pt-12 lg:pt-16"
      >
        <div className="rounded-md bg-surface p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="kiem-chung-ho-so-heading" className="text-h3 text-balance">
              Kiểm chứng toàn vẹn hồ sơ Nghị định 93 (dành cho kiểm toán &amp; báo chí)
            </h2>
            <InfoTip
              id="dossier-verifier-scope-info"
              label="Giải thích kiểm chứng SHA-256 cục bộ và bảo mật Nghị định 13"
            >
              Kiểm tra xem gói hồ sơ .zip hoặc các tệp kèm MANIFEST.txt có bị chỉnh sửa dù chỉ 1 ký tự kể từ lúc xuất
              hay không. Toàn bộ phép băm SHA-256 chạy 100% cục bộ ngay trên trình duyệt của bạn (0 tải lên máy chủ theo
              Nghị định 13/2023).
            </InfoTip>
          </div>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">
            Công cụ kiểm tra mã băm SHA-256 chạy ngay trên trình duyệt — không cần tài khoản và không gửi tệp lên máy
            chủ.
          </p>

          <details data-auditor-disclosure="dossier-verifier" className="group/auditor mt-4">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded border border-border bg-bg px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:border-primary hover:text-primary [&::-webkit-details-marker]:hidden">
              <span>Mở công cụ kiểm chứng tệp hồ sơ (.zip / MANIFEST.txt)</span>
              <ChevronDownIcon
                width={18}
                height={18}
                className="shrink-0 text-muted transition-transform duration-150 group-open/auditor:rotate-180 motion-reduce:transition-none"
              />
            </summary>

            <div className="mt-4">
              <DossierIntegrityVerifier />
            </div>
          </details>
        </div>
      </section>

      <section id="hoi-dap" aria-labelledby="hoi-dap-heading" className="container-page scroll-mt-24 py-16 lg:py-24">
        <h2 id="hoi-dap-heading" className="text-h2 text-balance">
          Câu hỏi thường gặp về minh bạch
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp những thắc mắc phổ biến nhất của người ủng hộ và người tổ chức trước khi giao dịch.
        </p>

        <div className="mt-6 divide-y divide-border card">
          {transparencyFaqs.map((faq) => (
            <details key={faq.id} className="group px-4 py-1 sm:px-6">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-semibold text-fg transition-colors duration-150 hover:text-primary [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 break-words">{faq.question}</span>
                <ChevronDownIcon width={20} height={20} className="shrink-0 text-muted group-open:rotate-180" />
              </summary>
              <div className="pt-1 pb-4">
                <p className="max-w-[68ch] text-base break-words text-fg">{faq.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="san-sang-heading" className="border-t border-border bg-surface">
        <div className="container-page flex flex-col gap-6 py-16 md:flex-row md:items-center md:justify-between md:gap-8">
          <div className="min-w-0">
            <h2 id="san-sang-heading" className="text-h2 text-balance">
              Gây quỹ minh bạch bắt đầu từ một tài khoản riêng
            </h2>
            <p className="mt-2 max-w-[68ch] text-muted">
              Khám phá các chiến dịch đang công khai sao kê hoặc mở chiến dịch mới của bạn trên Give.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <ButtonLink href="/chien-dich" size="lg" className="max-sm:w-full">
              Khám phá chiến dịch
            </ButtonLink>
            <ButtonLink href="/tao-chien-dich" variant="secondary" size="lg" className="max-sm:w-full">
              Tạo chiến dịch
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  )
}

function PlatformLedgerStrip({
  stats,
  realtime,
  realtimeCoverage,
}: {
  stats: PlatformStats | null
  realtime: PublicTingeeRealtimeSummary
  realtimeCoverage: OpenLedgerRealtimeCoverage | null
}) {
  const isUnavailable = stats === null
  const hasPublicCampaigns = (stats?.publicCampaignCount ?? 0) > 0
  const hasNonVnd = (stats?.excludedNonVndCampaignCount ?? 0) > 0
  const explainedPercent = stats?.disbursementsExplainedPercent ?? null
  const hasUnexplained = (stats?.totalUnexplainedOutCount ?? 0) > 0

  const subtitle = isUnavailable
    ? "Số liệu trực tiếp tạm thời chưa tải được. Toàn bộ quy trình minh bạch bên dưới vẫn sẵn sàng, bạn có thể tải lại trang sau ít phút."
    : hasPublicCampaigns
      ? "Tổng hợp trực tiếp từ sao kê các chiến dịch công khai trên Give. Chỉ tính tiền đã vào tài khoản, không tính khoản người tổ chức tự nạp thêm."
      : "Chưa có chiến dịch công khai nào mở gây quỹ. Số liệu toàn nền tảng sẽ tự cập nhật từ sao kê ngay khi chiến dịch đầu tiên nhận đóng góp."

  const campaignsHelper = isUnavailable
    ? "Tạm thời chưa tải được"
    : !hasPublicCampaigns
      ? "Chưa có chiến dịch mở gây quỹ"
      : stats.liveCampaignCount > 0
        ? `${formatCount(stats.liveCampaignCount)} chiến dịch đang gây quỹ`
        : "Đã ghi nhận trên sổ cái công khai"

  const inflowHelper = isUnavailable
    ? "Tạm thời chưa tải được"
    : !hasPublicCampaigns
      ? "Chưa phát sinh giao dịch"
      : "Đã trừ khoản tự nạp và cam kết chưa thanh toán"

  const explainedValueClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const contributorsHelper = isUnavailable
    ? "Tạm thời chưa tải được"
    : !hasPublicCampaigns || stats.totalContributorsCount === 0
      ? "Chưa có lượt đóng góp"
      : stats.totalSupportersCount > 0 && stats.totalBackersCount > 0
        ? `${formatCount(stats.totalSupportersCount)} ủng hộ · ${formatCount(stats.totalBackersCount)} đồng hành`
        : stats.totalBackersCount > 0
          ? "Lượt đồng hành dự án sáng tạo"
          : "Lượt ủng hộ chiến dịch từ thiện"

  const scopeNotes: string[] = []
  if (stats?.isTruncated) {
    scopeNotes.push(
      `Đang tổng hợp từ ${formatCount(PLATFORM_STATS_CAMPAIGN_LIMIT)} chiến dịch công khai đầu tiên trên hệ thống.`
    )
  }
  if (stats && hasNonVnd) {
    scopeNotes.push(
      `Các tổng tiền chỉ tính bằng VND (${formatCount(stats.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị tiền khác không cộng vào tổng VND).`
    )
  }

  return (
    <section
      id="so-lieu-thuc"
      aria-labelledby="platform-ledger-heading"
      data-platform-ledger={isUnavailable ? "unavailable" : "live"}
      className="mt-8 min-w-0 scroll-mt-24 card p-4 sm:mt-12 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
          <ShieldIcon width={20} height={20} />
        </span>
        <div className="min-w-0">
          <h2 id="platform-ledger-heading" className="text-h3 text-balance">
            Sổ cái công khai toàn nền tảng
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">{subtitle}</p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chiến dịch công khai</dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", isUnavailable ? "text-muted" : "text-fg")}
            data-ledger-metric="public-campaigns"
          >
            {isUnavailable ? "—" : formatCount(stats.publicCampaignCount)}
          </dd>
          <dd className="mt-1 text-sm text-muted">{campaignsHelper}</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Tiền ủng hộ đã vào tài khoản</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold break-words tabular-nums",
              isUnavailable ? "text-muted" : "text-fg"
            )}
            data-ledger-metric="verified-inflow"
          >
            {isUnavailable ? "—" : formatVnd(stats.totalVerifiedInflowVnd)}
          </dd>
          <dd className="mt-1 text-sm text-muted">{inflowHelper}</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chi tiêu đã giải trình</dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", explainedValueClass)}
            data-ledger-metric="disbursements-explained"
          >
            {explainedPercent !== null ? `${explainedPercent}%` : "—"}
          </dd>
          {isUnavailable ? (
            <dd className="mt-1 text-sm text-muted">Tạm thời chưa tải được</dd>
          ) : explainedPercent === null ? (
            <dd className="mt-1 text-sm text-muted">Chưa phát sinh khoản chi</dd>
          ) : hasUnexplained ? (
            <dd className="mt-1 text-sm font-medium text-warning tabular-nums">
              Đã giải trình {formatVnd(stats.totalExplainedOutVnd)} · còn {formatCount(stats.totalUnexplainedOutCount)}{" "}
              khoản chưa giải trình
            </dd>
          ) : explainedPercent < 100 ? (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(stats.totalExplainedOutVnd)} / {formatVnd(stats.totalDisbursedVnd)}
            </dd>
          ) : (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(stats.totalExplainedOutVnd)}
            </dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Lượt ủng hộ &amp; đồng hành</dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", isUnavailable ? "text-muted" : "text-fg")}
            data-ledger-metric="contributors"
          >
            {isUnavailable ? "—" : formatCount(stats.totalContributorsCount)}
          </dd>
          <dd className="mt-1 text-sm text-muted">{contributorsHelper}</dd>
        </div>
      </dl>

      {stats !== null &&
        realtime.isRealtimeEnabled &&
        realtimeCoverage !== null &&
        realtimeCoverage.isRealtimeEnabled &&
        !realtimeCoverage.coverageUnavailable && (
          <RealtimeCoverageStrip realtime={realtime} coverage={realtimeCoverage} />
        )}

      {scopeNotes.length > 0 && (
        <p className="mt-4 border-t border-border pt-3 text-sm text-muted" data-ledger-scope-notes>
          {scopeNotes.join(" ")}
        </p>
      )}
    </section>
  )
}

function RealtimeCoverageStrip({
  realtime,
  coverage,
}: {
  realtime: PublicTingeeRealtimeSummary
  coverage: OpenLedgerRealtimeCoverage
}) {
  if (coverage.coverageUnavailable || coverage.realtimeLiveCampaignCount === null) {
    return null
  }
  const hasLive = coverage.liveCampaignCount > 0
  const hasLinked = coverage.realtimeLiveCampaignCount > 0
  const state = hasLinked ? "active" : hasLive ? "zero" : "empty"
  const allLinked = hasLive && coverage.realtimeLiveCampaignCount >= coverage.liveCampaignCount

  const figureText = hasLinked
    ? `${formatCount(coverage.realtimeLiveCampaignCount)}/${formatCount(coverage.liveCampaignCount)} chiến dịch đang gây quỹ (${coverage.realtimeLiveCampaignSharePercent}%)`
    : hasLive
      ? `0/${formatCount(coverage.liveCampaignCount)} chiến dịch đang gây quỹ`
      : "0 chiến dịch đang gây quỹ"

  const helperText = hasLinked
    ? allLinked
      ? `Đang bật cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) · Kết hợp đối soát chéo sao kê các ngân hàng tại Việt Nam.`
      : `Đang bật cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) · Các chiến dịch còn lại cập nhật qua sao kê các ngân hàng tại Việt Nam.`
    : hasLive
      ? `Chưa có chiến dịch đang gây quỹ nào liên kết tài khoản đối soát tự động (${realtime.scopePhrase}); các chiến dịch hiện tại cập nhật qua sao kê các ngân hàng tại Việt Nam.`
      : `Sẵn sàng cho ${realtime.scopePhrase}; số liệu phủ sóng sẽ tự cập nhật ngay khi có chiến dịch đang gây quỹ liên kết.`

  return (
    <div className="mt-4 flex flex-col gap-1 border-t border-border pt-4" data-realtime-coverage={state}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-medium text-fg">Phủ sóng đối soát tự động dưới 60 giây</span>
          <InfoTip
            id="ledger-realtime-coverage-info"
            label="Giải thích tỷ lệ chiến dịch đối soát tự động dưới 60 giây"
            className="shrink-0"
          >
            Chỉ tính các chiến dịch đang gây quỹ có tài khoản nhận đã liên kết đối soát tự động dưới 60 giây với{" "}
            {realtime.scopePhrase}. Tỷ lệ được làm tròn xuống (chỉ hiển thị 100% khi toàn bộ chiến dịch đang chạy đã
            liên kết). Các chiến dịch khác vẫn công khai sao kê đầy đủ cho các ngân hàng tại Việt Nam.
          </InfoTip>
        </div>
        <span
          className={clsx("text-sm font-semibold tabular-nums", hasLinked ? "text-primary" : "text-muted")}
          data-ledger-metric="realtime-coverage"
        >
          {figureText}
        </span>
      </div>
      <p className="max-w-[68ch] text-sm text-muted">{helperText}</p>
    </div>
  )
}

function FlowPanel({
  tone,
  icon,
  title,
  summary,
  steps,
  href,
  linkLabel,
}: {
  tone: "primary" | "accent"
  icon: ReactNode
  title: string
  summary: string
  steps: readonly { title: string; body: ReactNode }[]
  href: string
  linkLabel: string
}) {
  const tileClass = tone === "primary" ? "bg-primary-soft text-primary" : "bg-accent-soft text-accent"
  return (
    <div className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6 lg:p-8">
      <div className="flex items-start gap-3">
        <span className={clsx("inline-flex size-11 shrink-0 items-center justify-center rounded", tileClass)}>
          {icon}
        </span>
        <div className="min-w-0">
          <h3 className="text-h3">{title}</h3>
          <p className="mt-1 text-sm text-muted">{summary}</p>
        </div>
      </div>

      <ol className="mt-6 space-y-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className={clsx(
                "inline-flex size-6 shrink-0 items-center justify-center rounded text-sm font-semibold tabular-nums",
                tileClass
              )}
            >
              {index + 1}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-fg">{step.title}</p>
              <p className="mt-1 text-sm text-muted">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-6">
        <Link href={href} className="inline-flex min-h-11 items-center link">
          {linkLabel}
        </Link>
      </div>
    </div>
  )
}

function MechanismPoint({
  icon,
  title,
  infoId,
  infoLabel,
  infoText,
  children,
}: {
  icon: ReactNode
  title: string
  infoId?: string
  infoLabel?: string
  infoText?: string
  children: ReactNode
}) {
  return (
    <li className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
      <span className="justify-self-start text-primary">{icon}</span>
      <div className="mt-3 flex items-start gap-2">
        <h3 className="text-h3">{title}</h3>
        {infoLabel && infoText ? (
          <InfoTip id={infoId} label={infoLabel} className="mt-1 shrink-0">
            {infoText}
          </InfoTip>
        ) : null}
      </div>
      <p className="mt-2 max-w-[68ch] text-muted">{children}</p>
    </li>
  )
}
