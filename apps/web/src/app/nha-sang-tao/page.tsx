import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { PartnerFaqAccordion, type PartnerFaqItem } from "@/components/partners/PartnerFaqAccordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import {
  CheckBadgeIcon,
  EyeIcon,
  LedgerIcon,
  QrCodeIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { siteOrigin } from "@/lib/auth/origin"
import {
  buildBreadcrumbListJsonLd,
  buildFaqPageJsonLd,
  buildStaticWebPageJsonLd,
  canonicalJsonLdOrigin,
  safeJsonLd,
} from "@/lib/jsonld"

const PAGE_TITLE = "Chương trình Nhà sáng tạo tiên phong (Founding Creators)"
const PAGE_DESCRIPTION =
  "Give.vn đồng hành miễn phí cùng 5-10 nhà sáng tạo Việt Nam đầu tiên thuộc nhóm Indie Game & Board Game, Sách & truyện tranh độc lập, và Nghệ thuật & sản phẩm giới hạn. Phí nền tảng 0%, nhận tiền trực tiếp qua VietQR, sổ cái sản xuất công khai và không giữ tiền hộ."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/nha-sang-tao" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/nha-sang-tao",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${PAGE_TITLE} · Give`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/opengraph-image"],
  },
}

interface TargetGroup {
  readonly id: string
  readonly icon: ReactNode
  readonly title: string
  readonly description: string
  readonly examples: readonly string[]
  readonly href: string
  readonly linkLabel: string
}

const TARGET_GROUPS: readonly TargetGroup[] = [
  {
    id: "indie-game-board-game",
    icon: <SparkIcon width={24} height={24} />,
    title: "Indie Game & Board Game",
    description:
      "Nhóm phát triển trò chơi độc lập và xưởng board game Việt cần gọi vốn in ấn, sản xuất thành phần hoặc hoàn thiện bản phát hành đầu tiên.",
    examples: [
      "Board game gốc Việt, bản mở rộng hoặc hộp sưu tầm",
      "Indie game cần hoàn thiện mỹ thuật, âm thanh hoặc phát hành sớm",
      "Gói quà tặng Early Bird, bản chữ ký và bảng tên người đồng hành",
    ],
    href: "/tao-chien-dich?template=vn_indie_game_saas",
    linkLabel: "Bắt đầu với mẫu Indie Game →",
  },
  {
    id: "books-comics-publishing",
    icon: <LedgerIcon width={24} height={24} />,
    title: "Sách, truyện tranh & xuất bản độc lập",
    description:
      "Tác giả, họa sĩ truyện tranh và đơn vị xuất bản độc lập chuẩn bị in ấn sách ảnh, artbook, tiểu thuyết hoặc tuyển tập tranh minh họa.",
    examples: [
      "Truyện tranh dài tập, artbook hoặc ấn phẩm in bìa cứng",
      "Sách nghiên cứu, zine và ấn phẩm văn hóa phát hành giới hạn",
      "Hộp combo kèm bookmark, bản in nghệ thuật hoặc chữ ký tác giả",
    ],
    href: "/tao-chien-dich?template=vn_boardgame_book",
    linkLabel: "Bắt đầu với mẫu Sách & Board Game →",
  },
  {
    id: "art-limited-products",
    icon: <CheckBadgeIcon width={24} height={24} />,
    title: "Nghệ thuật & sản phẩm sáng tạo giới hạn",
    description:
      "Nghệ sĩ, nhà thiết kế và xưởng thủ công ra mắt lô sản xuất đầu tiên theo đơn đặt trước minh bạch về nguyên liệu, tiến độ và chi phí.",
    examples: [
      "Bản in nghệ thuật đánh số, gốm thủ công và đồ trang trí sáng tạo",
      "Phụ kiện thiết kế hoặc thiết bị sáng tạo sản xuất theo lô nhỏ",
      "Ấn phẩm kỷ niệm cho triển lãm, đêm nhạc hoặc cộng đồng người hâm mộ",
    ],
    href: "/tao-chien-dich?template=vn_hardware_craft",
    linkLabel: "Bắt đầu với mẫu Sản phẩm sáng tạo →",
  },
] as const

interface ComparisonRow {
  readonly id: string
  readonly criterion: string
  readonly give: string
  readonly international: string
}

const COMPARISON_ROWS: readonly ComparisonRow[] = [
  {
    id: "vietnam-eligibility",
    criterion: "Đăng ký trực tiếp tại Việt Nam",
    give: "Hỗ trợ đăng ký và vận hành trực tiếp cho nhà sáng tạo tại Việt Nam",
    international:
      "Nhiều nền tảng lớn chưa hỗ trợ đăng ký trực tiếp từ Việt Nam (ví dụ: Kickstarter hỗ trợ 25 quốc gia/vùng lãnh thổ, chưa có Việt Nam)",
  },
  {
    id: "platform-fee",
    criterion: "Phí nền tảng",
    give: "0% phí nền tảng",
    international:
      "Áp dụng biểu phí nền tảng và phí xử lý thanh toán riêng tùy quốc gia (nên tự kiểm tra trước khi đăng ký)",
  },
  {
    id: "payment-method",
    criterion: "Phương thức ủng hộ & nhận tiền",
    give: "Chuyển khoản VietQR trực tiếp về tài khoản ngân hàng nội địa đã xác minh, không yêu cầu thẻ quốc tế",
    international: "Thường yêu cầu thẻ thanh toán quốc tế và tài khoản nhận tiền tại quốc gia được hỗ trợ",
  },
  {
    id: "production-ledger",
    criterion: "Minh bạch chi phí sản xuất",
    give: "Sổ cái sản xuất và sao kê giao dịch công khai gắn trực tiếp trên trang dự án",
    international: "Chủ yếu dựa vào bài cập nhật tiến độ thủ công của chủ dự án",
  },
  {
    id: "custody-model",
    criterion: "Cơ chế dòng tiền",
    give: "Không giữ tiền hộ: người ủng hộ chỉ cam kết trong thời gian gọi vốn; khi dự án đạt 100% mục tiêu, hệ thống mới mở thanh toán VietQR trực tiếp về tài khoản dự án (nếu không đạt, cam kết tự động hủy)",
    international: "Thường thu hộ qua cổng thanh toán quốc tế rồi giải ngân theo kỳ sau khi kết thúc đợt gọi vốn",
  },
  {
    id: "local-onboarding",
    criterion: "Đồng hành chuẩn bị ra mắt",
    give: "Hỗ trợ chuẩn bị hoàn toàn miễn phí bằng tiếng Việt cho 5-10 dự án đầu tiên",
    international: "Tự triển khai theo tài liệu tiếng Anh, không có gói hỗ trợ bản địa hóa riêng cho Việt Nam",
  },
] as const

interface SupportPackageItem {
  readonly id: string
  readonly icon: ReactNode
  readonly title: string
  readonly description: string
  readonly href?: string
  readonly linkLabel?: string
}

const SUPPORT_PACKAGE_ITEMS: readonly SupportPackageItem[] = [
  {
    id: "pricing-reward-review",
    icon: <LedgerIcon width={24} height={24} />,
    title: "Rà soát định giá & thang quà tặng",
    description:
      "Cùng đội ngũ rà soát số lượng đặt tối thiểu (MOQ), phí đóng gói, phí giao hàng nội địa và cấu trúc các mốc Early Bird hoặc Combo để giữ biên an toàn trước khi mở gọi vốn.",
    href: "/du-toan-goi-von",
    linkLabel: "Mở công cụ dự toán gọi vốn →",
  },
  {
    id: "prelaunch-waitlist",
    icon: <UsersIcon width={24} height={24} />,
    title: "Thiết lập danh sách chờ VIP trước ngày mở bán",
    description:
      "Hướng dẫn dựng trang giới thiệu trước khi mở chiến dịch và cách thu thập danh sách người quan tâm sớm để có lực đẩy thực tế ngay trong những ngày đầu tiên.",
    href: "/tao-chien-dich?kind=creative",
    linkLabel: "Phác thảo dự án ngay →",
  },
  {
    id: "marketing-kit",
    icon: <QrCodeIcon width={24} height={24} />,
    title: "Bộ tư liệu truyền thông & áp phích VietQR",
    description:
      "Checklist nội dung giới thiệu, gợi ý lộ trình chia sẻ tiến độ sản xuất và công cụ tạo áp phích VietQR in ấn khổ A4/A5 hoặc thẻ chia sẻ mạng xã hội.",
    href: "/tao-poster-qr",
    linkLabel: "Mở trình tạo Poster VietQR →",
  },
  {
    id: "homepage-spotlight",
    icon: <EyeIcon width={24} height={24} />,
    title: "Giới thiệu nổi bật trên trang chủ Give.vn",
    description:
      "Các dự án hoàn thiện hồ sơ minh bạch, dự toán rõ ràng và lịch giao quà cụ thể sẽ được ưu tiên hiển thị trong khu vực giới thiệu của đợt Nhà sáng tạo tiên phong.",
    href: "/chien-dich?type=back",
    linkLabel: "Xem khu vực dự án sáng tạo →",
  },
] as const

const CREATOR_FAQS: readonly PartnerFaqItem[] = [
  {
    id: "founding-who-can-apply",
    question: "Những ai phù hợp với Chương trình Nhà sáng tạo tiên phong?",
    answer:
      "Đợt đầu ưu tiên 5-10 cá nhân, nhóm độc lập hoặc xưởng nhỏ tại Việt Nam thuộc ba nhóm: Indie Game & Board Game; Sách, truyện tranh & xuất bản độc lập; Nghệ thuật & sản phẩm sáng tạo giới hạn. Dự án cần có bản mẫu hoặc kế hoạch sản xuất rõ ràng, tiến độ giao quà thực tế và cam kết công khai sổ cái sản xuất.",
  },
  {
    id: "founding-free-no-grants",
    question: "Gói hỗ trợ có thực sự miễn phí và có kèm tiền tài trợ hay vốn đầu tư không?",
    answer:
      "Phí nền tảng là 0% và gói hỗ trợ chuẩn bị ra mắt hoàn toàn miễn phí, không thu cổ phần và không ràng buộc độc quyền. Tuy nhiên, Give.vn và DOS không hứa hẹn hay cung cấp khoản tài trợ không hoàn lại (grant), vốn đầu tư hay cam kết doanh thu gọi vốn cho dự án.",
  },
  {
    id: "founding-direct-vietqr",
    question: "Dòng tiền trên Give.vn khác gì so với các nền tảng gọi vốn quốc tế?",
    answer:
      "Trên nhiều nền tảng gọi vốn quốc tế, nhà sáng tạo tại Việt Nam khó đăng ký trực tiếp (ví dụ: Kickstarter hiện chỉ hỗ trợ 25 quốc gia/vùng lãnh thổ và chưa có Việt Nam) và người ủng hộ thường cần thẻ thanh toán quốc tế. Trên Give.vn, nhà sáng tạo tại Việt Nam đăng ký trực tiếp và áp dụng cơ chế đạt đủ 100% mục tiêu mới thu tiền: người ủng hộ chỉ tạo cam kết trong lúc gọi vốn, thanh toán VietQR trực tiếp về tài khoản ngân hàng đã xác minh chỉ mở khi dự án đạt 100% mục tiêu (nếu chưa đạt, cam kết tự động hủy). Give.vn không giữ tiền hộ và dự án cập nhật sổ cái sản xuất công khai.",
  },
  {
    id: "founding-separate-from-csr",
    question: "Dự án sáng tạo có được dùng chứng nhận từ thiện hay cơ chế CSR 1:1 không?",
    answer:
      "Không. Gọi vốn sáng tạo hoàn toàn tách biệt với hoạt động từ thiện cộng đồng. Dự án sáng tạo không dùng hồ sơ Nghị định 93/2021 và không tham gia chương trình chứng nhận đối ứng CSR 1:1. Nếu có nhãn hàng thương mại tài trợ, thỏa thuận được thực hiện trực tiếp giữa hai bên và công khai tách bạch.",
  },
  {
    id: "founding-tax-legal-neutral",
    question: "Give.vn có tư vấn thuế, xuất hóa đơn hay đảm bảo kết quả giao quà không?",
    answer:
      "Give.vn là hạ tầng phần mềm công khai thông tin và không thay mặt người tổ chức giữ tiền, xuất hóa đơn, kê khai thuế hay bảo đảm việc giao hàng. Nhà sáng tạo tự chịu trách nhiệm về chất lượng sản phẩm, tiến độ hoàn trả (nếu áp dụng) và nghĩa vụ thuế, pháp lý theo quy định Việt Nam cùng đơn vị tư vấn độc lập.",
  },
  {
    id: "founding-how-to-start",
    question: "Tôi cần chuẩn bị gì để đăng ký đợt đầu?",
    answer:
      "Bạn chỉ cần phác thảo mục tiêu, mô tả sản phẩm hoặc bản mẫu hiện có, lập dự toán sơ bộ bằng công cụ Dự toán gọi vốn và xác định lịch dự kiến giao quà. Sau đó gửi thông tin qua trang Liên hệ hoặc tạo bản nháp dự án tại trang Tạo dự án gọi vốn sáng tạo để đội ngũ Give.vn trao đổi trực tiếp.",
  },
] as const

/**
 * Give Founding Creators Program landing page (`/nha-sang-tao`, Give v140D,
 * DOS/Give#1827).
 *
 * Strict invariants:
 * - Zero DB calls, zero `Set-Cookie`, zero AI spend, zero client JS state.
 * - Single `container-page`, vertical rhythm 64px phone / 96px desktop.
 * - One primary CTA per screen region; zero nested bordered cards.
 * - Semantic tokens only, 44px touch targets (`min-h-11`), zero U+2014 em-dashes.
 * - Strictly separates creative crowdfunding from charity CSR / Decree 93 and
 *   preserves `#1208` zero-custody / no-grant / tax neutrality.
 */
