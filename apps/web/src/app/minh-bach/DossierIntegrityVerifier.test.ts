// @vitest-environment happy-dom
import { webcrypto } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDossierManifest, DOSSIER_MANIFEST_FILENAME } from "@/lib/dossier-manifest"
import {
  buildZipStore,
  ZIP_MAX_ARCHIVE_BYTES,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES,
} from "@/lib/zip-store"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  DossierIntegrityVerifier,
  formatDossierBytesVi,
  formatManifestTimestampVi,
  resolveFileEntryPath,
  validateBrowserFilesBeforeRead,
} from "./DossierIntegrityVerifier"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const VERIFIER_SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "DossierIntegrityVerifier.tsx"),
  "utf8"
)

const RAW_TAILWIND_PALETTE_RE =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|red|orange|amber|yellow|lime)-/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let originalClipboardDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  if (!globalThis.crypto?.subtle) {
    vi.stubGlobal("crypto", webcrypto)
  }
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "clipboard")
  }
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  restorePolyfills()
})

function renderVerifier() {
  act(() => {
    root.render(createElement(DossierIntegrityVerifier))
  })
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for condition after ${timeoutMs}ms`)
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
    })
  }
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function makeFakeSizedFile(name: string, size: number, type = "application/octet-stream"): File {
  const file = new File(["x"], name, { type })
  Object.defineProperty(file, "size", { value: size, configurable: true })
  return file
}

describe("DossierIntegrityVerifier static invariants (DOS/Give#709)", () => {
  it("stays browser-local with zero <details>, zero network/storage/server code, and semantic tokens only", () => {
    expect(VERIFIER_SOURCE.trimStart().startsWith('"use client"')).toBe(true)
    expect(VERIFIER_SOURCE).not.toMatch(/<details\b/i)
    expect(VERIFIER_SOURCE).not.toMatch(/\bfetch\s*\(/)
    expect(VERIFIER_SOURCE).not.toContain("XMLHttpRequest")
    expect(VERIFIER_SOURCE).not.toContain("localStorage")
    expect(VERIFIER_SOURCE).not.toContain("sessionStorage")
    expect(VERIFIER_SOURCE).not.toContain("@/server/")
    expect(VERIFIER_SOURCE).not.toContain("@/lib/supabase")
    expect(VERIFIER_SOURCE).not.toContain("node:")
    expect(VERIFIER_SOURCE).not.toContain("rounded-full")
    expect(VERIFIER_SOURCE).not.toMatch(RAW_TAILWIND_PALETTE_RE)
    expect(VERIFIER_SOURCE).toContain("@/components/ui/InfoTip")
    expect(VERIFIER_SOURCE).toContain("@/components/ui/Table")
    expect(VERIFIER_SOURCE).toContain("<InfoTip")
    expect(VERIFIER_SOURCE).toContain("<Table")
  })
})

describe("DossierIntegrityVerifier pure helpers", () => {
  it("formats byte lengths and timestamps safely in Vietnamese", () => {
    expect(formatDossierBytesVi(null)).toBe("—")
    expect(formatDossierBytesVi(-1)).toBe("—")
    expect(formatDossierBytesVi(0)).toBe("0 B")
    expect(formatDossierBytesVi(512)).toBe("512 B")
    expect(formatDossierBytesVi(1536)).toBe("1,5 KB")
    expect(formatDossierBytesVi(2.5 * 1024 * 1024)).toBe("2,50 MB")

    expect(formatManifestTimestampVi(null)).toBe("—")
    expect(formatManifestTimestampVi("   ")).toBe("—")
    expect(formatManifestTimestampVi("2026-12-14T08:00:00.000Z")).toContain("2026")
    expect(formatManifestTimestampVi("not-an-iso-date")).toBe("not-an-iso-date")
  })

  it("resolves webkitRelativePath when available and falls back to file.name", () => {
    const plain = new File(["ok"], "MANIFEST.txt", { type: "text/plain" })
    expect(resolveFileEntryPath(plain)).toBe("MANIFEST.txt")

    const nested = new File(["ok"], "MANIFEST.txt", { type: "text/plain" })
    Object.defineProperty(nested, "webkitRelativePath", {
      value: "ho-so-nd93/MANIFEST.txt",
      configurable: true,
    })
    expect(resolveFileEntryPath(nested)).toBe("ho-so-nd93/MANIFEST.txt")
  })

  it("enforces archive and loose-file size/count guards before reading into RAM", () => {
    expect(validateBrowserFilesBeforeRead([]).ok).toBe(false)

    const emptyZip = makeFakeSizedFile("ho-so.zip", 0, "application/zip")
    const emptyZipRes = validateBrowserFilesBeforeRead([emptyZip])
    expect(emptyZipRes.ok).toBe(false)

    const hugeZip = makeFakeSizedFile("ho-so.zip", ZIP_MAX_ARCHIVE_BYTES + 1, "application/zip")
    const hugeZipRes = validateBrowserFilesBeforeRead([hugeZip])
    expect(hugeZipRes.ok).toBe(false)

    const validZip = makeFakeSizedFile("ho-so.zip", 1024, "application/zip")
    expect(validateBrowserFilesBeforeRead([validZip])).toEqual({
      ok: true,
      mode: "zip",
      sourceLabel: "ho-so.zip",
    })

    const tooManyFiles = Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, idx) =>
      makeFakeSizedFile(`file-${idx}.txt`, 10)
    )
    expect(validateBrowserFilesBeforeRead(tooManyFiles).ok).toBe(false)

    const oversizedEntry = makeFakeSizedFile("big.csv", ZIP_MAX_ENTRY_BYTES + 1)
    expect(validateBrowserFilesBeforeRead([oversizedEntry]).ok).toBe(false)

    const oversizedTotal = [
      makeFakeSizedFile("a.csv", Math.floor(ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES / 3) + 1024),
      makeFakeSizedFile("b.csv", Math.floor(ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES / 3) + 1024),
      makeFakeSizedFile("c.csv", Math.floor(ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES / 3) + 1024),
    ]
    expect(validateBrowserFilesBeforeRead(oversizedTotal).ok).toBe(false)
  })
})

describe("DossierIntegrityVerifier interactive flows (DOS/Give#709)", () => {
  it("renders accessible dropzone, 1-click demo buttons, InfoTips, and zero <details>", () => {
    renderVerifier()

    const dropzone = container.querySelector<HTMLDivElement>("[data-dossier-dropzone]")!
    expect(dropzone).not.toBeNull()
    expect(dropzone.className).not.toContain("focus-within:outline-")
    expect(container.querySelector('[data-dossier-live][aria-live="polite"]')).not.toBeNull()

    const fileInput = container.querySelector<HTMLInputElement>("[data-dossier-input]")!
    expect(fileInput).not.toBeNull()
    expect(fileInput.multiple).toBe(true)
    expect(fileInput.accept).toBe(".zip,.txt,.csv,.json,.md")

    const pickBtn = container.querySelector<HTMLButtonElement>("[data-dossier-pick]")!
    const validDemoBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="valid"]')!
    const tamperedDemoBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="tampered"]')!
    expect(pickBtn.className).toContain("min-h-11")
    expect(normalizeText(pickBtn.textContent)).toBe("Chọn tệp .zip hoặc các tệp hồ sơ")
    expect(validDemoBtn.className).toContain("min-h-11")
    expect(tamperedDemoBtn.className).toContain("min-h-11")
    expect(normalizeText(validDemoBtn.textContent)).toBe("Thử hồ sơ mẫu hợp lệ")
    expect(normalizeText(tamperedDemoBtn.textContent)).toBe("Thử hồ sơ bị sửa 1 ký tự")

    // Strictly 1 primary button, zero nested cards, zero <details>, descriptive InfoTips
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.querySelectorAll("details")).toHaveLength(0)

    const tipTriggers = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))
    expect(tipTriggers.length).toBeGreaterThanOrEqual(2)
    for (const trigger of tipTriggers) {
      const label = trigger.getAttribute("aria-label") ?? ""
      expect(label.length).toBeGreaterThan(10)
    }

    const initialCopy = normalizeText(
      [
        container.textContent ?? "",
        ...Array.from(container.querySelectorAll("[aria-label]")).map((el) => el.getAttribute("aria-label") ?? ""),
      ].join(" ")
    )
    expect(initialCopy).toContain("100% cục bộ trên trình duyệt")
    expect(initialCopy).toContain("hoàn toàn không chứa dữ liệu cá nhân")
    expect(initialCopy).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )
  })

  it("verifies valid & tampered sample demos with zero fetch, copies manifest hash, and resets", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    renderVerifier()

    // 1. Run valid 1-click sample demo
    const validBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="valid"]')!
    act(() => {
      validBtn.click()
    })

    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="valid"]') !== null
    )

    const validCallout = container.querySelector<HTMLDivElement>("[data-dossier-result]")!
    expect(normalizeText(validCallout.textContent)).toContain("Hồ sơ nguyên vẹn")
    // Valid HTML5 DOM nesting (no <div> inside <p>), sole polite announcer, no same-tint Badge inside Callout
    expect(container.querySelector("p div")).toBeNull()
    expect(validCallout.getAttribute("role")).toBeNull()
    expect(validCallout.getAttribute("aria-live")).toBeNull()
    expect(container.querySelector('[data-dossier-result] [data-slot="badge"]')).toBeNull()
    expect(normalizeText(container.querySelector("[data-dossier-live]")?.textContent)).toContain("Hồ sơ nguyên vẹn")
    expect(normalizeText(container.querySelector("[data-dossier-summary]")?.textContent)).toContain("3/3 tệp hợp lệ")
    expect(normalizeText(container.querySelector("[data-dossier-campaign-slug]")?.textContent)).toBe(
      "mau-xay-truong-ban-may"
    )

    // Safe internal cross-check links rendered
    const reportLink = container.querySelector<HTMLAnchorElement>("[data-crosscheck-report]")
    const statementLink = container.querySelector<HTMLAnchorElement>("[data-crosscheck-statement]")
    expect(reportLink?.getAttribute("href")).toBe("/chien-dich/mau-xay-truong-ban-may/bao-cao")
    expect(statementLink?.getAttribute("href")).toBe("/chien-dich/mau-xay-truong-ban-may/sao-ke")
    expect(reportLink?.className).toContain("min-h-11")
    expect(statementLink?.className).toContain("min-h-11")

    // Accessible Table renders all 3 valid rows
    const tableRegion = container.querySelector('[data-dossier-files-table] [data-slot="table-container"]')
    expect(tableRegion?.getAttribute("role")).toBe("region")
    expect(tableRegion?.getAttribute("aria-label")).toContain("SHA-256")
    const validRows = container.querySelectorAll('[data-dossier-file-row][data-file-status="valid"]')
    expect(validRows).toHaveLength(3)

    // Copy manifest hash works
    const manifestHash = normalizeText(container.querySelector("[data-dossier-manifest-hash]")?.textContent)
    expect(manifestHash).toMatch(/^[0-9a-f]{64}$/)
    const copyBtn = container.querySelector<HTMLButtonElement>("[data-dossier-copy-hash]")!
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(manifestHash)
    expect(normalizeText(copyBtn.textContent)).toContain("Đã sao chép mã băm")

    // 2. Run tampered 1-click sample demo (1 digit changed after MANIFEST.txt)
    const tamperedBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="tampered"]')!
    act(() => {
      tamperedBtn.click()
    })

    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="tampered"]') !== null
    )

    expect(normalizeText(container.querySelector("[data-dossier-result]")?.textContent)).toContain(
      "Phát hiện chỉnh sửa"
    )
    expect(container.querySelectorAll('[data-dossier-file-row][data-file-status="tampered"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-dossier-file-row][data-file-status="valid"]')).toHaveLength(2)
    const mismatchBox = container.querySelector("[data-hash-mismatch]")!
    expect(mismatchBox).not.toBeNull()
    expect(normalizeText(mismatchBox.textContent)).toContain("Kỳ vọng (MANIFEST.txt)")
    expect(normalizeText(mismatchBox.textContent)).toContain("Thực tế (tệp đã bị sửa)")

    // Zero <details>, zero nested cards, zero raw palette classes, zero network requests
    expect(container.querySelectorAll("details")).toHaveLength(0)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_RE)
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(fetchSpy).not.toHaveBeenCalled()

    // 3. Reset button clears results cleanly
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-dossier-reset]")!
    act(() => {
      resetBtn.click()
    })
    expect(container.querySelector("[data-dossier-result]")).toBeNull()
  })

  it("verifies an uploaded .zip and blocks unsafe manifest slugs from rendering cross-check links", async () => {
    const manifest = await buildDossierManifest([{ name: "README.txt", content: "Ho so thu nghiem\n" }], {
      campaignSlug: "https://evil.example/phish",
      generatedAtIso: "2026-12-14T08:00:00.000Z",
      origin: "https://evil.example",
    })
    const zipBytes = buildZipStore([
      { name: "README.txt", content: "Ho so thu nghiem\n" },
      { name: DOSSIER_MANIFEST_FILENAME, content: manifest.manifestText },
    ])
    const zipFile = new File([zipBytes], "phishing-slug-dossier.zip", { type: "application/zip" })

    renderVerifier()

    const fileInput = container.querySelector<HTMLInputElement>("[data-dossier-input]")!
    Object.defineProperty(fileInput, "files", { value: [zipFile], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })

    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="valid"]') !== null
    )

    // Files are intact, but unsafe slug produces ZERO clickable cross-check links
    expect(container.querySelector("[data-dossier-crosscheck]")).toBeNull()
    expect(container.querySelector('a[href*="evil.example"]')).toBeNull()
  })

  it("handles dropped loose files, missing/unexpected entries, malformed manifests, and empty zips", async () => {
    const manifest = await buildDossierManifest(
      [
        { name: "a.txt", content: "alpha\n" },
        { name: "b.txt", content: "beta\n" },
      ],
      {
        campaignSlug: "truong-ban-cao",
        generatedAtIso: "2026-12-14T09:30:00.000Z",
      }
    )

    const manifestFile = new File([manifest.manifestText], DOSSIER_MANIFEST_FILENAME, { type: "text/plain" })
    const fileA = new File(["alpha\n"], "a.txt", { type: "text/plain" })
    const extraFile = new File(["extra\n"], "extra.txt", { type: "text/plain" })
    for (const [f, rel] of [
      [manifestFile, "truong-ban-cao/MANIFEST.txt"],
      [fileA, "truong-ban-cao/a.txt"],
      [extraFile, "truong-ban-cao/extra.txt"],
    ] as const) {
      Object.defineProperty(f, "webkitRelativePath", { value: rel, configurable: true })
    }

    renderVerifier()

    const dropzone = container.querySelector<HTMLDivElement>("[data-dossier-dropzone]")!
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true })
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files: [manifestFile, fileA, extraFile] },
      configurable: true,
    })
    act(() => {
      dropzone.dispatchEvent(dropEvent)
    })

    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="incomplete"]') !== null
    )

    expect(normalizeText(container.querySelector("[data-dossier-result]")?.textContent)).toContain("Hồ sơ chưa đầy đủ")
    expect(container.querySelector('[data-dossier-file-row="a.txt"][data-file-status="valid"]')).not.toBeNull()
    expect(container.querySelector('[data-dossier-file-row="b.txt"][data-file-status="missing"]')).not.toBeNull()
    expect(container.querySelector('[data-dossier-file-row="extra.txt"][data-file-status="unexpected"]')).not.toBeNull()
    expect(container.querySelector("[data-crosscheck-report]")?.getAttribute("href")).toBe(
      "/chien-dich/truong-ban-cao/bao-cao"
    )

    // Malformed MANIFEST.txt shows explicit malformed lines list
    const malformedManifest = new File(["bad-line-not-sha256  report.json\n"], DOSSIER_MANIFEST_FILENAME, {
      type: "text/plain",
    })
    const fileInput = container.querySelector<HTMLInputElement>("[data-dossier-input]")!
    Object.defineProperty(fileInput, "files", { value: [malformedManifest], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })

    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="invalid_manifest"]') !== null
    )
    expect(container.querySelector("[data-dossier-malformed-lines]")).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-dossier-malformed-lines]")?.textContent)).toContain("Dòng 1:")

    // Empty 0-byte .zip fails fast with accessible role="alert" error
    const emptyZip = new File([], "empty.zip", { type: "application/zip" })
    Object.defineProperty(fileInput, "files", { value: [emptyZip], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })

    await waitForCondition(() => container.querySelector('[data-dossier-error][role="alert"]') !== null)
    expect(normalizeText(container.querySelector("[data-dossier-error]")?.textContent)).toContain("0 byte")
    expect(normalizeText(container.querySelector("[data-dossier-live]")?.textContent)).toBe("")
  })

  it("announces clipboard failure fallback and handles arrayBuffer errors plus stale async cancellation", async () => {
    const writeTextReject = vi.fn<(text: string) => Promise<void>>(async () => {
      throw new Error("Permission denied")
    })
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextReject },
      configurable: true,
    })

    renderVerifier()

    // 1. Run valid sample demo, then trigger rejected clipboard write
    const validBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="valid"]')!
    act(() => {
      validBtn.click()
    })
    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="valid"]') !== null
    )

    const copyBtn = container.querySelector<HTMLButtonElement>("[data-dossier-copy-hash]")!
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextReject).toHaveBeenCalledTimes(1)
    expect(normalizeText(copyBtn.textContent)).toBe("Sao chép mã băm")
    expect(normalizeText(container.querySelector("[data-dossier-live]")?.textContent)).toContain("thủ công")

    // Missing clipboard API also announces a polite fallback
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true })
    await act(async () => {
      copyBtn.click()
    })
    expect(normalizeText(container.querySelector("[data-dossier-live]")?.textContent)).toContain("không hỗ trợ")

    // 2. Rejected file.arrayBuffer() shows role="alert" error cleanly with no duplicate live text
    const unreadableZip = new File(["placeholder"], "broken.zip", { type: "application/zip" })
    Object.defineProperty(unreadableZip, "arrayBuffer", {
      value: () => Promise.reject(new Error("Read failed")),
      configurable: true,
    })
    const fileInput = container.querySelector<HTMLInputElement>("[data-dossier-input]")!
    Object.defineProperty(fileInput, "files", { value: [unreadableZip], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await waitForCondition(() => container.querySelector('[data-dossier-error][role="alert"]') !== null)
    expect(normalizeText(container.querySelector("[data-dossier-error]")?.textContent)).toContain(
      "Không thể đọc tệp từ trình duyệt"
    )
    expect(normalizeText(container.querySelector("[data-dossier-live]")?.textContent)).toBe("")

    // 3. Stale async verification run never overwrites a newer selection
    let resolveSlowBuffer!: (buf: ArrayBuffer) => void
    const slowBufferPromise = new Promise<ArrayBuffer>((resolve) => {
      resolveSlowBuffer = resolve
    })
    const slowZip = new File(["placeholder"], "stale-invalid.zip", { type: "application/zip" })
    Object.defineProperty(slowZip, "arrayBuffer", {
      value: () => slowBufferPromise,
      configurable: true,
    })
    Object.defineProperty(fileInput, "files", { value: [slowZip], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await waitForCondition(() => container.querySelector<HTMLButtonElement>("[data-dossier-pick]")?.disabled === true)

    // Supersede the in-flight slowZip with a fresh valid loose dossier
    const fastManifest = await buildDossierManifest([{ name: "ok.txt", content: "fresh\n" }], {
      campaignSlug: "chien-dich-moi",
      generatedAtIso: "2026-12-14T10:00:00.000Z",
    })
    const fastManifestFile = new File([fastManifest.manifestText], DOSSIER_MANIFEST_FILENAME, { type: "text/plain" })
    const fastDataFile = new File(["fresh\n"], "ok.txt", { type: "text/plain" })
    Object.defineProperty(fileInput, "files", { value: [fastManifestFile, fastDataFile], configurable: true })
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await waitForCondition(
      () => container.querySelector('[data-dossier-result][data-verification-status="valid"]') !== null
    )
    expect(normalizeText(container.querySelector("[data-dossier-campaign-slug]")?.textContent)).toBe("chien-dich-moi")

    // Now resolve the stale slowZip with invalid ZIP bytes — result must remain the newer valid dossier!
    await act(async () => {
      resolveSlowBuffer(new Uint8Array([0x00, 0x01, 0x02, 0x03]).buffer)
      await new Promise((resolve) => setTimeout(resolve, 25))
    })
    expect(container.querySelector('[data-dossier-result][data-verification-status="valid"]')).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-dossier-campaign-slug]")?.textContent)).toBe("chien-dich-moi")
  })

  it("surfaces plain-Vietnamese SHA-256 fallback without Web Crypto jargon when crypto.subtle is unavailable during sample demo (DOS/Give#839)", async () => {
    vi.stubGlobal("crypto", {})
    renderVerifier()

    const validBtn = container.querySelector<HTMLButtonElement>('[data-dossier-demo="valid"]')!
    act(() => {
      validBtn.click()
    })
    await waitForCondition(() => container.querySelector('[data-dossier-error][role="alert"]') !== null)

    const errorCopy = normalizeText(container.querySelector("[data-dossier-error]")?.textContent)
    expect(errorCopy).toContain("Trình duyệt hiện tại chưa hỗ trợ tính mã băm SHA-256 cục bộ cho hồ sơ mẫu.")
    expect(errorCopy).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )
  })

  it("auto-expands an enclosing auditor <details> when deep-linked to #kiem-chung-ho-so (DOS/Give#1096)", () => {
    const originalHash = window.location.hash
    try {
      window.location.hash = "#hoi-dap"
      const details = document.createElement("details")
      const mount = document.createElement("div")
      details.append(mount)
      container.append(details)

      const nestedRoot = createRoot(mount)
      act(() => {
        nestedRoot.render(createElement(DossierIntegrityVerifier))
      })
      expect(details.open).toBe(false)

      act(() => {
        window.location.hash = "#kiem-chung-ho-so"
        window.dispatchEvent(new Event("hashchange"))
      })
      expect(details.open).toBe(true)

      act(() => {
        nestedRoot.unmount()
      })
    } finally {
      window.location.hash = originalHash
    }
  })
})
