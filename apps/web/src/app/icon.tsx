import { ImageResponse } from "next/og"

import {
  APP_ICON_CONTENT_TYPE,
  APP_ICON_SIZE,
  appIconHeaders,
  WEB_MANIFEST_BACKGROUND_COLOR,
  WEB_MANIFEST_THEME_COLOR,
} from "@/lib/web-manifest"

export const size = APP_ICON_SIZE
export const contentType = APP_ICON_CONTENT_TYPE

/**
 * Branded Give favicon & app icon served at `/icon` (192×192 PNG, DOS/Give#1525).
 *
 * Matches the Give header wordmark (`Logo.tsx` / `DESIGN.md` section 7): an
 * emerald trust square (`#047857`) with a crisp white checkmark (`#FFFFFF`)
 * rendered strictly with pure inline JSX + SVG (zero font downloads, zero
 * external network calls, zero database access).
 */
export default function Icon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: WEB_MANIFEST_THEME_COLOR,
        borderRadius: "28px",
      }}
    >
      <svg width="112" height="112" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M20 6 9 17l-5-5"
          stroke={WEB_MANIFEST_BACKGROUND_COLOR}
          strokeWidth="2.8"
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
