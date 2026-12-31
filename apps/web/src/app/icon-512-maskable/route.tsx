import { ImageResponse } from "next/og"

import {
  APP_ICON_512_SIZE,
  appIconHeaders,
  WEB_MANIFEST_BACKGROUND_COLOR,
  WEB_MANIFEST_THEME_COLOR,
} from "@/lib/web-manifest"

export const dynamic = "force-static"

/**
 * Branded high-resolution maskable Give app icon served at `/icon-512-maskable`
 * (512×512 PNG, `purpose: "maskable"`, DOS/Give#1563).
 *
 * Uses a full-bleed opaque emerald background (`#047857`) with the white
 * checkmark comfortably inside the 80% safe zone (scaled proportionally from
 * `/apple-icon` `180×180`, `96/180 ≈ 53%`) so Android adaptive masks and splash
 * screens never clip the mark or reveal black/transparent corners.
 */
export function GET() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: WEB_MANIFEST_THEME_COLOR,
      }}
    >
      <svg width="272" height="272" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M20 6 9 17l-5-5"
          stroke={WEB_MANIFEST_BACKGROUND_COLOR}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>,
    {
      ...APP_ICON_512_SIZE,
      headers: appIconHeaders(),
    }
  )
}
