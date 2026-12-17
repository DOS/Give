import {
  DECREE_93_DEFAULT_ORIGIN,
  DECREE_93_MAX_SLUG_LENGTH,
  DECREE_93_PRIVACY_NOTICE,
  sanitizeDecree93Origin,
} from "./decree-93-report"
import { SLUG_PATTERN } from "./slug"
import { buildZipStore, readZipArchive, type ZipErrorCode, type ZipReadOptions } from "./zip-store"

/**
 * Pure, 100% client-safe Web Crypto SHA-256 `MANIFEST.txt` builder, parser,
 * verifier (for both `.zip` archives and loose file selections), anti-phishing
 * campaign cross-check path resolver, and deterministic sample dossier `.zip`
 * generator for Give v36 Decree 93 audit dossiers (DOS/Give#706).
 *
 * Security & privacy invariants:
 * - Zero server, database, Supabase, Node built-in, or third-party imports.
 * - Never trusts arbitrary URLs embedded in an uploaded `MANIFEST.txt`; derives
 *   only internal relative paths `/chien-dich/<slug>/bao-cao` and
 *   `/chien-dich/<slug>/sao-ke` after validating `slug` against `SLUG_PATTERN`
 *   and `length <= 80`.
 * - Rejects malformed manifest lines, duplicate paths, unsafe path traversal,
 *   self-references to `MANIFEST.txt`, and extra unverified files.
 */

export const DOSSIER_MANIFEST_FILENAME = "MANIFEST.txt"
export const DOSSIER_MANIFEST_SCHEMA_VERSION = "give.decree93.dossier.v1" as const

const MANIFEST_ENTRY_RE = /^([0-9a-f]{64}) [ *](.+)$/i
const MANIFEST_HEADER_RE = /^#\s*([A-Za-z][A-Za-z0-9 _-]*):\s*(.*)$/
const DRIVE_LETTER_RE = /^[A-Za-z]:/

const UTF8_ENCODER = new TextEncoder()
const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true })

const SAMPLE_CAMPAIGN_SLUG = "mau-xay-truong-ban-may"
const SAMPLE_GENERATED_AT_ISO = "2026-12-14T08:00:00.000Z"
const SAMPLE_REPORT_FILENAME = "bao-cao-nd93-mau-xay-truong-ban-may-2026-12-14.json"
const SAMPLE_STATEMENT_FILENAME = "sao-ke-cong-khai-mau-xay-truong-ban-may-2026-12-14.csv"
const SAMPLE_README_FILENAME = "README.txt"

const WEB_CRYPTO_UNAVAILABLE_MESSAGE = "Trình duyệt hiện tại chưa hỗ trợ tính mã băm SHA-256 cục bộ để xác minh hồ sơ."

export class WebCryptoUnavailableError extends Error {
  readonly code = "web_crypto_unavailable" as const

  constructor(message = WEB_CRYPTO_UNAVAILABLE_MESSAGE) {
    super(message)
    this.name = "WebCryptoUnavailableError"
  }
}

export interface DossierManifestFileInput {
  name: string
  content: string | Uint8Array
}

export interface DossierFileInput {
  name: string
  bytes: Uint8Array
}

export interface SampleDossierZip {
  filename: string
  bytes: Uint8Array<ArrayBuffer>
}

export interface DossierManifestMetadata {
  campaignSlug: string
  generatedAtIso: string
  origin?: string | null
  schemaVersion?: string
  privacyNotice?: string
}

export interface DossierManifestEntry {
  name: string
  sha256: string
  bytes: number
}

export interface BuiltDossierManifest {
  manifestText: string
  manifestSha256: string
  entries: readonly DossierManifestEntry[]
}

export interface ParsedDossierManifestEntry {
  name: string
  sha256: string
  lineNumber: number
}

export interface ParsedDossierManifestIssue {
  lineNumber: number
  rawLine: string
  reason: "malformed_line" | "invalid_path" | "duplicate_path" | "self_reference"
}

export interface ParsedDossierManifest {
  ok: boolean
  schema: string | null
  campaignSlug: string | null
  generatedAtIso: string | null
  origin: string | null
  entries: readonly ParsedDossierManifestEntry[]
  malformedLines: readonly ParsedDossierManifestIssue[]
}

export interface SafeCampaignCrossCheckPaths {
  reportPath: string
  statementPath: string
}

