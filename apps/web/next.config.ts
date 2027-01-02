import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  ...(process.env.NEXT_DEPLOYMENT_ID ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID } : {}),
  experimental: {
    // React 19.3 `<ViewTransition>` runs natively in Next.js 16.3+ App Router
    // without configuration (`experimental.viewTransition` was removed in 16.3.0
    // and is rejected by Next 16.5's strict config schema, DOS/Give#759).
    // Cover uploads go through a server action: 4 MB image (lib/media.ts)
    // plus multipart overhead, under Vercel's 4.5 MB request limit.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  images: {
    // Covers come from the app's own /media routes (give-media is a private
    // bucket). Only public covers may be optimized and cached; private ones
    // (src/lib/cover-urls.ts) are rendered unoptimized. Public evidence
    // (/media/public/evidence/) is never optimized: the optimizer's cache
    // would keep serving an image after staff hide it (DOS/Give#58).
    localPatterns: [
      { pathname: "/media/public/campaigns/**", search: "" },
      { pathname: "/images/demo/**", search: "" },
    ],
    // Match the route's own cache time, so a cover stops being served soon
    // after its campaign is suspended or cancelled.
    minimumCacheTTL: 300,
    remotePatterns: [{ protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" }],
  },
  async redirects() {
    return [
      // Legacy English public routes → canonical Vietnamese ASCII slugs (DOS/Give#537).
      // Ordered from most specific to broadest so nested sub-routes never get shadowed.
      {
        source: "/campaigns/:slug/statement/export",
        destination: "/chien-dich/:slug/sao-ke/export",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/statement",
        destination: "/chien-dich/:slug/sao-ke",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/report",
        destination: "/chien-dich/:slug/bao-cao",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/updates",
        destination: "/chien-dich/:slug/cap-nhat",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/poster",
        destination: "/chien-dich/:slug/ap-phich",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/pledge",
        destination: "/chien-dich/:slug/dong-hanh",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug/opengraph-image",
        destination: "/chien-dich/:slug/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/campaigns/:slug",
        destination: "/chien-dich/:slug",
        statusCode: 301,
      },
      {
        source: "/campaigns",
        destination: "/chien-dich",
        statusCode: 301,
      },
      {
        source: "/kham-pha",
        destination: "/chien-dich",
        statusCode: 301,
      },
      {
        source: "/explore",
        destination: "/chien-dich",
        statusCode: 301,
      },
      {
        source: "/categories/:slug",
        destination: "/danh-muc/:slug",
        statusCode: 301,
      },
      {
        source: "/categories",
        destination: "/danh-muc",
        statusCode: 301,
      },
      {
        source: "/organizers",
        destination: "/to-chuc",
        statusCode: 301,
      },
      {
        source: "/transparency/export",
        destination: "/minh-bach/export",
        statusCode: 301,
      },
      {
        source: "/transparency/ledger.json",
        destination: "/minh-bach/ledger.json",
        statusCode: 301,
      },
      {
        source: "/transparency/opengraph-image",
        destination: "/minh-bach/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/transparency",
        destination: "/minh-bach",
        statusCode: 301,
      },
      {
        source: "/start",
        destination: "/tao-chien-dich",
        statusCode: 301,
      },
      {
        source: "/for-sponsors/opengraph-image",
        destination: "/doanh-nghiep/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/for-sponsors",
        destination: "/doanh-nghiep",
        statusCode: 301,
      },
      {
        source: "/for-organizers/opengraph-image",
        destination: "/don-vi-to-chuc/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/for-organizers",
        destination: "/don-vi-to-chuc",
        statusCode: 301,
      },
      {
        source: "/demo/statement-checker/opengraph-image",
        destination: "/kiem-tra-sao-ke/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/demo/statement-checker",
        destination: "/kiem-tra-sao-ke",
        statusCode: 301,
      },
      {
        source: "/demo/opengraph-image",
        destination: "/trai-nghiem/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/demo",
        destination: "/trai-nghiem",
        statusCode: 301,
      },
      // Legacy English Trust, Legal & Decree 93 slugs → canonical Vietnamese slugs (DOS/Give#545).
      {
        source: "/about",
        destination: "/gioi-thieu",
        statusCode: 301,
      },
      {
        source: "/terms",
        destination: "/dieu-khoan",
        statusCode: 301,
      },
      {
        source: "/privacy",
        destination: "/bao-mat",
        statusCode: 301,
      },
      {
        source: "/contact",
        destination: "/lien-he",
        statusCode: 301,
      },
      {
        source: "/decree-93",
        destination: "/nghi-dinh-93",
        statusCode: 301,
      },
      {
        source: "/nd-93",
        destination: "/nghi-dinh-93",
        statusCode: 301,
      },
      // Legacy AI & scam checker aliases → canonical Vietnamese slug `/kiem-tra` (DOS/Give#558, DOS/Give#1394).
      {
        source: "/kiem-tra-ai/opengraph-image",
        destination: "/kiem-tra/opengraph-image",
        statusCode: 301,
      },
      {
        source: "/ai-check",
        destination: "/kiem-tra",
        statusCode: 301,
      },
      {
        source: "/scam-check",
        destination: "/kiem-tra",
        statusCode: 301,
      },
      {
        source: "/check",
        destination: "/kiem-tra",
        statusCode: 301,
      },
      // Legacy English budget planner & CSR proposal aliases → canonical Vietnamese slugs (DOS/Give#553).
      {
        source: "/budget-planner",
        destination: "/du-toan",
        statusCode: 301,
      },
      {
        source: "/budget",
        destination: "/du-toan",
        statusCode: 301,
      },
      {
        source: "/csr-proposal",
        destination: "/de-xuat-csr",
        statusCode: 301,
      },
      {
        source: "/sponsor-proposal",
        destination: "/de-xuat-csr",
        statusCode: 301,
      },
      // Legacy English AI assistant aliases → canonical Vietnamese slug (DOS/Give#577).
      {
        source: "/assistant",
        destination: "/tro-ly",
        statusCode: 301,
      },
      {
        source: "/ai-assistant",
        destination: "/tro-ly",
        statusCode: 301,
      },
      {
        source: "/chat",
        destination: "/tro-ly",
        statusCode: 301,
      },
      // Legacy English VietQR poster studio aliases → canonical Vietnamese slug (DOS/Give#587).
      {
        source: "/qr-poster",
        destination: "/tao-poster-qr",
        statusCode: 301,
      },
      {
        source: "/poster-qr",
        destination: "/tao-poster-qr",
        statusCode: 301,
      },
      {
        source: "/vietqr-poster",
        destination: "/tao-poster-qr",
        statusCode: 301,
      },
      // Intuitive Vietnamese top-level shortcut aliases → canonical Vietnamese slugs (DOS/Give#821).
      {
        source: "/ve-give",
        destination: "/gioi-thieu",
        statusCode: 301,
      },
      {
        source: "/sao-ke",
        destination: "/minh-bach",
        statusCode: 301,
      },
      {
        source: "/dong-hanh",
        destination: "/doanh-nghiep",
        statusCode: 301,
      },
      // Intuitive Vietnamese legal shortcut aliases → canonical legal slugs (DOS/Give#838).
      {
        source: "/quyen-rieng-tu",
        destination: "/bao-mat",
        statusCode: 301,
      },
      {
        source: "/chinh-sach-bao-mat",
        destination: "/bao-mat",
        statusCode: 301,
      },
      {
        source: "/dieu-khoan-su-dung",
        destination: "/dieu-khoan",
        statusCode: 301,
      },
    ]
  },
  async headers() {
    return [
      {
        // Global Permissions-Policy disabling unused hardware & payment APIs
        // across every route including /embed/* (DOS/Give#1163).
        source: "/:path*",
        headers: [
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // Global defaults with clickjacking defense (X-Frame-Options: DENY +
        // CSP frame-ancestors 'none', DOS/Give#1163), excluding /embed and
        // /embed/* which are intentionally frameable read-only widgets (DOS/Give#335).
        source: "/((?!embed(?:/|$)).*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // Serve Speculation Rules out-of-band via the RFC 8941 Structured Field
        // HTTP header on public HTML routes only (DOS/Give#1045). Excludes API,
        // embed, authenticated/private/mutating routes, Next.js internals, static
        // assets, crawler/OG metadata endpoints, and raw CSV/JSON exports.
        source:
          "/((?!(?:api|embed|admin|quan-ly|me|auth|donations|invites|plans|email|media|images|tao-chien-dich|start|_next)(?:/|$)|(?:favicon\\.ico|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|icon(?:-512(?:-maskable)?)?|apple-icon|llms\\.txt|llms-full\\.txt|opensearch\\.xml|\\.well-known/security\\.txt)(?:/|$)|(?:chien-dich|huong-dan|danh-muc/[^/]+|chien-dich/[^/]+/cap-nhat)/feed\\.(?:xml|json)(?:/|$)|(?:[^/]+/)*opengraph-image(?:/|$)|minh-bach/(?:export|ledger\\.json)(?:/|$)|to-chuc/(?:export|organizers\\.json)(?:/|$)|chien-dich/[^/]+/(?:sao-ke|bao-cao)/export(?:/|$)|u/[^/]+/ledger\\.csv(?:/|$)).*)",
        headers: [{ key: "Speculation-Rules", value: '"/api/speculation-rules"' }],
      },
      {
        // Embeddable campaign widget (DOS/Give#335): allows third-party framing
        // via CSP frame-ancestors * and omits X-Frame-Options.
        source: "/embed/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Content-Security-Policy", value: "frame-ancestors *" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // Scope noindex, nofollow strictly to /embed/:slug/live so sibling embeds
        // like /embed/doi-ung/[slug] keep their deliberate `follow: true` (DOS/Give#1777).
        source: "/embed/:slug/live",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        // Dynamic SVG transparency badge (DOS/Give#1807): override /embed/:path*
        // CSP so Next.js config headers never shadow the route handler's strict
        // SVG sandbox CSP.
        source: "/embed/:slug/badge.svg",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; style-src 'unsafe-inline'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        // Media routes (/media/public/*, /media/private/*, /media/evidence/*)
        // serve uploaded images under a strict sandbox CSP; declare it here
        // after the global rule so Next.js config headers never shadow the
        // route handler's default-src 'none' header (DOS/Give#1163).
        source: "/media/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }],
      },
      {
        // Guest donation and tracking URLs carry reference codes or status
        // tokens: never send a Referer from them and never store them in
        // shared or browser caches (DOS/Give#50).
        source: "/donations/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        // Co-organizer invite URLs carry single-use secret tokens: never send a
        // Referer from them, never cache them, and keep crawlers out (DOS/Give#253).
        source: "/invites/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // Email confirmation & unsubscribe URLs carry secret tokens: never send
        // a Referer, never store in caches, and keep crawlers out (DOS/Give#1178).
        source: "/email/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ]
  },
}

export default nextConfig
