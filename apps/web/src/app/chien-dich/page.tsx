import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { CAMPAIGNS_JSON_FEED_PATH, CAMPAIGNS_JSON_FEED_TITLE } from "@/lib/json-feed"
import { CAMPAIGNS_RSS_PATH, CAMPAIGNS_RSS_TITLE } from "@/lib/rss-feed"

import { CampaignsContent } from "./CampaignsContent"
import CampaignsDiscoveryLoading from "./CampaignsDiscoveryLoading"

const DISCOVERY_TITLE = "Khám phá chiến dịch"
const DISCOVERY_DESCRIPTION = "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give."

export const metadata: Metadata = {
  title: DISCOVERY_TITLE,
  description: DISCOVERY_DESCRIPTION,
  alternates: {
    canonical: "/chien-dich",
    types: {
      "application/rss+xml": [{ url: CAMPAIGNS_RSS_PATH, title: CAMPAIGNS_RSS_TITLE }],
      "application/feed+json": [{ url: CAMPAIGNS_JSON_FEED_PATH, title: CAMPAIGNS_JSON_FEED_TITLE }],
    },
  },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: DISCOVERY_TITLE,
    description: DISCOVERY_DESCRIPTION,
    url: "/chien-dich",
    images: [
      {
        url: "/chien-dich/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${DISCOVERY_TITLE} · Give`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DISCOVERY_TITLE,
    description: DISCOVERY_DESCRIPTION,
    images: ["/chien-dich/opengraph-image"],
  },
}

/**
 * Discovery route entry (`/chien-dich`): keeps `CampaignsDiscoveryLoading`
 * inside a route-local `<Suspense>` boundary instead of `chien-dich/loading.tsx`
 * so missing `/chien-dich/[slug]` and nested routes return true `HTTP 404`
 * without flushing a parent `HTTP 200` shell (DOS/Give#1547).
 */
export default function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <>
      <Suspense fallback={<CampaignsDiscoveryLoading />}>
        <CampaignsContent searchParams={searchParams} />
      </Suspense>
      <div className="container-page pt-4 pb-16 lg:pb-24 print:hidden">
        <Link
          href="/huong-dan/ung-ho-an-toan"
          data-guide-deep-link="ung-ho-an-toan"
          className="inline-flex min-h-11 items-center text-sm link print:hidden"
        >
          Xem hướng dẫn ủng hộ an toàn &amp; tra cứu biên nhận →
        </Link>
      </div>
    </>
  )
}