export type DossierVerificationStatus = "valid" | "tampered" | "incomplete" | "invalid_manifest"

export type DossierFileVerificationStatus = "valid" | "tampered" | "missing" | "unexpected"

export type DossierVerificationErrorCode =
  ZipErrorCode | "missing_manifest" | "invalid_manifest" | "duplicate_file" | "invalid_path" | "web_crypto_unavailable"

export interface DossierFileVerificationItem {
  name: string
  status: DossierFileVerificationStatus
  expectedSha256: string | null
  actualSha256: string | null
  bytes: number | null
}

export interface DossierVerificationSummary {
  totalExpected: number
  validCount: number
  tamperedCount: number
  missingCount: number
  unexpectedCount: number
}

export interface DossierVerificationMetadata {
  schema: string | null
  campaignSlug: string | null
  generatedAtIso: string | null
  manifestSha256: string | null
}

export interface DossierVerificationResult {
  status: DossierVerificationStatus
  message: string
  errorCode?: DossierVerificationErrorCode
  metadata: DossierVerificationMetadata
  crossCheckPaths: SafeCampaignCrossCheckPaths | null
  summary: DossierVerificationSummary
  files: readonly DossierFileVerificationItem[]
  malformedManifestLines: readonly ParsedDossierManifestIssue[]
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function sanitizeHeaderValue(value: string): string {
  let out = ""
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      out += " "
    } else {
      out += value[i]
    }
  }
  return out.replace(/\s+/g, " ").trim()
}

function isSafeRelativeManifestPath(name: string): boolean {
  if (typeof name !== "string" || name.length === 0) return false
  if (hasControlChar(name)) return false
  if (name.includes("\\")) return false
  if (name.startsWith("/") || name.endsWith("/")) return false
  if (DRIVE_LETTER_RE.test(name)) return false
  const segments = name.split("/")
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return false
  }
  return true
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function toExactBytes(input: Uint8Array | string): Uint8Array<ArrayBuffer> {
  if (typeof input === "string") {
    const encoded = UTF8_ENCODER.encode(input)
    const copy = new Uint8Array(encoded.byteLength)
    copy.set(encoded)
    return copy
  }
  const copy = new Uint8Array(input.byteLength)
  copy.set(input)
  return copy
}

/**
 * Computes a lowercase 64-character SHA-256 hex digest using the browser
 * Web Crypto API (`crypto.subtle.digest("SHA-256", ...)`).
 */
export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle || typeof subtle.digest !== "function") {
    throw new WebCryptoUnavailableError()
  }

  const exactBytes = toExactBytes(bytes)
  const digestBuffer = await subtle.digest("SHA-256", exactBytes)
  const digestBytes = new Uint8Array(digestBuffer)
  let hex = ""
  for (let i = 0; i < digestBytes.byteLength; i++) {
    hex += digestBytes[i].toString(16).padStart(2, "0")
  }
  return hex
}

interface PreparedManifestFile {
  name: string
  bytes: Uint8Array<ArrayBuffer>
}

/**
 * Builds a deterministic GNU `sha256sum` / `shasum -a 256`-compatible
 * `MANIFEST.txt` covering all provided dossier files (excluding `MANIFEST.txt`
 * itself), sorted by code-unit order.
 */
