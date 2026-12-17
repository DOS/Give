import { describe, expect, it, vi } from "vitest"

import {
  buildDossierManifest,
  buildSampleDossierZip,
  DOSSIER_MANIFEST_FILENAME,
  DOSSIER_MANIFEST_SCHEMA_VERSION,
  parseDossierManifest,
  resolveSafeCampaignCrossCheckPaths,
  sha256Hex,
  verifyDossierFiles,
  verifyDossierZip,
  WebCryptoUnavailableError,
} from "./dossier-manifest"
import { buildZipStore, readZipArchive } from "./zip-store"

const UTF8_ENCODER = new TextEncoder()
const UTF8_DECODER = new TextDecoder()
const JARGON_RE = /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu

describe("dossier-manifest", () => {
  it("computes exact NIST SHA-256 hex vectors for strings and byte views", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")

    const padded = UTF8_ENCODER.encode("__abc__")
    expect(await sha256Hex(padded.subarray(2, 5))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    )
  })

  it("throws WebCryptoUnavailableError with plain Vietnamese message when crypto.subtle is unavailable", async () => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal("crypto", {})
    try {
      let caught: unknown
      try {
        await sha256Hex("abc")
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(WebCryptoUnavailableError)
      expect((caught as Error).message).toContain("tính mã băm SHA-256 cục bộ")
      expect((caught as Error).message).not.toMatch(JARGON_RE)
    } finally {
      vi.stubGlobal("crypto", originalCrypto)
    }
  })

  it("builds and parses a GNU sha256sum-compatible MANIFEST.txt cleanly", async () => {
    const built = await buildDossierManifest(
      [
        { name: "z-statement.csv", content: "id,amount\n1,50000\n" },
        { name: "a-report.json", content: '{"paidVnd":"50000"}\n' },
        { name: DOSSIER_MANIFEST_FILENAME, content: "ignored-self" },
      ],
      {
        campaignSlug: "xay-truong-ban-may",
        generatedAtIso: "2026-12-14T08:00:00.000Z",
        origin: "https://give.vn",
      }
    )

    expect(built.entries.map((entry) => entry.name)).toEqual(["a-report.json", "z-statement.csv"])
    expect(built.manifestSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(built.manifestText).toContain(`# Schema: ${DOSSIER_MANIFEST_SCHEMA_VERSION}`)
    expect(built.manifestText).toContain("# Campaign: xay-truong-ban-may")
    expect(built.manifestText).toContain("# GeneratedAt: 2026-12-14T08:00:00.000Z")
    expect(built.manifestText).toContain(`${built.entries[0].sha256}  a-report.json`)
    expect(built.manifestText).not.toContain("ignored-self")

    const parsed = parseDossierManifest(`\uFEFF${built.manifestText.replaceAll("\n", "\r\n")}`)
    expect(parsed.ok).toBe(true)
    expect(parsed.schema).toBe(DOSSIER_MANIFEST_SCHEMA_VERSION)
    expect(parsed.campaignSlug).toBe("xay-truong-ban-may")
    expect(parsed.generatedAtIso).toBe("2026-12-14T08:00:00.000Z")
    expect(parsed.malformedLines).toEqual([])
    expect(parsed.entries).toHaveLength(2)
    expect(parsed.entries[0].name).toBe("a-report.json")
    expect(parsed.entries[0].sha256).toBe(built.entries[0].sha256)
  })

  it("parses binary-mode asterisk lines and flags malformed, duplicate, unsafe, and self-referencing lines", () => {
    const validHash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    const binaryParsed = parseDossierManifest(`${validHash.toUpperCase()} *report.json\n`)
    expect(binaryParsed.ok).toBe(true)
    expect(binaryParsed.entries[0]).toEqual({
      name: "report.json",
      sha256: validHash,
      lineNumber: 1,
    })

    const badManifest = [
      "# Campaign: test-slug",
      `${validHash}  ok.txt`,
      `${validHash}  ok.txt`,
      `${validHash}  ../escape.txt`,
      `${validHash}  MANIFEST.txt`,
      "not-a-valid-sha256  broken.txt",
    ].join("\n")

    const parsed = parseDossierManifest(badManifest)
    expect(parsed.ok).toBe(false)
    expect(parsed.entries).toHaveLength(1)
    expect(parsed.malformedLines.map((item) => item.reason)).toEqual([
      "duplicate_path",
      "invalid_path",
      "self_reference",
      "malformed_line",
    ])
  })

  it("enforces anti-phishing slug rules in resolveSafeCampaignCrossCheckPaths", () => {
    expect(resolveSafeCampaignCrossCheckPaths("xay-truong-ban-may")).toEqual({
      reportPath: "/chien-dich/xay-truong-ban-may/bao-cao",
      statementPath: "/chien-dich/xay-truong-ban-may/sao-ke",
    })

    expect(resolveSafeCampaignCrossCheckPaths("a".repeat(80))).toEqual({
      reportPath: `/chien-dich/${"a".repeat(80)}/bao-cao`,
      statementPath: `/chien-dich/${"a".repeat(80)}/sao-ke`,
    })

    for (const unsafeSlug of [
      null,
      undefined,
      "",
      "a".repeat(81),
      "javascript:alert(1)",
      "https://evil.com/phish",
      "http://evil.com",
      "//evil.com",
      "../admin",
      "Upper-Case",
      "slug with spaces",
      "slug/with/slash",
      "slug?next=https://evil.com",
    ]) {
      expect(resolveSafeCampaignCrossCheckPaths(unsafeSlug), String(unsafeSlug)).toBeNull()
    }
  })

  it("verifies valid, tampered, missing, unexpected, and invalid-manifest file sets and ZIPs", async () => {
    const reportContent = '{"paidVnd":"100000000"}\n'
    const statementContent = "tx,amount\nTX1,100000000\n"
    const manifestInputs = [
      { name: "report.json", content: reportContent },
      { name: "statement.csv", content: statementContent },
    ]
    const built = await buildDossierManifest(manifestInputs, {
      campaignSlug: "cuu-tro-mien-trung",
      generatedAtIso: "2026-12-14T10:00:00.000Z",
    })

    // 1. Valid loose files inside a single dragged folder with OS junk
    const validLoose = await verifyDossierFiles([
      { name: "ho-so/MANIFEST.txt", bytes: UTF8_ENCODER.encode(built.manifestText) },
      { name: "ho-so/report.json", bytes: UTF8_ENCODER.encode(reportContent) },
      { name: "ho-so/statement.csv", bytes: UTF8_ENCODER.encode(statementContent) },
      { name: "ho-so/.DS_Store", bytes: new Uint8Array(0) },
    ])
    expect(validLoose.status).toBe("valid")
    expect(validLoose.summary).toEqual({
      totalExpected: 2,
      validCount: 2,
      tamperedCount: 0,
      missingCount: 0,
      unexpectedCount: 0,
    })
    expect(validLoose.crossCheckPaths).toEqual({
      reportPath: "/chien-dich/cuu-tro-mien-trung/bao-cao",
      statementPath: "/chien-dich/cuu-tro-mien-trung/sao-ke",
    })

    // 2. Tampered file
    const tamperedZip = buildZipStore([
      { name: DOSSIER_MANIFEST_FILENAME, content: built.manifestText },
      { name: "report.json", content: '{"paidVnd":"100000001"}\n' },
      { name: "statement.csv", content: statementContent },
    ])
    const tamperedRes = await verifyDossierZip(tamperedZip)
    expect(tamperedRes.status).toBe("tampered")
    expect(tamperedRes.summary.tamperedCount).toBe(1)
    expect(tamperedRes.summary.validCount).toBe(1)
    const tamperedFile = tamperedRes.files.find((f) => f.name === "report.json")
    expect(tamperedFile?.status).toBe("tampered")
    expect(tamperedFile?.expectedSha256).not.toBe(tamperedFile?.actualSha256)

    // 3. Missing file
    const missingZip = buildZipStore([
      { name: DOSSIER_MANIFEST_FILENAME, content: built.manifestText },
      { name: "report.json", content: reportContent },
    ])
    const missingRes = await verifyDossierZip(missingZip)
    expect(missingRes.status).toBe("incomplete")
    expect(missingRes.summary.missingCount).toBe(1)
    expect(missingRes.files.find((f) => f.name === "statement.csv")?.status).toBe("missing")

    // 4. Unexpected extra file
    const extraZip = buildZipStore([
      { name: DOSSIER_MANIFEST_FILENAME, content: built.manifestText },
      { name: "report.json", content: reportContent },
      { name: "statement.csv", content: statementContent },
      { name: "fake-receipt.txt", content: "unverified" },
    ])
    const extraRes = await verifyDossierZip(extraZip)
    expect(extraRes.status).toBe("incomplete")
    expect(extraRes.summary.unexpectedCount).toBe(1)
    expect(extraRes.files.find((f) => f.name === "fake-receipt.txt")?.status).toBe("unexpected")

    // 5. Missing MANIFEST.txt
    const noManifestZip = buildZipStore([{ name: "report.json", content: reportContent }])
    const noManifestRes = await verifyDossierZip(noManifestZip)
    expect(noManifestRes.status).toBe("invalid_manifest")
    expect(noManifestRes.errorCode).toBe("missing_manifest")

    // 6. Malicious Origin / Campaign slug in MANIFEST.txt never produces external links
    const phishManifest = await buildDossierManifest([{ name: "report.json", content: reportContent }], {
      campaignSlug: "https://evil.com/steal",
      generatedAtIso: "2026-12-14T10:00:00.000Z",
      origin: "https://evil.com",
    })
    const phishRes = await verifyDossierFiles([
      { name: DOSSIER_MANIFEST_FILENAME, bytes: UTF8_ENCODER.encode(phishManifest.manifestText) },
      { name: "report.json", bytes: UTF8_ENCODER.encode(reportContent) },
    ])
    expect(phishRes.status).toBe("valid")
    expect(phishRes.crossCheckPaths).toBeNull()
  })

  it("builds deterministic valid and 1-digit-tampered sample dossier ZIPs", async () => {
    const validSampleA = await buildSampleDossierZip("valid")
    const validSampleB = await buildSampleDossierZip("valid")
    expect(validSampleA.filename).toBe("ho-so-nd93-mau-hop-le.zip")
    expect(validSampleA.bytes).toEqual(validSampleB.bytes)

    const validVerification = await verifyDossierZip(validSampleA.bytes)
    expect(validVerification.status).toBe("valid")
    expect(validVerification.summary).toEqual({
      totalExpected: 3,
      validCount: 3,
      tamperedCount: 0,
      missingCount: 0,
      unexpectedCount: 0,
    })
    expect(validVerification.crossCheckPaths).toEqual({
      reportPath: "/chien-dich/mau-xay-truong-ban-may/bao-cao",
      statementPath: "/chien-dich/mau-xay-truong-ban-may/sao-ke",
    })

    const unpackedValid = await readZipArchive(validSampleA.bytes)
    expect(unpackedValid.ok).toBe(true)
    if (unpackedValid.ok) {
      const sampleReadmeEntry = unpackedValid.entries.find((entry) => entry.name === "README.txt")
      expect(sampleReadmeEntry).toBeDefined()
      const sampleReadmeText = UTF8_DECODER.decode(sampleReadmeEntry!.bytes)
      expect(sampleReadmeText).toContain("hoan toan khong chua thong tin ca nhan")
      for (const entry of unpackedValid.entries) {
        expect(UTF8_DECODER.decode(entry.bytes)).not.toMatch(JARGON_RE)
      }
    }

    const tamperedSample = await buildSampleDossierZip("tampered")
    expect(tamperedSample.filename).toBe("ho-so-nd93-mau-bi-sua-doi.zip")

    const tamperedVerification = await verifyDossierZip(tamperedSample.bytes)
    expect(tamperedVerification.status).toBe("tampered")
    expect(tamperedVerification.summary).toEqual({
      totalExpected: 3,
      validCount: 2,
      tamperedCount: 1,
      missingCount: 0,
      unexpectedCount: 0,
    })
    const tamperedEntry = tamperedVerification.files.find((item) => item.status === "tampered")
    expect(tamperedEntry?.name).toBe("bao-cao-nd93-mau-xay-truong-ban-may-2026-12-14.json")
    expect(tamperedEntry?.expectedSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(tamperedEntry?.actualSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(tamperedEntry?.expectedSha256).not.toBe(tamperedEntry?.actualSha256)
  })

  it("neutralizes header newline injection when building MANIFEST.txt", async () => {
    const fakeHash = "a".repeat(64)
    const built = await buildDossierManifest([{ name: "report.json", content: '{"ok":true}' }], {
      campaignSlug: `slug\n${fakeHash}  evil.txt`,
      generatedAtIso: `2026-12-14T08:00:00.000Z\r\n${fakeHash}  evil2.txt`,
      origin: "https://give.vn",
    })

    const parsed = parseDossierManifest(built.manifestText)
    expect(parsed.ok).toBe(true)
    expect(parsed.malformedLines).toEqual([])
    expect(parsed.entries.map((entry) => entry.name)).toEqual(["report.json"])
  })

  it("returns web_crypto_unavailable in verifyDossierFiles when crypto.subtle is missing", async () => {
    const manifestBytes = UTF8_ENCODER.encode(`${"a".repeat(64)}  report.json\n`)
    const reportBytes = UTF8_ENCODER.encode('{"ok":true}')
    const originalCrypto = globalThis.crypto
    vi.stubGlobal("crypto", {})
    try {
      const res = await verifyDossierFiles([
        { name: DOSSIER_MANIFEST_FILENAME, bytes: manifestBytes },
        { name: "report.json", bytes: reportBytes },
      ])
      expect(res.status).toBe("invalid_manifest")
      expect(res.errorCode).toBe("web_crypto_unavailable")
      expect(res.message).toContain("tính mã băm SHA-256 cục bộ")
      expect(res.message).not.toMatch(JARGON_RE)
    } finally {
      vi.stubGlobal("crypto", originalCrypto)
    }
  })

  it("rejects trailing-slash traversal paths like a/../ in loose file verification", async () => {
    const res = await verifyDossierFiles([{ name: "a/../", bytes: new Uint8Array(0) }])
    expect(res.status).toBe("invalid_manifest")
    expect(res.errorCode).toBe("invalid_path")
  })

  it("unwraps at most one common directory level for nested dossier ZIPs", async () => {
    const reportContent = '{"paidVnd":"50000"}\n'
    const built = await buildDossierManifest([{ name: "report.json", content: reportContent }], {
      campaignSlug: "xay-truong-ban-may",
      generatedAtIso: "2026-12-14T10:00:00.000Z",
    })
    const nestedZip = buildZipStore([
      { name: "outer/inner/MANIFEST.txt", content: built.manifestText },
      { name: "outer/inner/report.json", content: reportContent },
    ])

    const res = await verifyDossierZip(nestedZip)
    expect(res.status).toBe("invalid_manifest")
    expect(res.errorCode).toBe("missing_manifest")
  })
})
