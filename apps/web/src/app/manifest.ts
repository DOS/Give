import type { MetadataRoute } from "next"

import { buildWebManifest } from "@/lib/web-manifest"

/**
 * Web App Manifest served at `/manifest.webmanifest` (DOS/Give#1525).
 *
 * Next.js App Router automatically injects `<link rel="manifest" href="/manifest.webmanifest">`
 * into the document head without modifying `layout.tsx`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return buildWebManifest()
}