export async function buildDossierManifest(
  files: readonly DossierManifestFileInput[],
  metadata: DossierManifestMetadata
): Promise<BuiltDossierManifest> {
  const seenNames = new Set<string>()
  const normalizedInputs: PreparedManifestFile[] = []

  for (const file of files) {
    if (file.name === DOSSIER_MANIFEST_FILENAME) continue
    if (!isSafeRelativeManifestPath(file.name)) {
      throw new Error(`Tên tệp không hợp lệ trong MANIFEST.txt: ${file.name}`)
    }
    if (seenNames.has(file.name)) {
      throw new Error(`Tên tệp bị trùng lặp trong MANIFEST.txt: ${file.name}`)
    }
    seenNames.add(file.name)
    normalizedInputs.push({ name: file.name, bytes: toExactBytes(file.content) })
  }

  normalizedInputs.sort((a, b) => compareCodeUnits(a.name, b.name))

  const entries: DossierManifestEntry[] = []
  for (const item of normalizedInputs) {
    const hash = await sha256Hex(item.bytes)
    entries.push({ name: item.name, sha256: hash, bytes: item.bytes.byteLength })
  }

  const schemaVersion = sanitizeHeaderValue(metadata.schemaVersion ?? DOSSIER_MANIFEST_SCHEMA_VERSION)
  const campaignSlug = sanitizeHeaderValue(metadata.campaignSlug)
  const generatedAtIso = sanitizeHeaderValue(metadata.generatedAtIso)
  const safeOrigin = sanitizeDecree93Origin(metadata.origin ?? DECREE_93_DEFAULT_ORIGIN)
  const privacyNotice = sanitizeHeaderValue(metadata.privacyNotice ?? DECREE_93_PRIVACY_NOTICE)

  const headerLines = [
    "# Give Decree 93/2021 Audit Dossier Manifest (SHA-256)",
    `# Schema: ${schemaVersion}`,
    `# Campaign: ${campaignSlug}`,
    `# GeneratedAt: ${generatedAtIso}`,
    `# Origin: ${safeOrigin}`,
    `# Privacy: ${privacyNotice}`,
    "# Verify locally: sha256sum -c MANIFEST.txt (Linux) | shasum -a 256 -c MANIFEST.txt (macOS)",
    "#",
  ]

  const entryLines = entries.map((entry) => `${entry.sha256}  ${entry.name}`)
  const allLines = [...headerLines, ...entryLines]
  const manifestText = `${allLines.join("\n")}\n`
  const manifestSha256 = await sha256Hex(manifestText)

  return { manifestText, manifestSha256, entries }
}

/**
 * Strictly parses a `MANIFEST.txt` document, extracting `# Key: Value` headers
 * and validating every `<64-hex>  <filename>` entry for hex shape, safe paths,
 * uniqueness, and absence of `MANIFEST.txt` self-references.
 */
export function parseDossierManifest(text: string): ParsedDossierManifest {
  const cleaned = text.startsWith("\uFEFF") ? text.slice(1) : text
  const lines = cleaned.split(/\r?\n/)

  let schema: string | null = null
  let campaignSlug: string | null = null
  let generatedAtIso: string | null = null
  let origin: string | null = null

  const entries: ParsedDossierManifestEntry[] = []
  const malformedLines: ParsedDossierManifestIssue[] = []
  const seenPaths = new Set<string>()

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1
    const rawLine = lines[idx]
    if (rawLine.trim() === "") continue

    if (rawLine.startsWith("#")) {
      const headerMatch = MANIFEST_HEADER_RE.exec(rawLine)
      if (headerMatch) {
        const key = headerMatch[1].trim().toLowerCase()
        const value = headerMatch[2].trim()
        if (value !== "") {
          const isCampaignKey = key === "campaign" || key === "campaign slug"
          const isGeneratedAtKey = key === "generatedat" || key === "generated at"
          if (key === "schema" && schema === null) {
            schema = value
          } else if (isCampaignKey && campaignSlug === null) {
            campaignSlug = value
          } else if (isGeneratedAtKey && generatedAtIso === null) {
            generatedAtIso = value
          } else if (key === "origin" && origin === null) {
            origin = value
          }
        }
      }
      continue
    }

    const match = MANIFEST_ENTRY_RE.exec(rawLine)
    if (!match) {
      malformedLines.push({ lineNumber, rawLine, reason: "malformed_line" })
      continue
    }

    const sha256 = match[1].toLowerCase()
    const name = match[2]

    if (!isSafeRelativeManifestPath(name)) {
      malformedLines.push({ lineNumber, rawLine, reason: "invalid_path" })
      continue
    }

    if (name === DOSSIER_MANIFEST_FILENAME) {
      malformedLines.push({ lineNumber, rawLine, reason: "self_reference" })
      continue
    }

    if (seenPaths.has(name)) {
      malformedLines.push({ lineNumber, rawLine, reason: "duplicate_path" })
      continue
    }

    seenPaths.add(name)
    entries.push({ name, sha256, lineNumber })
  }

  return {
    ok: entries.length > 0 && malformedLines.length === 0,
    schema,
    campaignSlug,
    generatedAtIso,
    origin,
    entries,
    malformedLines,
  }
}

