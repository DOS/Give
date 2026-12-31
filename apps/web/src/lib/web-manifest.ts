import type { MetadataRoute } from "next"

/**
 * Branded Web App Manifest & app icon constants for Give.vn (DOS/Give#1525).
 *
 * Pure module with zero database, session, or network dependencies:
 * - Colors strictly match Give's semantic design tokens (`DESIGN.md` section 4).
 * - Shortcuts target canonical public Vietnamese routes only (zero PII, zero
 *   authenticated/mutating endpoints, plain Vietnamese copy).
 */

export const WEB_MANIFEST_NAME = "Give – Gây quỹ minh bạch" as const
export const WEB_MANIFEST_SHORT_NAME = "Give.vn" as const
export const WEB_MANIFEST_DESCRIPTION = "Gây quỹ từ thiện và dự án sáng tạo, minh bạch từng đồng." as const
export const WEB_MANIFEST_THEME_COLOR = "#047857" as const
export const WEB_MANIFEST_BACKGROUND_COLOR = "#FFFFFF" as const

export const APP_ICON_CONTENT_TYPE = "image/png" as const

/**
 * 192×192 PNG satisfies Google Search SERP favicon guidelines (multiple of
 * 48px) and standard mobile shortcut/manifest icon sizing while staying crisp
 * on HiDPI browser tabs.
 */
export const APP_ICON_SIZE = { width: 192, height: 192 } as const

/** Standard Apple touch icon dimensions (180×180 opaque full-bleed PNG). */
export const APPLE_ICON_SIZE = { width: 180, height: 180 } as const

/**
 * 512×512 PNG satisfies Chrome/Lighthouse PWA installability criteria (192px +
 * 512px icons), Android splash screens, and high-resolution launcher icons
 * (DOS/Give#1563).
 */
export const APP_ICON_512_SIZE = { width: 512, height: 512 } as const

export const APP_ICON_CACHE_CONTROL = "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800" as const

export interface WebManifestIconSpec {
  readonly src: string
  readonly sizes: string
  readonly type: typeof APP_ICON_CONTENT_TYPE
  readonly purpose: "any" | "maskable"
}

export interface WebManifestShortcutSpec {
  readonly name: string
  readonly short_name: string
  readonly description: string
  readonly url: string
  readonly icons: readonly Pick<WebManifestIconSpec, "src" | "sizes" | "type">[]
}

const SHORTCUT_ICON: Pick<WebManifestIconSpec, "src" | "sizes" | "type"> = {
  src: "/icon",
  sizes: `${APP_ICON_SIZE.width}x${APP_ICON_SIZE.height}`,
  type: APP_ICON_CONTENT_TYPE,
}

export const WEB_MANIFEST_ICONS: readonly WebManifestIconSpec[] = [
  {
    src: "/icon",
    sizes: `${APP_ICON_SIZE.width}x${APP_ICON_SIZE.height}`,
    type: APP_ICON_CONTENT_TYPE,
    purpose: "any",
  },
  {
    src: "/apple-icon",
    sizes: `${APPLE_ICON_SIZE.width}x${APPLE_ICON_SIZE.height}`,
    type: APP_ICON_CONTENT_TYPE,
    purpose: "maskable",
  },
  {
    src: "/icon-512",
    sizes: `${APP_ICON_512_SIZE.width}x${APP_ICON_512_SIZE.height}`,
    type: APP_ICON_CONTENT_TYPE,
    purpose: "any",
  },
  {
    src: "/icon-512-maskable",
    sizes: `${APP_ICON_512_SIZE.width}x${APP_ICON_512_SIZE.height}`,
    type: APP_ICON_CONTENT_TYPE,
    purpose: "maskable",
  },
] as const

export const WEB_MANIFEST_SHORTCUTS: readonly WebManifestShortcutSpec[] = [
  {
    name: "Khám phá chiến dịch",
    short_name: "Chiến dịch",
    description: "Xem các chiến dịch gây quỹ từ thiện và dự án sáng tạo đang mở",
    url: "/chien-dich",
    icons: [SHORTCUT_ICON],
  },
  {
    name: "Kiểm tra tin cậy",
    short_name: "Kiểm tra",
    description: "Rà soát dấu hiệu rủi ro của bài kêu gọi từ thiện trước khi chuyển khoản",
    url: "/kiem-tra",
    icons: [SHORTCUT_ICON],
  },
  {
    name: "Kiểm tra sao kê",
    short_name: "Sao kê",
    description: "Tự đối chiếu sao kê ngân hàng và kiểm tra minh bạch thu chi",
    url: "/kiem-tra-sao-ke",
    icons: [SHORTCUT_ICON],
  },
  {
    name: "Sổ cái minh bạch",
    short_name: "Minh bạch",
    description: "Theo dõi tổng thu chi và số liệu công khai trên toàn nền tảng Give",
    url: "/minh-bach",
    icons: [SHORTCUT_ICON],
  },
] as const

/** Headers applied to generated app icon PNG responses (`/icon`, `/apple-icon`, `/icon-512`, `/icon-512-maskable`). */
export function appIconHeaders(): Record<string, string> {
  return {
    "Cache-Control": APP_ICON_CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
  }
}

/** Builds a fresh Web App Manifest payload for `/manifest.webmanifest`. */
export function buildWebManifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: WEB_MANIFEST_NAME,
    short_name: WEB_MANIFEST_SHORT_NAME,
    description: WEB_MANIFEST_DESCRIPTION,
    lang: "vi",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: WEB_MANIFEST_THEME_COLOR,
    background_color: WEB_MANIFEST_BACKGROUND_COLOR,
    categories: ["social", "finance", "utilities"],
    icons: WEB_MANIFEST_ICONS.map((icon) => ({ ...icon })),
    shortcuts: WEB_MANIFEST_SHORTCUTS.map((shortcut) => ({
      ...shortcut,
      icons: shortcut.icons.map((icon) => ({ ...icon })),
    })),
  }
}
