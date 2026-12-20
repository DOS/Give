import type { MetadataRoute } from "next"

import { siteOrigin } from "@/lib/auth/origin"

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin()
  return {
    rules: {
      userAgent: "*",
      // Allow /media/public/ explicitly (len 14 > /me len 3) so RFC 9309 prefix
      // matching allows public covers/evidence while /me, /media/private/, and /media/evidence/ stay disallowed.
      // Leave /embed crawlable so search engines can read its noindex metadata instead of indexing linked URLs blindly.
      allow: ["/", "/media/public/"],
      disallow: [
        "/admin",
        "/quan-ly",
        "/me",
        "/api",
        "/auth",
        "/donations",
        "/plans",
        "/email",
        "/invites",
        "/tao-chien-dich",
        "/start",
      ],
    },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  }
}