/**
 * Anti-phishing cross-check path resolver.
 *
 * NEVER trusts arbitrary URLs embedded in an uploaded `MANIFEST.txt`. Derives
 * safe internal paths (`/chien-dich/<slug>/bao-cao` and
 * `/chien-dich/<slug>/sao-ke`) ONLY when `campaignSlug` strictly matches
 * `SLUG_PATTERN` and `slug.length <= 80`.
 */
export function resolveSafeCampaignCrossCheckPaths(
  campaignSlug: string | null | undefined
): SafeCampaignCrossCheckPaths | null {
  if (typeof campaignSlug !== "string") return null
  if (campaignSlug.length === 0 || campaignSlug.length > DECREE_93_MAX_SLUG_LENGTH) return null
  if (!SLUG_PATTERN.test(campaignSlug)) return null

  const reportPath = `/chien-dich/${campaignSlug}/bao-cao`
  const statementPath = `/chien-dich/${campaignSlug}/sao-ke`
  return { reportPath, statementPath }
}

function emptySummary(): DossierVerificationSummary {
  return { totalExpected: 0, validCount: 0, tamperedCount: 0, missingCount: 0, unexpectedCount: 0 }
}

function emptyMetadata(): DossierVerificationMetadata {
  return { schema: null, campaignSlug: null, generatedAtIso: null, manifestSha256: null }
}

interface NormalizedLooseFileOk {
  ok: true
  files: DossierFileInput[]
}

interface NormalizedLooseFileErr {
  ok: false
  code: "invalid_path" | "duplicate_file"
  message: string
}

type NormalizedLooseFileSet = NormalizedLooseFileOk | NormalizedLooseFileErr

function failNormalize(code: "invalid_path" | "duplicate_file", message: string): NormalizedLooseFileSet {
  return { ok: false, code, message }
}

function normalizeLooseFileSet(files: readonly DossierFileInput[], skipRootUnwrap = false): NormalizedLooseFileSet {
  const normalized: DossierFileInput[] = []

  for (const file of files) {
    if (typeof file.name !== "string" || file.name.length === 0 || hasControlChar(file.name)) {
      return failNormalize("invalid_path", "Tên tệp không hợp lệ hoặc chứa ký tự điều khiển.")
    }
    if (file.name.startsWith("/") || file.name.startsWith("\\") || DRIVE_LETTER_RE.test(file.name)) {
      return failNormalize("invalid_path", "Đường dẫn tệp không được chứa ký tự gốc hoặc ổ đĩa.")
    }

    const slashPath = file.name.replaceAll("\\", "/")
    const segments = slashPath.split("/")
    for (const seg of segments) {
      if (seg === "..") {
        return failNormalize("invalid_path", "Phát hiện đường dẫn không an toàn ('..') trong tên tệp.")
      }
    }
    if (slashPath.endsWith("/")) continue

    if (segments[0] === "__MACOSX") continue
    const basename = segments[segments.length - 1]
    if (basename === ".DS_Store" || basename.toLowerCase() === "thumbs.db") continue

    if (!isSafeRelativeManifestPath(slashPath)) {
      return failNormalize("invalid_path", `Đường dẫn tệp không hợp lệ: ${slashPath}`)
    }

    normalized.push({ name: slashPath, bytes: file.bytes })
  }

  if (!skipRootUnwrap && normalized.length > 0) {
    const firstParts = normalized[0].name.split("/")
    if (firstParts.length >= 2) {
      const rootDir = firstParts[0]
      const prefix = `${rootDir}/`
      let allUnderRoot = true
      for (const item of normalized) {
        if (!item.name.startsWith(prefix) || item.name.length <= prefix.length) {
          allUnderRoot = false
          break
        }
      }
      if (allUnderRoot) {
        for (const item of normalized) {
          item.name = item.name.slice(prefix.length)
        }
      }
    }
  }

  const seen = new Set<string>()
  for (const item of normalized) {
    if (!isSafeRelativeManifestPath(item.name)) {
      return failNormalize("invalid_path", `Đường dẫn tệp không hợp lệ: ${item.name}`)
    }
    if (seen.has(item.name)) {
      return failNormalize("duplicate_file", `Phát hiện tệp trùng tên trong hồ sơ: ${item.name}`)
    }
    seen.add(item.name)
  }

  return { ok: true, files: normalized }
}

