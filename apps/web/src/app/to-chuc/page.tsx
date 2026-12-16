import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"

import { VerificationBadge } from "@/components/badges"
import { OrganizerAvatar } from "@/components/OrganizerAvatar"
import { Badge } from "@/components/ui/Badge"
import { Button, buttonClass, ButtonLink } from "@/components/ui/Button"
import { Dropdown } from "@/components/ui/Dropdown"
import { EmptyState } from "@/components/ui/EmptyState"
import { CheckIcon, ChevronDownIcon, ClockIcon, CloseIcon, SearchIcon, UsersIcon } from "@/components/ui/icons"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { SegmentedNav } from "@/components/ui/Tabs"
import { TagLink } from "@/components/ui/Tag"
import { siteOrigin } from "@/lib/auth/origin"
import { formatVnd } from "@/lib/format"
import { safeJsonLd } from "@/lib/jsonld"
import {
  buildOrganizerDirectoryJsonLd,
  DEFAULT_ORGANIZER_DIRECTORY,
  filterAndSortOrganizers,
  loadOrganizerDirectory,
  ORGANIZER_DIRECTORY_ACTIVITIES,
  ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT,
  ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE,
  ORGANIZER_DIRECTORY_KINDS,
  ORGANIZER_DIRECTORY_MAX_PAGE,
  ORGANIZER_DIRECTORY_SORTS,
  organizerDirectoryHref,
  parseOrganizerDirectoryFilters,
  type OrganizerDirectoryEntry,
} from "@/lib/organizer-directory"
import { organizerProfileHref } from "@/lib/organizer-handle"
import { ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"

// RootLayout reads headers()/cookies() for CSP and session chrome, so route-segment ISR is bypassed;
// loadOrganizerDirectory() caches the public snapshot for 300s at the data layer via unstable_cache.
const DIRECTORY_TITLE = "Người tổ chức minh bạch"
const DIRECTORY_DESCRIPTION =
  "Tìm kiếm, lọc và so sánh các tổ chức và cá nhân công khai sao kê minh bạch từng đồng trên Give."

export const metadata: Metadata = {
  title: DIRECTORY_TITLE,
  description: DIRECTORY_DESCRIPTION,
  alternates: { canonical: "/to-chuc" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${DIRECTORY_TITLE} · Give`,
    description: DIRECTORY_DESCRIPTION,
    url: "/to-chuc",
    images: [
      {
        url: "/to-chuc/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${DIRECTORY_TITLE} · Give`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${DIRECTORY_TITLE} · Give`,
    description: DIRECTORY_DESCRIPTION,
    images: ["/to-chuc/opengraph-image"],
  },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/** The id of the n-th card (1-based), so "Xem thêm" lands on the first new one. */
const cardId = (n: number) => `nguoi-to-chuc-${n}`

function MenuLinks({ label, items }: { label: string; items: { href: string; label: string; current: boolean }[] }) {
  return (
    <nav aria-label={label}>
      <ul>
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={clsx(
                "flex min-h-11 items-center gap-3 rounded px-2 text-sm focus-visible:-outline-offset-4",
                item.current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
              )}
            >
              <span className="inline-flex size-5 shrink-0 items-center justify-center">
                {item.current && <CheckIcon width={16} height={16} />}
              </span>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const NAME_FROM = {
  lg: "sr-only lg:not-sr-only lg:whitespace-nowrap",
  xl: "sr-only xl:not-sr-only xl:whitespace-nowrap",
} as const

function MenuSummary({
  name,
  value,
  nameFrom = "lg",
}: {
  name: string
  value: string
  nameFrom?: keyof typeof NAME_FROM
}) {
  return (
    <>
      <span className="relative min-w-0 truncate">
        <span className={NAME_FROM[nameFrom]}>{name}: </span>
        {value}
      </span>
      <ChevronDownIcon width={16} height={16} className="shrink-0" />
    </>
  )
}

function OrganizerDirectoryCard({ organizer, id }: { organizer: OrganizerDirectoryEntry; id: string }) {
  const explainedPercent = organizer.disbursementsExplainedPercent
  const explainedClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const metaParts: string[] = [`${COUNT.format(organizer.publicCampaignCount)} chiến dịch`]
  if (organizer.liveCampaignCount > 0) {
    metaParts.push(`${COUNT.format(organizer.liveCampaignCount)} đang gây quỹ`)
  } else if (organizer.completedCampaignCount > 0) {
    metaParts.push(`${COUNT.format(organizer.completedCampaignCount)} đã hoàn thành`)
  }
  if (organizer.publishedImpactReportCount > 0) {
    metaParts.push(`${COUNT.format(organizer.publishedImpactReportCount)} báo cáo tổng kết`)
  }

  return (
    <article
      id={id}
      data-ring-box
      data-organizer-card={organizer.handle}
      className={clsx(
        "group relative row-span-3 grid min-w-0 scroll-mt-24 grid-rows-subgrid gap-y-0 card p-4 sm:p-6",
        "transition-[border-color,box-shadow] duration-150",
        "hover:border-muted hover:shadow-card-hover",
        "motion-reduce:transition-none"
      )}
    >
      <div className="flex min-w-0 items-start gap-3 pb-4">
        <OrganizerAvatar displayName={organizer.displayName} avatarUrl={null} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <VerificationBadge status={organizer.verificationStatus} />
            <Badge tone="neutral">{ORGANIZER_KIND_LABELS[organizer.kind]}</Badge>
          </div>
          <h3 className="mt-2 line-clamp-2 text-h3 break-words">
            <Link
              href={organizerProfileHref(organizer.handle)}
              className="group-hover:underline group-hover:underline-offset-4 after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
            >
              {organizer.displayName}
            </Link>
          </h3>
          <p className="mt-1 truncate text-sm text-muted">@{organizer.handle}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 content-start gap-4 border-t border-border py-4">
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tiền đã nhận qua sao kê</dt>
          <dd
            className="mt-1 text-base font-bold break-words text-fg tabular-nums"
            data-organizer-metric="verified-raised"
          >
            {formatVnd(organizer.totalVerifiedRaisedVnd)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Chi tiêu đã giải trình</dt>
          <dd
            className={clsx("mt-1 text-base font-bold tabular-nums", explainedClass)}
            data-organizer-metric="disbursements-explained"
          >
            {explainedPercent !== null ? `${explainedPercent}%` : "—"}
          </dd>
        </div>
      </dl>

      <div className="border-t border-border pt-3">
        <p className="text-sm text-muted tabular-nums">{metaParts.join(" · ")}</p>
        {organizer.totalUnexplainedOutCount > 0 && (
          <p className="mt-1 text-sm font-medium text-warning tabular-nums">
            Còn {COUNT.format(organizer.totalUnexplainedOutCount)} khoản chi chưa giải trình
          </p>
        )}
      </div>
    </article>
  )
}

/**
 * Public Verified Organizers Directory (`/to-chuc`, DOS/Give#405).
 *
 * Follows DESIGN.md §8 Discovery list template:
 * - H1 + one-line subtitle
 * - Search by name/handle (`?q=`)
 * - Single-row filter bar: kind segmented nav (`Tất cả / Tổ chức / Cá nhân`),
 *   activity dropdown (`Tất cả / Đang gây quỹ`), result count, sort dropdown
 * - Active filter chips
 * - 3-col responsive card grid with monogram `OrganizerAvatar` tiles (zero N+1 RPCs)
 * - Centered pagination ("Đang xem X trên Y người tổ chức" + "Xem thêm")
 * - `CollectionPage` / `ItemList` JSON-LD via `safeJsonLd`
 * - Strictly anonymous `dbAs()` only via `loadOrganizerDirectory()` (cached 300s, fail-open).
 */
export default async function OrganizersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [rawParams, snapshot] = await Promise.all([searchParams, loadOrganizerDirectory()])
  const filters = parseOrganizerDirectoryFilters(rawParams)

  const allOrganizers = snapshot?.organizers ?? []
  const matchedOrganizers = snapshot ? filterAndSortOrganizers(allOrganizers, filters) : []
  const total = matchedOrganizers.length
  const visibleLimit = filters.page * ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE
  const visibleOrganizers = matchedOrganizers.slice(0, visibleLimit)
  const shown = visibleOrganizers.length
  const more = shown < total && filters.page < ORGANIZER_DIRECTORY_MAX_PAGE

  const activityOption =
    ORGANIZER_DIRECTORY_ACTIVITIES.find((a) => a.value === filters.activity) ?? ORGANIZER_DIRECTORY_ACTIVITIES[0]
  const sortOption = ORGANIZER_DIRECTORY_SORTS.find((s) => s.value === filters.sort) ?? ORGANIZER_DIRECTORY_SORTS[0]

  const keep = {
    kind: filters.kind,
    activity: filters.activity,
    q: filters.q,
    sort: filters.sort,
  }

  const hasActiveChips = Boolean(filters.q || filters.kind || filters.activity !== DEFAULT_ORGANIZER_DIRECTORY.activity)
  const hasFilter = hasActiveChips
  const countText = `${COUNT.format(total)} người tổ chức`

  const scopeNotes: string[] = []
  if (snapshot?.isTruncated) {
    scopeNotes.push(
      `Đang tổng hợp từ ${COUNT.format(ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT)} chiến dịch công khai đầu tiên trên hệ thống.`
    )
  }
  if (snapshot && snapshot.excludedNonVndCampaignCount > 0) {
    scopeNotes.push(
      `Các tổng tiền chỉ tính bằng VND (${COUNT.format(snapshot.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị tiền khác không cộng vào tổng VND).`
    )
  }

  const origin = siteOrigin()
  const directoryJsonLd =
    origin && snapshot
      ? buildOrganizerDirectoryJsonLd({
          origin,
          organizers: visibleOrganizers,
        })
      : null

  return (
    <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
      {directoryJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(directoryJsonLd) }} />
      )}

      <h1 className="text-h1-phone tracking-tight sm:text-h1">{DIRECTORY_TITLE}</h1>
      <p className="mt-2 max-w-[68ch] text-muted">
        Tìm kiếm và so sánh các tổ chức, cá nhân công khai sao kê từng đồng trên Give.
      </p>

      <form
        action="/to-chuc"
        method="get"
        className="mt-6 flex max-w-[480px] gap-2"
        role="search"
        aria-label="Tìm người tổ chức"
      >
        {filters.kind && <input type="hidden" name="kind" value={filters.kind} />}
        {filters.activity !== DEFAULT_ORGANIZER_DIRECTORY.activity && (
          <input type="hidden" name="activity" value={filters.activity} />
        )}
        {filters.sort !== DEFAULT_ORGANIZER_DIRECTORY.sort && <input type="hidden" name="sort" value={filters.sort} />}
        <label htmlFor="organizer-q" className="sr-only">
          Tìm người tổ chức theo tên hoặc @handle
        </label>
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            key={filters.q ?? ""}
            id="organizer-q"
            name="q"
            type="search"
            defaultValue={filters.q ?? ""}
            placeholder="Tìm theo tên hoặc @handle"
            className="field pl-10"
            maxLength={80}
          />
        </div>
        <Button type="submit" variant="secondary" className="shrink-0">
          Tìm
        </Button>
      </form>

      <div className="mt-6 border-b border-border pb-4 sm:mt-8 sm:pb-6">
        <ScrollRow
          ringRoom
          coverClassName="md:hidden"
          wrapClassName="-my-1"
          className="gap-2 py-1 md:overflow-visible lg:gap-3"
        >
          <SegmentedNav
            label="Loại người tổ chức"
            items={ORGANIZER_DIRECTORY_KINDS.map((tab) => ({
              href: organizerDirectoryHref({ ...keep, kind: tab.value }),
              label: tab.label,
              current: filters.kind === tab.value,
            }))}
          />
          <Dropdown title="Hoạt động" summary={<MenuSummary name="Hoạt động" value={activityOption.label} />}>
            <MenuLinks
              label="Hoạt động"
              items={ORGANIZER_DIRECTORY_ACTIVITIES.map((item) => ({
                href: organizerDirectoryHref({ ...keep, activity: item.value }),
                label: item.label,
                current: item.value === filters.activity,
              }))}
            />
          </Dropdown>
          <div className="ml-auto flex shrink-0 items-center gap-4 pl-2">
            {snapshot && <p className="hidden shrink-0 text-sm text-muted lg:block">{countText}</p>}
            <Dropdown
              title="Sắp xếp"
              panelClassName="md:right-0 md:left-auto"
              summary={<MenuSummary name="Sắp xếp" value={sortOption.label} nameFrom="xl" />}
            >
              <MenuLinks
                label="Sắp xếp"
                items={ORGANIZER_DIRECTORY_SORTS.map((item) => ({
                  href: organizerDirectoryHref({ ...keep, sort: item.value }),
                  label: item.label,
                  current: item.value === filters.sort,
                }))}
              />
            </Dropdown>
          </div>
        </ScrollRow>
        {snapshot && <p className="mt-2 text-sm text-muted lg:hidden">{countText}</p>}
      </div>

      {hasActiveChips && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Đang lọc:</span>
          {filters.kind && (
            <TagLink
              href={organizerDirectoryHref({ ...keep, kind: null })}
              aria-label={`Bỏ lọc loại ${ORGANIZER_KIND_LABELS[filters.kind]}`}
            >
              {ORGANIZER_KIND_LABELS[filters.kind]}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {filters.activity !== DEFAULT_ORGANIZER_DIRECTORY.activity && (
            <TagLink
              href={organizerDirectoryHref({ ...keep, activity: DEFAULT_ORGANIZER_DIRECTORY.activity })}
              aria-label={`Bỏ lọc hoạt động ${activityOption.label}`}
            >
              {activityOption.label}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {filters.q && (
            <TagLink href={organizerDirectoryHref({ ...keep, q: null })} aria-label={`Bỏ tìm “${filters.q}”`}>
              “{filters.q}”
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          <Link
            href={organizerDirectoryHref({ sort: filters.sort })}
            className="inline-flex min-h-11 items-center link"
          >
            Xoá tất cả
          </Link>
        </div>
      )}

      {scopeNotes.length > 0 && (
        <p className="mt-4 max-w-[68ch] text-sm text-muted" data-directory-scope-notes>
          {scopeNotes.join(" ")}
        </p>
      )}

      <section
        className="mt-6"
        aria-labelledby="results-heading"
        data-organizer-directory={snapshot ? "live" : "unavailable"}
      >
        <h2 id="results-heading" className="sr-only">
          Danh sách người tổ chức
        </h2>
        {!snapshot ? (
          <EmptyState
            title="Tạm thời chưa tải được danh bạ"
            icon={<ClockIcon width={40} height={40} />}
            action={
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
            }
          >
            Không đọc được dữ liệu người tổ chức lúc này. Hãy thử lại sau ít phút.
          </EmptyState>
        ) : shown > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {visibleOrganizers.map((organizer, index) => (
              <OrganizerDirectoryCard key={organizer.handle} id={cardId(index + 1)} organizer={organizer} />
            ))}
          </div>
        ) : hasFilter ? (
          <EmptyState
            title="Không có người tổ chức nào khớp bộ lọc"
            icon={<SearchIcon width={40} height={40} />}
            action={
              <Link href="/to-chuc" className={buttonClass({ variant: "secondary" })}>
                Xoá bộ lọc
              </Link>
            }
          >
            Thử từ khoá khác, chọn loại người tổ chức hoặc trạng thái hoạt động khác.
          </EmptyState>
        ) : (
          <EmptyState
            title="Chưa có người tổ chức công khai nào"
            icon={<UsersIcon width={40} height={40} />}
            action={
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
            }
          >
            Hồ sơ người tổ chức có chiến dịch công khai trên Give sẽ hiển thị tại đây.
          </EmptyState>
        )}

        {shown > 0 && (
          <div className="mt-12 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted">
              Đang xem {COUNT.format(shown)} trên {countText}
            </p>
            {more ? (
              <Link
                href={organizerDirectoryHref({ ...keep, page: filters.page + 1 }, cardId(shown + 1))}
                className={buttonClass({ variant: "secondary" })}
              >
                Xem thêm
              </Link>
            ) : (
              shown < total && <p className="text-sm text-muted">Chọn thêm bộ lọc để xem các người tổ chức còn lại.</p>
            )}
          </div>
        )}
      </section>

      <section
        aria-labelledby="to-chuc-cta-heading"
        data-organizer-directory-bridge
        className="mt-16 rounded-md bg-surface p-6 sm:p-8 lg:mt-24"
      >
        <h2 id="to-chuc-cta-heading" className="text-h2 text-balance">
          Bạn là tổ chức gây quỹ hoặc doanh nghiệp tài trợ CSR?
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mở chiến dịch 0% phí nền tảng với tài khoản ngân hàng riêng theo Nghị định 93/2021, hoặc kết nối chương trình
          tài trợ đối ứng 1:1 cùng các tổ chức đã xác minh trên Give.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
          <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
            Tạo chiến dịch miễn phí
          </ButtonLink>
          <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
            Dành cho tổ chức &amp; nhà vận động
          </Link>
          <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
            Tài trợ đối ứng CSR 1:1
          </Link>
        </div>
      </section>
    </div>
  )
}
