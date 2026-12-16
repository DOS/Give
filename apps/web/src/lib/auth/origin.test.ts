import { afterEach, describe, expect, it, vi } from "vitest"

import { appOrigin, resolveDisplayOrigin, siteOrigin } from "./origin"

describe("appOrigin", () => {
  it("prefers the configured site URL over the request host", () => {
    expect(appOrigin("https://evil.example", "https://give.dos.me/")).toBe("https://give.dos.me")
    expect(appOrigin("http://127.0.0.1:3000", "http://localhost:3000")).toBe("http://localhost:3000")
  })

  it("falls back to the request origin when unset or unusable", () => {
    expect(appOrigin("https://preview.vercel.app", "")).toBe("https://preview.vercel.app")
    expect(appOrigin("https://preview.vercel.app", "not a url")).toBe("https://preview.vercel.app")
    expect(appOrigin("https://preview.vercel.app", "javascript:alert(1)")).toBe("https://preview.vercel.app")
  })
})

describe("siteOrigin", () => {
  it("returns the configured origin or nothing", () => {
    expect(siteOrigin("https://give.dos.me/path")).toBe("https://give.dos.me")
    expect(siteOrigin("")).toBeUndefined()
    expect(siteOrigin("give.dos.me")).toBeUndefined()
    expect(siteOrigin("javascript:alert(1)")).toBeUndefined()
  })
})

describe("appOrigin with the environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("reads NEXT_PUBLIC_SITE_URL by default", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.dos.me")
    expect(appOrigin("https://evil.example")).toBe("https://give.dos.me")
  })

  it("uses the request origin when the variable is empty", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(appOrigin("https://preview.vercel.app")).toBe("https://preview.vercel.app")
  })
})

describe("resolveDisplayOrigin (DOS/Give#785)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("keeps a canonical non-vercel.app server origin deterministic across SSR and hydration", () => {
    expect(resolveDisplayOrigin("https://give.vn", "")).toBe("https://give.vn")
    expect(resolveDisplayOrigin("https://give.vn", "https://give.vn")).toBe("https://give.vn")
    expect(resolveDisplayOrigin("https://give.vn/", "https://beta.give.vn")).toBe("https://give.vn")
    expect(resolveDisplayOrigin("https://myvercel.app", "https://beta.give.vn")).toBe("https://myvercel.app")
  })

  it("prefers an active custom browser origin when serverOrigin uses a vercel.app preview alias", () => {
    expect(resolveDisplayOrigin("https://give-git-dev-metados.vercel.app", "https://beta.give.vn")).toBe(
      "https://beta.give.vn"
    )
    expect(resolveDisplayOrigin("https://GIVE-GIT-DEV-METADOS.VERCEL.APP", "https://beta.give.vn/path")).toBe(
      "https://beta.give.vn"
    )
    expect(resolveDisplayOrigin("https://vercel.app", "https://give.vn")).toBe("https://give.vn")
  })

  it("falls back cleanly during SSR, on vercel.app preview tabs, or when serverOrigin is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    expect(resolveDisplayOrigin(undefined, "")).toBeUndefined()
    expect(resolveDisplayOrigin(undefined, "https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(resolveDisplayOrigin(undefined, "https://give-git-fix-785-metados.vercel.app")).toBe(
      "https://give-git-fix-785-metados.vercel.app"
    )
    expect(resolveDisplayOrigin("https://give-git-dev-metados.vercel.app", "")).toBe(
      "https://give-git-dev-metados.vercel.app"
    )
    expect(
      resolveDisplayOrigin("https://give-git-dev-metados.vercel.app", "https://give-abc123-metados.vercel.app")
    ).toBe("https://give-git-dev-metados.vercel.app")
  })

  it("rejects non-http(s), malformed, or opaque origins fail-closed", () => {
    expect(resolveDisplayOrigin("javascript:alert(1)", "data:text/html,hi")).toBeUndefined()
    expect(resolveDisplayOrigin("ftp://files.give.vn", "null")).toBeUndefined()
    expect(resolveDisplayOrigin("//evil.example", "blob:https://give.vn/123")).toBeUndefined()
    expect(resolveDisplayOrigin("https://give-git-dev-metados.vercel.app", "javascript:alert(1)")).toBe(
      "https://give-git-dev-metados.vercel.app"
    )
    expect(resolveDisplayOrigin("not-a-url", "https://beta.give.vn")).toBe("https://beta.give.vn")
  })
})