async function verifyDossierFilesInternal(
  files: readonly DossierFileInput[],
  skipRootUnwrap: boolean
): Promise<DossierVerificationResult> {
  const normalizedResult = normalizeLooseFileSet(files, skipRootUnwrap)
  if (!normalizedResult.ok) {
    return {
      status: "invalid_manifest",
      errorCode: normalizedResult.code,
      message: normalizedResult.message,
      metadata: emptyMetadata(),
      crossCheckPaths: null,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: [],
    }
  }

  const fileMap = new Map<string, Uint8Array>()
  for (const file of normalizedResult.files) {
    fileMap.set(file.name, file.bytes)
  }

  const manifestBytes = fileMap.get(DOSSIER_MANIFEST_FILENAME)
  if (!manifestBytes) {
    return {
      status: "invalid_manifest",
      errorCode: "missing_manifest",
      message: "Không tìm thấy tệp MANIFEST.txt trong hồ sơ để đối chiếu mã băm SHA-256.",
      metadata: emptyMetadata(),
      crossCheckPaths: null,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: [],
    }
  }

  let manifestText: string
  try {
    manifestText = UTF8_FATAL_DECODER.decode(manifestBytes)
  } catch {
    return {
      status: "invalid_manifest",
      errorCode: "invalid_manifest",
      message: "Tệp MANIFEST.txt không phải văn bản UTF-8 hợp lệ.",
      metadata: emptyMetadata(),
      crossCheckPaths: null,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: [],
    }
  }

  let manifestSha256: string
  try {
    manifestSha256 = await sha256Hex(manifestBytes)
  } catch (error) {
    let message = "Không thể tính mã băm SHA-256 trên trình duyệt hiện tại."
    if (error instanceof WebCryptoUnavailableError) {
      message = error.message
    }
    return {
      status: "invalid_manifest",
      errorCode: "web_crypto_unavailable",
      message,
      metadata: emptyMetadata(),
      crossCheckPaths: null,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: [],
    }
  }

  const parsed = parseDossierManifest(manifestText)
  const metadata: DossierVerificationMetadata = {
    schema: parsed.schema,
    campaignSlug: parsed.campaignSlug,
    generatedAtIso: parsed.generatedAtIso,
    manifestSha256,
  }
  const crossCheckPaths = resolveSafeCampaignCrossCheckPaths(parsed.campaignSlug)

  if (!parsed.ok) {
    let reasonMsg = "Tệp MANIFEST.txt không chứa danh sách mã băm SHA-256 nào."
    if (parsed.malformedLines.length > 0) {
      reasonMsg = `MANIFEST.txt chứa ${parsed.malformedLines.length} dòng sai định dạng hoặc không hợp lệ.`
    }
    return {
      status: "invalid_manifest",
      errorCode: "invalid_manifest",
      message: reasonMsg,
      metadata,
      crossCheckPaths,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: parsed.malformedLines,
    }
  }

  const verifiedItems: DossierFileVerificationItem[] = []
  const expectedNames = new Set<string>()
  let validCount = 0
  let tamperedCount = 0
  let missingCount = 0
  let unexpectedCount = 0

  for (const entry of parsed.entries) {
    expectedNames.add(entry.name)
    const payload = fileMap.get(entry.name)
    if (!payload) {
      missingCount += 1
      verifiedItems.push({
        name: entry.name,
        status: "missing",
        expectedSha256: entry.sha256,
        actualSha256: null,
        bytes: null,
      })
      continue
    }

    const actualSha256 = await sha256Hex(payload)
    if (actualSha256 === entry.sha256) {
      validCount += 1
      verifiedItems.push({
        name: entry.name,
        status: "valid",
        expectedSha256: entry.sha256,
        actualSha256,
        bytes: payload.byteLength,
      })
    } else {
      tamperedCount += 1
      verifiedItems.push({
        name: entry.name,
        status: "tampered",
        expectedSha256: entry.sha256,
        actualSha256,
        bytes: payload.byteLength,
      })
    }
  }

  const extraNames: string[] = []
  for (const name of fileMap.keys()) {
    if (name !== DOSSIER_MANIFEST_FILENAME && !expectedNames.has(name)) {
      extraNames.push(name)
    }
  }
  extraNames.sort(compareCodeUnits)

  for (const extraName of extraNames) {
    const payload = fileMap.get(extraName)
    if (!payload) continue
    const actualSha256 = await sha256Hex(payload)
    unexpectedCount += 1
    verifiedItems.push({
      name: extraName,
      status: "unexpected",
      expectedSha256: null,
      actualSha256,
      bytes: payload.byteLength,
    })
  }

  const totalExpected = parsed.entries.length
  const summary: DossierVerificationSummary = {
    totalExpected,
    validCount,
    tamperedCount,
    missingCount,
    unexpectedCount,
  }

  let status: DossierVerificationStatus
  let message: string

  if (tamperedCount > 0) {
    status = "tampered"
    message = `Phát hiện ${tamperedCount} tệp đã bị thay đổi nội dung so với MANIFEST.txt.`
  } else if (missingCount > 0 && unexpectedCount > 0) {
    status = "incomplete"
    message = `Thiếu ${missingCount} tệp và có ${unexpectedCount} tệp lạ không nằm trong MANIFEST.txt.`
  } else if (missingCount > 0) {
    status = "incomplete"
    message = `Hồ sơ chưa đầy đủ: thiếu ${missingCount}/${totalExpected} tệp trong MANIFEST.txt.`
  } else if (unexpectedCount > 0) {
    status = "incomplete"
    message = `Phát hiện ${unexpectedCount} tệp lạ không nằm trong MANIFEST.txt.`
  } else {
    status = "valid"
    message = `Hồ sơ nguyên vẹn: tất cả ${validCount}/${totalExpected} tệp đều khớp mã băm SHA-256.`
  }

  return {
    status,
    message,
    metadata,
    crossCheckPaths,
    summary,
    files: verifiedItems,
    malformedManifestLines: [],
  }
}

