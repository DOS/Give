import { ImageResponse } from "next/og"

import {
  APP_ICON_CONTENT_TYPE,
  APPLE_ICON_SIZE,
  appIconHeaders,
  WEB_MANIFEST_BACKGROUND_COLOR,
  WEB_MANIFEST_THEME_COLOR,
} from "@/lib/web-manifest"

export const size = APPLE_ICON_SIZE
export const contentType = APP_ICON_CONTENT_TYPE

/**
 * Branded Apple touch & maskable Home Screen icon served at `/apple-icon`
 * (180×180 PNG, DOS/Give#1525).
 *
 * Uses a full-bleed opaque emerald background (`#047857`) with the white
 * checkmark comfortably inside the 80% safe zone so iOS squircle clipping and
 * Android adaptive masks never show black corners or clip the mark.
 */
export default function AppleIcon() {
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
      <svg width="96" height="96" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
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
      ...size,
      headers: appIconHeaders(),
    }
  )
}