export default function FoundingCreatorsPage() {
  const canonicalOrigin = canonicalJsonLdOrigin(siteOrigin())
  const webPageJsonLd = buildStaticWebPageJsonLd({
    origin: canonicalOrigin,
    type: "WebPage",
    path: "/nha-sang-tao",
    name: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
  })
  const faqJsonLd = buildFaqPageJsonLd(CREATOR_FAQS)
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Chương trình Nhà sáng tạo tiên phong", path: "/nha-sang-tao" },
      ])
    : null

  return (
    <div data-founding-creators-page-root="" className="min-w-0">
      {webPageJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}

      {/* Editorial Hero */}
      <section className="border-b border-border bg-linear-to-b from-primary-soft/35 via-surface/65 to-bg">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="accent" wrap icon={<SparkIcon width={14} height={14} />}>
              Give Founding Creators · Đợt đầu 5-10 dự án
            </Badge>
            <h1 className="mt-4 max-w-[24ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Đưa dự án sáng tạo Việt ra mắt với 0% phí nền tảng
            </h1>
            <div className="mt-4 flex items-start gap-2 sm:mt-6">
              <p className="max-w-[68ch] min-w-0 text-muted">
                Chương trình Nhà sáng tạo tiên phong đồng hành miễn phí cùng 5-10 nhóm làm Indie Game, Board Game, sách
                độc lập và sản phẩm nghệ thuật giới hạn tại Việt Nam. Nhận tiền trực tiếp qua VietQR, minh bạch sổ cái
                sản xuất và giữ trọn quyền chủ động với dự án.
              </p>
              <InfoTip
                id="founding-hero-neutrality-info"
                label="Giải thích nguyên tắc không giữ tiền hộ và không hứa hẹn tài trợ"
                className="mt-1 shrink-0"
              >
                Give.vn là hạ tầng phần mềm, không giữ tiền hộ và không hứa hẹn tài trợ hay vốn đầu tư từ DOS. Tiền ủng
                hộ chuyển thẳng vào tài khoản ngân hàng đã xác minh của người tổ chức; thuế, hóa đơn và nghĩa vụ giao
                quà do chủ dự án tự thực hiện theo quy định.
              </InfoTip>
            </div>

            <div
              data-founding-hero-actions=""
              className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2"
            >
              <ButtonLink href="/tao-chien-dich?kind=creative" size="lg" className="max-sm:w-full">
                Tạo dự án gọi vốn 0% phí
              </ButtonLink>
              <Link href="/du-toan-goi-von" className="inline-flex min-h-11 items-center justify-center link">
                Dự toán gọi vốn &amp; điểm hòa vốn
              </Link>
              <Link href="/lien-he" className="inline-flex min-h-11 items-center justify-center link">
                Liên hệ đăng ký đợt đầu
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: 3 Target Creator Verticals */}
      <section
        id="nhom-du-an"
        aria-labelledby="nhom-du-an-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="nhom-du-an-heading" className="text-h2 text-balance">
          Ba nhóm dự án trọng tâm trong đợt đầu
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Tập trung vào ba lĩnh vực có cộng đồng ủng hộ thực chất và nhu cầu gọi vốn sản xuất nội địa rõ ràng tại Việt
          Nam.
        </p>

        <ul data-founding-target-groups="" className="mt-6 grid gap-6 md:grid-cols-3">
          {TARGET_GROUPS.map((group) => (
            <li
              key={group.id}
              data-target-group={group.id}
              className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6"
            >
              <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-accent-soft text-accent">
                {group.icon}
              </span>
              <h3 className="mt-4 text-h3 text-balance">{group.title}</h3>
              <div className="mt-2 min-w-0 space-y-3">
                <p className="max-w-[68ch] min-w-0 text-muted">{group.description}</p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg">
                  {group.examples.map((example) => (
                    <li key={example} className="break-words">
                      {example}
                    </li>
                  ))}
                </ul>
              </div>
              <Link href={group.href} className="mt-4 inline-flex min-h-11 items-center justify-self-start link">
                {group.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Section 2: Honest Vietnam Differentiation Table */}
      <section
        id="khac-biet"
        aria-labelledby="khac-biet-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="khac-biet-heading" className="text-h2 text-balance">
            Khác biệt thực tế cho nhà sáng tạo tại Việt Nam
          </h2>
          <InfoTip
            id="founding-comparison-scope-info"
            label="Giải thích phạm vi bảng so sánh với nền tảng gọi vốn quốc tế"
          >
            Bảng so sánh tập trung vào khả năng tiếp cận thực tế tại Việt Nam và cơ chế minh bạch dòng tiền. Give.vn
            không đưa ra tỷ lệ phí chưa kiểm chứng của bên thứ ba; bạn nên xem biểu phí chính thức trước khi lựa chọn.
          </InfoTip>
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          Đối chiếu trung thực các điểm khác biệt về đăng ký, thanh toán nội địa và minh bạch sản xuất.
        </p>

        <div data-founding-comparison="" className="mt-6 card">
          <Table regionLabelledBy="khac-biet-caption" scrollHint>
            <TableCaption id="khac-biet-caption" className="sr-only">
              So sánh Give.vn và các nền tảng gọi vốn quốc tế cho nhà sáng tạo tại Việt Nam
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-44 text-fg">Tiêu chí</TableHead>
                <TableHead className="min-w-60 text-primary">Give.vn</TableHead>
                <TableHead className="min-w-60 text-fg">Nền tảng gọi vốn quốc tế</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {COMPARISON_ROWS.map((row) => (
                <TableRow key={row.id} data-comparison-row={row.id}>
                  <TableHead scope="row" className="align-top font-semibold text-fg">
                    {row.criterion}
                  </TableHead>
                  <TableCell className="text-fg">{row.give}</TableCell>
                  <TableCell className="text-muted">{row.international}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p data-founding-comparison-note="" className="mt-3 max-w-[68ch] text-sm text-muted">
          Thông tin số quốc gia của Kickstarter dựa trên danh sách hỗ trợ chính thức (kiểm tra tháng 01/2027); Give.vn
          không trích dẫn phần trăm phí chưa kiểm chứng của bên thứ ba, vui lòng xem điều khoản chính thức trước khi
          đăng ký.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/du-toan-goi-von" className="inline-flex min-h-11 items-center link">
            Tự lập dự toán gọi vốn, phí ship &amp; điểm hòa vốn →
          </Link>
        </div>
      </section>

      {/* Section 3: Free Launch-Prep Support Package */}
      <section
        id="goi-ho-tro"
        aria-labelledby="goi-ho-tro-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="goi-ho-tro-heading" className="text-h2 text-balance">
          Gói hỗ trợ chuẩn bị ra mắt miễn phí cho 5-10 dự án đầu tiên
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Miễn phí hoàn toàn, không lấy cổ phần và không ràng buộc độc quyền. Tập trung vào công cụ thực tế giúp bạn
          chuẩn bị chỉn chu trước ngày mở gọi vốn.
        </p>

        <ul data-founding-support-package="" className="mt-6 grid gap-8 md:grid-cols-2 md:gap-6">
          {SUPPORT_PACKAGE_ITEMS.map((item) => (
            <li key={item.id} className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0">
              <span className="justify-self-start text-primary">{item.icon}</span>
              <h3 className="mt-3 text-h3 text-balance">{item.title}</h3>
              <p className="mt-2 max-w-[68ch] text-muted">{item.description}</p>
              {item.href && item.linkLabel ? (
                <Link href={item.href} className="mt-2 inline-flex min-h-11 items-center justify-self-start link">
                  {item.linkLabel}
                </Link>
              ) : (
                <span aria-hidden="true" />
              )}
            </li>
          ))}
        </ul>

        <Callout tone="neutral" title="Tiêu chí lựa chọn & phạm vi chương trình" className="mt-8">
          <p className="max-w-[68ch] text-sm text-fg">
            Chương trình ưu tiên nhóm sáng tạo tại Việt Nam có sản phẩm hoặc bản mẫu rõ ràng, dự toán chi phí minh bạch
            và cam kết cập nhật sổ cái sản xuất. Đây là gói hỗ trợ công cụ và chuẩn bị truyền thông: DOS và Give.vn
            không cam kết hay cung cấp khoản tài trợ (grant), vốn đầu tư hoặc bảo đảm đạt mục tiêu gọi vốn.
          </p>
        </Callout>
      </section>

      {/* Section 4: Separation from Charity CSR & Zero-Custody */}
      <section
        id="nguyen-tac"
        aria-labelledby="nguyen-tac-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="nguyen-tac-heading" className="text-h2 text-balance">
          Tách bạch rõ khỏi cơ chế từ thiện và không giữ tiền hộ
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Đảm bảo minh bạch cho cả người ủng hộ dự án sáng tạo, nhãn hàng đồng hành thương mại và các chiến dịch thiện
          nguyện.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="min-w-0 rounded-md bg-surface p-6">
            <span className="inline-flex size-11 items-center justify-center rounded bg-accent-soft text-accent">
              <SparkIcon width={24} height={24} />
            </span>
            <h3 className="mt-4 text-h3">Tách biệt hoàn toàn với CSR từ thiện</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Dự án sáng tạo là hình thức gọi vốn đổi quà hoặc đặt trước sản phẩm, không phải kêu gọi từ thiện. Do đó dự
              án sáng tạo không áp dụng hồ sơ Nghị định 93/2021 và không nằm trong cơ chế chứng nhận tài trợ đối ứng CSR
              1:1 của doanh nghiệp. Mọi hợp tác nhãn hàng thương mại (nếu có) được thỏa thuận và công khai riêng.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
              <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center link">
                Dành cho tổ chức từ thiện →
              </Link>
              <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center link">
                Cơ chế CSR 1:1 cho doanh nghiệp →
              </Link>
            </div>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-6">
            <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
              <ShieldIcon width={24} height={24} />
            </span>
            <h3 className="mt-4 text-h3">Không giữ tiền hộ &amp; trung lập thuế</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Give.vn không thu hộ, không giữ tiền ủng hộ và không bảo đảm kết quả giao quà. Với dự án sáng tạo, người
              ủng hộ chỉ tạo cam kết trước; thanh toán VietQR trực tiếp về tài khoản ngân hàng đã xác minh của chủ dự án
              chỉ mở khi dự án đạt 100% mục tiêu (nếu không đạt, cam kết tự động hủy). Nghĩa vụ hóa đơn, kê khai thuế,
              bảo hành và hoàn trả (nếu có) thuộc trách nhiệm trực tiếp của nhà sáng tạo theo quy định pháp luật hiện
              hành; vui lòng tham vấn chuyên gia thuế hoặc pháp lý độc lập.
            </p>
            <div className="mt-3">
              <Link href="/dieu-khoan" className="inline-flex min-h-11 items-center link">
                Đọc điều khoản sử dụng →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: FAQ */}
      <PartnerFaqAccordion
        id="hoi-dap-nha-sang-tao"
        heading="Câu hỏi thường gặp về Chương trình Nhà sáng tạo tiên phong"
        description="Giải đáp về đối tượng ưu tiên, chính sách 0% phí nền tảng, tách bạch với cơ chế từ thiện CSR và cách bắt đầu."
        items={CREATOR_FAQS}
        className="container-page pt-16 lg:pt-24"
      />

      {/* Section 6: Bottom CTA Band */}
      <section
        aria-labelledby="san-sang-nha-sang-tao-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24"
      >
        <div className="container-page flex flex-col gap-6 py-16 md:flex-row md:items-center md:justify-between md:gap-8">
          <div className="min-w-0">
            <h2 id="san-sang-nha-sang-tao-heading" className="text-h2 text-balance">
              Sẵn sàng chuẩn bị dự án gọi vốn đầu tiên?
            </h2>
            <p className="mt-2 max-w-[68ch] text-muted">
              Bắt đầu bằng bản nháp dự án 0% phí, lập dự toán hòa vốn hoặc gửi thông tin để đội ngũ Give.vn trao đổi
              trực tiếp.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link href="/du-toan-goi-von" className="inline-flex min-h-11 items-center link">
                Tính dự toán gọi vốn →
              </Link>
              <Link href="/lien-he" className="inline-flex min-h-11 items-center link">
                Liên hệ đăng ký đợt đầu →
              </Link>
              <Link
                href="/huong-dan/goi-von-cong-dong"
                data-guide-deep-link="goi-von-cong-dong"
                className="inline-flex min-h-11 items-center link print:hidden"
              >
                Đọc cẩm nang gọi vốn 30 ngày →
              </Link>
            </div>
          </div>
          <ButtonLink href="/tao-chien-dich?kind=creative" size="lg" className="shrink-0 max-md:w-full">
            Tạo dự án gọi vốn 0% phí
          </ButtonLink>
        </div>
      </section>
    </div>
  )
}