/**
 * Verifies a loose set of dossier files (including `MANIFEST.txt`) completely
 * locally using Web Crypto SHA-256.
 */
export async function verifyDossierFiles(files: readonly DossierFileInput[]): Promise<DossierVerificationResult> {
  return verifyDossierFilesInternal(files, false)
}

/**
 * Reads a `.zip` Decree 93 audit dossier archive with full ZIP-bomb/path safety
 * guards and verifies all files against its embedded `MANIFEST.txt`.
 */
export async function verifyDossierZip(
  zipBytes: Uint8Array,
  options?: ZipReadOptions
): Promise<DossierVerificationResult> {
  const archive = await readZipArchive(zipBytes, options)
  if (!archive.ok) {
    return {
      status: "invalid_manifest",
      errorCode: archive.code,
      message: archive.message,
      metadata: emptyMetadata(),
      crossCheckPaths: null,
      summary: emptySummary(),
      files: [],
      malformedManifestLines: [],
    }
  }

  const mapped: DossierFileInput[] = []
  for (const entry of archive.entries) {
    mapped.push({ name: entry.name, bytes: entry.bytes })
  }
  return verifyDossierFilesInternal(mapped, true)
}

function buildSampleReportJson(disbursedVnd: string): string {
  const payload = {
    schemaVersion: "give.decree93.v1",
    generatedAt: SAMPLE_GENERATED_AT_ISO,
    campaign: {
      slug: SAMPLE_CAMPAIGN_SLUG,
      title: "Hồ sơ mẫu: Xây trường Bản Mây (dữ liệu minh họa)",
      kind: "give",
      status: "closed",
      startsAt: "2026-10-01T00:00:00.000Z",
      endsAt: "2026-11-30T00:00:00.000Z",
      approvedAt: "2026-09-28T00:00:00.000Z",
      outcomeAt: "2026-12-01T00:00:00.000Z",
      beneficiaryName: "Điểm trường Bản Mây (mẫu minh họa)",
      beneficiaryRelation: "Đơn vị thụ hưởng minh họa",
    },
    organizer: {
      displayName: "Nhóm Thiện Nguyện Mẫu Give",
      kind: "organization",
      verificationStatus: "verified",
      handle: "nhom-mau-give",
    },
    accountingVnd: {
      paidVnd: "150000000",
      donationsInVnd: "150000000",
      otherInVnd: "0",
      matchedIncomingVnd: "150000000",
      unmatchedIncomingVnd: "0",
      disbursedVnd,
      explainedOutVnd: disbursedVnd,
      unexplainedOutVnd: "0",
      refundedVnd: "0",
      remainingVnd: "30000000",
      disbursedSharePercent: 80,
      disbursementsExplainedPercent: 100,
      unexplainedOutCount: 0,
      isReconciled: true,
      asset: "VND",
      isNonVndCampaign: false,
      excludedNonVndCount: 0,
    },
    verificationUrls: {
      reportUrl: `${DECREE_93_DEFAULT_ORIGIN}/chien-dich/${SAMPLE_CAMPAIGN_SLUG}/bao-cao`,
      statementUrl: `${DECREE_93_DEFAULT_ORIGIN}/chien-dich/${SAMPLE_CAMPAIGN_SLUG}/sao-ke`,
    },
    privacyNotice: DECREE_93_PRIVACY_NOTICE,
  }

  return `${JSON.stringify(payload, null, 2)}\n`
}

