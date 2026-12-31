import type { Metadata } from "next"
import { Suspense } from "react"

import { HomeContent } from "./HomeContent"
import HomeLoading from "./HomeLoading"

export function generateMetadata(): Metadata {
  const title = "Give – Gây quỹ minh bạch"
  const description =
    "Gây quỹ từ thiện và dự án sáng tạo 0% phí nền tảng. Tiền đi thẳng vào tài khoản chiến dịch, ai cũng xem được từng đồng sao kê. Một sản phẩm của DOS."

  return {
    description,
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title,
      description,
      url: "/",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Give – Gây quỹ minh bạch, từng đồng đều có sao kê",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  }
}

/**
 * Home route entry (`/`): keeps `HomeLoading` inside a route-local `<Suspense>`
 * boundary instead of root `app/loading.tsx` so missing dynamic public routes
 * can return true `HTTP 404` without flushing an enclosing root `HTTP 200`
 * shell (DOS/Give#1547).
 */
export default function HomePage({ searchParams }: { searchParams: Promise<{ login_error?: string }> }) {
  return (
    <Suspense fallback={<HomeLoading />}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  )
}