function buildSampleStatementCsv(): string {
  const lines = [
    "tx_ref,occurred_at,direction,amount_vnd,asset,category,note_redacted",
    "TX-MAU-001,2026-10-05T03:15:00.000Z,in,50000000,VND,donation,Ung ho dot 1 (da an danh)",
    "TX-MAU-002,2026-10-18T07:40:00.000Z,in,100000000,VND,donation,Ung ho dot 2 (da an danh)",
    "TX-MAU-003,2026-11-10T09:00:00.000Z,out,120000000,VND,disbursement,Thanh toan vat lieu xay dung theo chung tu",
    "",
  ]
  return lines.join("\n")
}

function buildSampleReadmeText(): string {
  const lines = [
    "HO SO KIEM CHUNG MAU THEO NGHI DINH 93/2021/ND-CP (GIVE)",
    "========================================================",
    "",
    "Day la ho so du lieu minh hoa hoan toan khong chua thong tin ca nhan.",
    "Moi tep trong goi .zip duoc ghi nhan ma bam SHA-256 trong MANIFEST.txt.",
    "",
    "Cach tu kiem tra tren may tinh:",
    "- Linux: sha256sum -c MANIFEST.txt",
    "- macOS: shasum -a 256 -c MANIFEST.txt",
    "",
    "Hoac keo tha truc tiep tep .zip vao trang /minh-bach tren Give.",
    "",
  ]
  return lines.join("\n")
}

/**
 * Generates a deterministic, zero-PII Vietnamese sample Decree 93 dossier `.zip`
 * for the interactive `/minh-bach` 1-click demo.
 *
 * - `"valid"`: all 3 files match `MANIFEST.txt`.
 * - `"tampered"`: alters a single digit in `disbursedVnd` (`120000000` ->
 *   `120000001`) AFTER generating `MANIFEST.txt` so the verifier immediately
 *   demonstrates tamper detection.
 */
export async function buildSampleDossierZip(mode: "valid" | "tampered"): Promise<SampleDossierZip> {
  const validReportJson = buildSampleReportJson("120000000")
  const statementCsv = buildSampleStatementCsv()
  const readmeText = buildSampleReadmeText()

  const baseFiles: DossierManifestFileInput[] = [
    { name: SAMPLE_REPORT_FILENAME, content: validReportJson },
    { name: SAMPLE_STATEMENT_FILENAME, content: statementCsv },
    { name: SAMPLE_README_FILENAME, content: readmeText },
  ]

  const manifestMeta: DossierManifestMetadata = {
    campaignSlug: SAMPLE_CAMPAIGN_SLUG,
    generatedAtIso: SAMPLE_GENERATED_AT_ISO,
    origin: DECREE_93_DEFAULT_ORIGIN,
  }
  const manifest = await buildDossierManifest(baseFiles, manifestMeta)

  const reportToPack = mode === "tampered" ? buildSampleReportJson("120000001") : validReportJson
  const filesToPack: DossierManifestFileInput[] = [
    { name: SAMPLE_REPORT_FILENAME, content: reportToPack },
    { name: SAMPLE_STATEMENT_FILENAME, content: statementCsv },
    { name: SAMPLE_README_FILENAME, content: readmeText },
    { name: DOSSIER_MANIFEST_FILENAME, content: manifest.manifestText },
  ]
  const zipBytes = buildZipStore(filesToPack, { modifiedAtIso: SAMPLE_GENERATED_AT_ISO })
  const filename = mode === "tampered" ? "ho-so-nd93-mau-bi-sua-doi.zip" : "ho-so-nd93-mau-hop-le.zip"

  return { filename, bytes: zipBytes }
}
