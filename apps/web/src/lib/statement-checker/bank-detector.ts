import { BANKS, type Bank } from "@/lib/banks"

import { inferColumnsFromContent } from "./column-inference"
import {
  StatementCheckerError,
  type BankId,
  type ColumnMapping,
  type DetectedBankLayout,
  type DetectionMethod,
  type SampleBankId,
} from "./types"

/**
 * Pure browser-side Vietnamese bank statement header & layout detector
 * (DOS/Give#528, DOS/Give#594, DOS/Give#607).
 *
 * - Identifies all 47 Vietnamese NAPAS banks from `@/lib/banks` via preamble banners,
 *   official Vietnamese names, short names, BIN codes, SWIFT/ticker aliases, and filenames.
 * - Keeps the 9 dedicated bank templates (MB Bank, Vietcombank, BIDV, ACB, Techcombank,
 *   VPBank, TPBank, VietinBank, Sacombank) highest-priority for exact header recognition.
 * - Falls back automatically to deterministic content-based mathematical column inference
 *   (`inferColumnsFromContent`) when headers are missing, abbreviated, or non-standard.
 */

const DEDICATED_BIN_TO_ID: Readonly<Record<string, SampleBankId>> = {
  "970422": "mb",
  "970436": "vcb",
  "970418": "bidv",
  "970416": "acb",
  "970407": "tcb",
  "970432": "vpbank",
  "970423": "tpbank",
  "970415": "vietinbank",
  "970403": "sacombank",
}

const DEDICATED_ID_SET = new Set<string>(Object.values(DEDICATED_BIN_TO_ID))

function bankSlugFromShortName(shortName: string): string {
  return shortName
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
}

function bankIdForCatalogBank(bank: Bank): BankId {
  return DEDICATED_BIN_TO_ID[bank.bin] ?? bankSlugFromShortName(bank.shortName)
}

function bankDisplayNameForCatalogBank(bank: Bank): string {
  if (bank.bin === "970422") return "MB Bank"
  return bank.shortName
}

export const BANK_DISPLAY_NAMES: Record<SampleBankId | "generic", string> & Record<string, string> = {
  ...Object.fromEntries(BANKS.map((bank) => [bankIdForCatalogBank(bank), bankDisplayNameForCatalogBank(bank)])),
  mb: "MB Bank",
  vcb: "Vietcombank",
  bidv: "BIDV",
  acb: "ACB",
  tcb: "Techcombank",
  vpbank: "VPBank",
  tpbank: "TPBank",
  vietinbank: "VietinBank",
  sacombank: "Sacombank",
  generic: "Chưa xác định ngân hàng",
}

type ColumnRole = keyof ColumnMapping

/**
 * Strips Vietnamese diacritics (`đ` -> `d`), lowercases, and collapses
 * separators (`/`, `_`, `-`, `:`, parentheses) into single spaces.
 */
export function normalizeHeaderText(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()[\]{}:;.,_/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Matches a header cell against a list of exact normalized phrases or split bilingual parts. */
function matchAliases(rawCell: string, aliases: readonly string[]): boolean {
  const full = normalizeHeaderText(rawCell)
  if (!full) return false
  if (aliases.includes(full)) return true

  // Handle bilingual headers like "Nợ/Debit", "Ngày giao dịch / Transaction Date", "Diễn giải (Description)".
  const parts = rawCell
    .split(/[/|()]+/)
    .map((part) => normalizeHeaderText(part))
    .filter(Boolean)

  for (const part of parts) {
    if (aliases.includes(part)) return true
  }

  // Handle VND suffix variants like "Ghi nợ (VND)", "Phát sinh có VND".
  const strippedCurrency = full
    .replace(/\b(?:vnd|d|dong)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (strippedCurrency && aliases.includes(strippedCurrency)) return true

  return false
}

const COLUMN_ALIASES: Record<ColumnRole, readonly string[]> = {
  date: [
    "ngay giao dich",
    "ngay gd",
    "ngay hieu luc",
    "ngay thuc hien",
    "ngay gia tri",
    "ngay gio giao dich",
    "ngay gio gd",
    "thoi gian",
    "thoi gian giao dich",
    "ngay chung tu",
    "ngay hach toan",
    "ngay lap",
    "transaction date",
    "transaction time",
    "execution date",
    "effective date",
    "posting date",
    "value date",
    "document date",
    "voucher date",
    "date",
    "datetime",
    "ngay",
  ],
  debit: [
    "phat sinh no",
    "ghi no",
    "so tien ghi no",
    "so tien no",
    "so tien rut",
    "so tien rut ra",
    "rut tien",
    "rut ra",
    "phat sinh rut",
    "phat sinh giam",
    "so tien giam",
    "tien ra",
    "tien rut",
    "tien chi",
    "chi",
    "no",
    "debit",
    "debit amount",
    "withdrawal",
    "outflow",
  ],
  credit: [
    "phat sinh co",
    "ghi co",
    "so tien ghi co",
    "so tien co",
    "so tien gui",
    "so tien nop",
    "so tien nop vao",
    "gui tien",
    "nop tien",
    "nop vao",
    "phat sinh nop",
    "phat sinh tang",
    "so tien tang",
    "tien vao",
    "tien nop",
    "tien thu",
    "thu",
    "co",
    "credit",
    "credit amount",
    "deposit",
    "inflow",
  ],
  amount: ["so tien", "so tien giao dich", "bien dong", "gia tri giao dich", "amount", "transaction amount"],
  balance: [
    "so du",
    "so du sau gd",
    "so du sau giao dich",
    "so du cuoi",
    "so du cuoi ngay",
    "so du cuoi giao dich",
    "so du kha dung",
    "so du tai khoan",
    "so du hien tai",
    "so du con lai",
    "balance",
    "running balance",
    "available balance",
    "account balance",
    "closing balance",
    "ending balance",
    "balance after transaction",
  ],
  ref: [
    "so but toan",
    "ma giao dich",
    "ma gd",
    "so ct",
    "so chung tu",
    "so phieu",
    "so tham chieu",
    "ma tham chieu",
    "so giao dich",
    "so hieu giao dich",
    "so lenh",
    "ma ft",
    "so ft",
    "transaction no",
    "transaction number",
    "transaction id",
    "transaction ref",
    "trans ref",
    "trans id",
    "doc no",
    "document no",
    "voucher no",
    "voucher number",
    "ref no",
    "ref id",
    "reference",
    "reference no",
    "reference number",
    "ft",
  ],
  description: [
    "noi dung",
    "noi dung giao dich",
    "noi dung chi tiet",
    "noi dung chi tiet giao dich",
    "noi dung chuyen khoan",
    "noi dung ck",
    "noi dung thanh toan",
    "dien giai",
    "dien giai chi tiet",
    "mo ta",
    "mo ta giao dich",
    "ghi chu",
    "chi tiet",
    "chi tiet giao dich",
    "description",
    "transaction description",
    "transfer description",
    "details",
    "transactions in detail",
    "transaction details",
    "payment details",
    "transaction narrative",
    "remark",
    "remarks",
    "memo",
    "narrative",
  ],
  counterpartyName: [
    "doi tac giao dich",
    "ten doi tac giao dich",
    "ten tai khoan doi ung",
    "ten tk doi ung",
    "ten doi ung",
    "don vi thu huong",
    "ten don vi thu huong",
    "nguoi thu huong",
    "ten nguoi thu huong",
    "nguoi chuyen",
    "ten nguoi chuyen",
    "ten nguoi gui",
    "nguoi gui nguoi nhan",
    "don vi chuyen nhan",
    "ten doi tac",
    "doi tac",
    "remitter",
    "remitter s account name",
    "counterparty",
    "counterparty name",
    "correspondent name",
    "offset name",
    "beneficiary",
    "beneficiary name",
    "sender name",
    "receiver name",
  ],
  counterpartyAccount: [
    "tai khoan doi ung",
    "so tai khoan doi ung",
    "tk doi ung",
    "stk doi ung",
    "so tk doi ung",
    "so tai khoan thu huong",
    "so tk thu huong",
    "tk thu huong",
    "so tai khoan nhan",
    "so tk nhan",
    "so tai khoan chuyen",
    "tk chuyen",
    "so tai khoan doi tac",
    "counterparty account",
    "correspondent account",
    "offset account",
    "remitter s account number",
    "beneficiary account",
    "sender account",
    "receiver account",
  ],
}

const ROLE_ORDER: readonly ColumnRole[] = [
  "date",
  "debit",
  "credit",
  "amount",
  "balance",
  "ref",
  "description",
  "counterpartyAccount",
  "counterpartyName",
]

function emptyMapping(): ColumnMapping {
  return {
    date: null,
    debit: null,
    credit: null,
    amount: null,
    balance: null,
    ref: null,
    description: null,
    counterpartyName: null,
    counterpartyAccount: null,
  }
}

function mapHeaderRow(row: readonly string[]): { columns: ColumnMapping; matchedCount: number } {
  const columns = emptyMapping()
  let matchedCount = 0

  for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
    const raw = row[colIdx]?.trim() ?? ""
    if (!raw) continue

    for (const role of ROLE_ORDER) {
      if (columns[role] !== null) continue
      if (matchAliases(raw, COLUMN_ALIASES[role])) {
        columns[role] = colIdx
        matchedCount += 1
        break
      }
    }
  }

  return { columns, matchedCount }
}

function isUsableHeaderMapping(columns: ColumnMapping): boolean {
  const hasMoneyColumn =
    (columns.debit !== null && columns.credit !== null) ||
    columns.credit !== null ||
    columns.debit !== null ||
    columns.amount !== null
  const hasContextColumn = columns.description !== null || columns.date !== null
  return hasMoneyColumn && hasContextColumn
}

/**
 * Dedicated header fingerprints for the 9 major Vietnamese banks.
 * Checked when standard headers are present and no overriding preamble/filename bank matched.
 */
const DEDICATED_HEADER_BOOSTS: Readonly<
  Record<SampleBankId, readonly ((normalizedHeaders: readonly string[]) => number)[]>
> = {
  mb: [
    (h) => (h.includes("phat sinh no") && h.includes("phat sinh co") ? 3 : 0),
    (h) => (h.includes("so but toan") && h.includes("tai khoan doi ung") ? 4 : 0),
    (h) => (h.some((c) => c === "noi dung giao dich" || c === "noi dung") ? 1 : 0),
  ],
  vcb: [
    (h) => (h.some((c) => c.includes("transactions in detail")) ? 5 : 0),
    (h) => (h.some((c) => c === "noi dung chi tiet") ? 3 : 0),
    (h) => (h.some((c) => c === "so ct" || c.includes("doc no")) ? 4 : 0),
    (h) =>
      h.some((c) => c === "ghi no" || c === "so tien ghi no") && h.some((c) => c === "ghi co" || c === "so tien ghi co")
        ? 2
        : 0,
  ],
  bidv: [
    (h) => (h.includes("so tien ghi no") && h.includes("so tien ghi co") ? 3 : 0),
    (h) => (h.includes("so tham chieu") ? 3 : 0),
  ],
  acb: [
    (h) => (h.includes("so tien rut") && h.includes("so tien gui") ? 4 : 0),
    (h) => (h.includes("ma giao dich") && h.includes("dien giai") ? 3 : 0),
  ],
  tcb: [
    (h) => (h.some((c) => c.includes("doi tac giao dich") || c.includes("remitter")) ? 5 : 0),
    (h) =>
      h.some((c) => c === "no debit" || c === "debit no") && h.some((c) => c === "co credit" || c === "credit co")
        ? 5
        : 0,
    (h) => (h.some((c) => c.includes("running balance")) ? 3 : 0),
  ],
  vpbank: [
    (h) =>
      h.some((c) => c === "rut ra" || c.startsWith("rut ra ")) &&
      h.some((c) => c === "nop vao" || c.startsWith("nop vao "))
        ? 3
        : 0,
    (h) =>
      h.some((c) => c.includes("noi dung chuyen khoan")) &&
      h.some(
        (c) =>
          c.includes("so du kha dung") ||
          c.includes("available balance") ||
          c.includes("ngay gia tri") ||
          c.includes("value date") ||
          c.includes("ngay thuc hien")
      )
        ? 5
        : 0,
    (h) =>
      h.some((c) => c.includes("ngay gia tri") || c.includes("ngay thuc hien")) &&
      h.some((c) => c.includes("so du kha dung") || c.includes("available balance"))
        ? 4
        : 0,
    (h) => (h.some((c) => c === "ma ft" || c.startsWith("ma ft ")) ? 4 : 0),
  ],
  tpbank: [
    (h) =>
      h.some((c) => c === "tien ra" || c.startsWith("tien ra ")) &&
      h.some((c) => c === "tien vao" || c.startsWith("tien vao "))
        ? 3
        : 0,
    (h) =>
      h.some((c) => c.includes("phat sinh giam") || c.includes("so tien giam")) &&
      h.some((c) => c.includes("phat sinh tang") || c.includes("so tien tang"))
        ? 3
        : 0,
    (h) =>
      h.some(
        (c) => c === "thoi gian giao dich" || c === "ngay gio giao dich" || c.startsWith("thoi gian giao dich ")
      ) && h.some((c) => c === "so du sau giao dich" || c === "so du sau gd" || c.startsWith("so du sau giao dich "))
        ? 4
        : 0,
  ],
  vietinbank: [
    (h) =>
      h.some((c) => c === "so tien no" || c.startsWith("so tien no ")) &&
      h.some((c) => c === "so tien co" || c.startsWith("so tien co "))
        ? 3
        : 0,
    (h) => (h.some((c) => c.includes("mo ta giao dich") || c.includes("transaction description")) ? 4 : 0),
    (h) =>
      h.some((c) => c.includes("ngan hang doi ung") || c.includes("correspondent") || c.includes("offset account"))
        ? 4
        : 0,
    (h) =>
      h.some((c) => c.includes("ngay hach toan")) &&
      h.some((c) => c.includes("so chung tu") || c.includes("so giao dich"))
        ? 3
        : 0,
  ],
  sacombank: [
    (h) =>
      h.some(
        (c) => c === "rut tien" || c.startsWith("rut tien ") || c === "so tien rut" || c.startsWith("so tien rut ")
      ) &&
      h.some(
        (c) => c === "nop tien" || c.startsWith("nop tien ") || c === "so tien nop" || c.startsWith("so tien nop ")
      )
        ? 3
        : 0,
    (h) =>
      h.some((c) => c === "chi" || c === "chi vnd" || c === "chi debit") &&
      h.some((c) => c === "thu" || c === "thu vnd" || c === "thu credit")
        ? 1
        : 0,
    (h) => (h.some((c) => c.includes("ngay chung tu")) && h.some((c) => c.includes("chi tiet giao dich")) ? 4 : 0),
    (h) => (h.some((c) => c.includes("so phieu") || c.includes("voucher no")) ? 2 : 0),
  ],
}

/**
 * Extra safe word-boundary alias patterns per NAPAS BIN (stock tickers, SWIFT codes,
 * spaced Vietnamese/English names, legacy bank brands, digital-bank brands).
 * Short 2-letter tokens (MB, AB, SB, CB, HD, etc.) are intentionally excluded to
 * prevent false-positive collisions inside ordinary Vietnamese words.
 */
const EXTRA_BANK_PATTERNS_BY_BIN: Readonly<Record<string, readonly RegExp[]>> = {
  // 9 dedicated banks
  "970436": [
    /\bvietcombank\b(?!\s*neo\b)/,
    /\bvcb\b(?!\s*neo\b)/,
    /\bngan hang tmcp ngoai thuong\b/,
    /\bjoint stock commercial bank for foreign trade\b/,
    /\bbftvvnvx\b/,
  ],
  "970415": [
    /\bvietin\s*bank\b/,
    /\bvietinbank\b/,
    /\bctg\b/,
    /\bcong thuong viet nam\b/,
    /\bindustry and trade\b/,
    /\befast\b/,
    /\bicbvvnvx\b/,
  ],
  "970418": [/\bbidv\b/, /\bdau tu va phat trien viet nam\b/, /\bbidvvnvx\b/],
  "970407": [
    /\btechcombank\b/,
    /\btcb\b/,
    /\bky thuong viet nam\b/,
    /\btruy van giao dich tai khoan\b/,
    /\bvtcbvnvx\b/,
  ],
  "970422": [
    /\bmb\s*bank\b/,
    /\bmbbank\b/,
    /\bmbb\b/,
    /\bngan hang tmcp quan doi\b/,
    /\bmilitary commercial\b/,
    /\bmscbvnvx\b/,
  ],
  "970416": [/\bacb\b/, /\bngan hang tmcp a chau\b/, /\basia commercial bank\b/, /\bascbvnvx\b/],
  "970432": [
    /\bvp\s*bank\b/,
    /\bvpbank\b/,
    /\bvpb\b/,
    /\bviet nam thinh vuong\b/,
    /\bvietnam prosperity\b/,
    /\bneobiz\b/,
    /\bcake\s+by\s+vpbank\b/,
    /\bcake\s*bank\b/,
    /\bubank\s+by\s+vpbank\b/,
    /\bvpbkvvnx\b/,
    /\bvpbkvnnx\b/,
  ],
  "970423": [
    /\btp\s*bank\b/,
    /\btpbank\b/,
    /\btpb\b/,
    /\bngan hang tmcp tien phong\b/,
    /\btien phong\s+(?:bank|commercial|joint stock)\b/,
    /\btienphongbank\b/,
    /\btpbvvnvx\b/,
  ],
  "970403": [/\bsacombank\b/, /\bstb\b/, /\bsai gon thuong tin\b/, /\bsaigon thuong tin\b/, /\bsgttvnvx\b/],

  // Remaining 38 NAPAS banks
  "970405": [
    /\bagribank\b/,
    /\bnong nghiep va phat trien nong thon\b/,
    /\bvietnam bank for agriculture\b/,
    /\bvbaavnvx\b/,
  ],
  "970437": [
    /\bhd\s*bank\b/,
    /\bhdbank\b/,
    /\bhdb\b/,
    /\bphat trien thanh pho ho chi minh\b/,
    /\bphat trien tp hcm\b/,
    /\bphat trien tphcm\b/,
    /\bhdbcvnvx\b/,
  ],
  "970441": [
    /\bvib\b/,
    /\bngan hang tmcp quoc te viet nam\b/,
    /\bvietnam international\s+(?:commercial\s+)?bank\b/,
    /\bvnibvnvx\b/,
  ],
  "970443": [/\bshb\b/, /\bsai gon ha noi\b/, /\bsaigon hanoi\b/, /\bshbavnvx\b/],
  "970431": [/\beximbank\b/, /\beib\b/, /\bxuat nhap khau viet nam\b/, /\bvietnam export import\b/, /\bebvivnvx\b/],
  "970426": [/\bmsb\b/, /\bmaritime\s*bank\b/, /\bngan hang tmcp hang hai\b/, /\bmcobvnvx\b/],
  "970448": [/\bocb\b/, /\borient\s+commercial\b/, /\bngan hang tmcp phuong dong\b/, /\borcovnvx\b/],
  "970440": [
    /\bsea\s*bank\b/,
    /\bseabank\b/,
    /\bseab\b/,
    /\bngan hang tmcp dong nam a\b/,
    /\bsoutheast asia commercial\b/,
    /\bseavvnvx\b/,
  ],
  "970449": [
    /\blp\s*bank\b/,
    /\blpbank\b/,
    /\blpb\b/,
    /\bloc phat viet nam\b/,
    /\blien\s*viet\s*post\s*bank\b/,
    /\blienvietpostbank\b/,
    /\bbuu dien lien viet\b/,
    /\blvbkvnvx\b/,
  ],
  "970454": [
    /\bbv\s*bank\b/,
    /\bbvbank\b/,
    /\bbvb\b/,
    /\bngan hang tmcp ban viet\b/,
    /\bviet\s*capital\s*bank\b/,
    /\btimo\b/,
    /\bvccbvnvx\b/,
  ],
  "970429": [
    /\bscb\b/,
    /\bngan hang tmcp sai gon\b(?!\s+(?:thuong tin|ha noi|cong thuong))/,
    /\bsaigon commercial bank\b/,
    /\bsaigon joint stock commercial bank\b/,
    /\bsaclvnvx\b/,
  ],
  "970400": [/\bsaigonbank\b/, /\bsaigon\s+bank\b/, /\bsgb\b/, /\bsai gon cong thuong\b/, /\bsbitvnvx\b/],
  "970409": [/\bbac\s*a\s*bank\b/, /\bbacabank\b/, /\bngan hang tmcp bac a\b/, /\bnasbvnvx\b/],
  "970412": [
    /\bpvcom\s*bank\b/,
    /\bpvcombank\b/,
    /\bpvb\b/,
    /\bngan hang tmcp dai chung\b/,
    /\bvietnam public joint stock\b/,
    /\bwvbkvnvx\b/,
  ],
  "970414": [/\bmbv\b/, /\bviet nam hien dai\b/, /\bmodern bank of vietnam\b/, /\bocean\s*bank\b/, /\bojbcvnvx\b/],
  "970419": [/\bncb\b/, /\bngan hang tmcp quoc dan\b/, /\bnational citizen bank\b/, /\bnvbkvnvx\b/],
  "970425": [/\babbank\b/, /\bab\s+bank\b/, /\ban\s+binh\s+bank\b/, /\bngan hang tmcp an binh\b/, /\babkbvnvx\b/],
  "970427": [/\bviet\s*a\s*bank\b/, /\bvietabank\b/, /\bngan hang tmcp viet a\b/, /\bvnabvnvx\b/],
  "970428": [/\bnam\s*a\s*bank\b/, /\bnamabank\b/, /\bngan hang tmcp nam a\b/, /\bnamavnvx\b/],
  "970430": [
    /\bpg\s*bank\b/,
    /\bpgbank\b/,
    /\bpgb\b/,
    /\bthinh vuong va phat trien\b/,
    /\bpetrolimex\s+group\s+bank\b/,
    /\bxang dau petrolimex\b/,
    /\bpgbkvnvx\b/,
  ],
  "970433": [/\bvietbank\b/, /\bviet\s+bank\b/, /\bviet nam thuong tin\b/, /\bvbb\b/, /\bvbvnvnvx\b/],
  "970438": [/\bbao\s*viet\s*bank\b/, /\bbaovietbank\b/, /\bngan hang tmcp bao viet\b/, /\bbvbnvnvx\b/],
  "970446": [/\bco\s*op\s*bank\b/, /\bcoopbank\b/, /\bngan hang hop tac xa\b/, /\bcooperative bank of vietnam\b/],
  "970452": [/\bkien\s*long\s*bank\b/, /\bkienlongbank\b/, /\bklb\b/, /\bngan hang tmcp kien long\b/, /\bklbkvnvx\b/],
  "970444": [
    /\bcbbank\b/,
    /\bcb\s+bank\b/,
    /\bvietcombank\s*neo\b/,
    /\bvcb\s*neo\b/,
    /\bngoai thuong cong nghe so\b/,
    /\bxay dung viet nam\b/,
    /\bgtbavnvx\b/,
  ],
  "970408": [/\bgp\s*bank\b/, /\bgpbank\b/, /\bgpb\b/, /\bdau khi toan cau\b/, /\bglobal petro\b/, /\bgbnkvnvx\b/],
  "970406": [/\bvikki\b/, /\bdong\s*a\s*bank\b/, /\bdongabank\b/, /\bngan hang tmcp dong a\b/, /\beacbvnvx\b/],
  "970421": [/\bvrb\b/, /\blien doanh viet nga\b/, /\bvietnam russia\b/, /\bvrbkvnvx\b/],
  "970434": [/\bindovina\s*bank\b/, /\bindovinabank\b/, /\bindovina\b/, /\bivb\b/, /\biabvvnvx\b/],
  "970424": [/\bshinhan\s*bank\b/, /\bshinhanbank\b/, /\bshinhan\b/, /\bshbv\b/, /\bshbkvnvx\b/],
  "970457": [/\bwoori\s*bank\b/, /\bwooribank\b/, /\bwoori\b/, /\bhvbkvnvx\b/],
  "970439": [/\bpublic\s*bank\b/, /\bpublicbank\b/, /\bpbvn\b/, /\bvidpvnvx\b/],
  "970442": [/\bhong\s*leong\b/, /\bhongleong\b/, /\bhlbvn\b/, /\bhlbbvnvx\b/],
  "970410": [/\bstandard\s*chartered\b/, /\bstandardchartered\b/, /\bscbvl\b/, /\bscblvnvx\b/],
  "458761": [/\bhsbc\b/, /\bhongkong and shanghai banking\b/],
  "422589": [/\bcimb\b/],
  "970458": [/\buob\b/, /\bunited overseas\b/, /\buovbvnvx\b/],
  "668888": [/\bkbank\b/, /\bk\s*bank\b/, /\bkasikornbank\b/, /\bkasikorn\b/, /\bkasivnvx\b/],
}

interface CatalogBankMatcher {
  bankId: BankId
  bankName: string
  bankBin: string
  isDedicated: boolean
  patterns: readonly RegExp[]
  headerBoosts: readonly ((normalizedHeaders: readonly string[]) => number)[]
}

function buildCatalogPatterns(bank: Bank): RegExp[] {
  const patterns: RegExp[] = []

  // Exact 6-digit NAPAS BIN match with word boundaries (never inside a longer account number).
  patterns.push(new RegExp(`\\b${escapeRegExp(bank.bin)}\\b`))

  // Extra curated patterns (aliases, tickers, SWIFT, legacy names, collision-safe regexes).
  const extras = EXTRA_BANK_PATTERNS_BY_BIN[bank.bin]
  if (extras) {
    patterns.push(...extras)
  }

  // Auto-derive normalized shortName and official Vietnamese name from BANKS catalog
  // (guarding Vietcombank against Vietcombank Neo and SCB against Sacombank/SHB/Saigonbank).
  const normShort = normalizeHeaderText(bank.shortName)
  if (normShort.length >= 3 && bank.bin !== "970436") {
    patterns.push(new RegExp(`\\b${escapeRegExp(normShort)}\\b`))
  }

  const normOfficial = normalizeHeaderText(bank.name)
  if (normOfficial.length >= 8 && bank.bin !== "970429") {
    patterns.push(new RegExp(`\\b${escapeRegExp(normOfficial)}\\b`))
  }

  return patterns
}

const CATALOG_MATCHERS: readonly CatalogBankMatcher[] = BANKS.map((bank) => {
  const bankId = bankIdForCatalogBank(bank)
  const isDedicated = DEDICATED_ID_SET.has(bankId)
  return {
    bankId,
    bankName: bankDisplayNameForCatalogBank(bank),
    bankBin: bank.bin,
    isDedicated,
    patterns: buildCatalogPatterns(bank),
    headerBoosts: isDedicated ? DEDICATED_HEADER_BOOSTS[bankId as SampleBankId] : [],
  }
})

export interface IdentifiedBank {
  bankId: BankId
  bankName: string
  bankBin: string
  isDedicated: boolean
}

function stripFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".")
  return idx > 0 ? fileName.slice(0, idx) : fileName
}

/**
 * Identifies any of the 47 Vietnamese NAPAS banks from normalized preamble text or filename.
 * Uses safe word-boundary matching so short tokens never collide inside unrelated Vietnamese words.
 */
export function identifyBankFromText(rawText: string): IdentifiedBank | null {
  const normalized = normalizeHeaderText(rawText)
  if (!normalized) return null

  // Prioritize more specific multi-word/digital sub-brand matches (e.g., CBBank / Vietcombank Neo
  // over Vietcombank) by checking all 47 matchers and breaking ties with longest matched token.
  let winner: IdentifiedBank | null = null
  let bestMatchLen = 0

  for (const matcher of CATALOG_MATCHERS) {
    for (const pattern of matcher.patterns) {
      const m = pattern.exec(normalized)
      if (!m) continue
      const matchLen = m[0].length
      if (matchLen > bestMatchLen) {
        bestMatchLen = matchLen
        winner = {
          bankId: matcher.bankId,
          bankName: matcher.bankName,
          bankBin: matcher.bankBin,
          isDedicated: matcher.isDedicated,
        }
      }
    }
  }

  return winner
}

const MAX_HEADER_SCAN_ROWS = 30

export interface DetectBankLayoutOptions {
  /** Optional filename (used as a secondary hint for 47-bank identification). */
  fileName?: string | null
}

/**
 * Detects the transaction layout and bank identity for any Vietnamese bank statement grid:
 * 1. Scans the first 30 rows for recognizable financial column headers.
 * 2. If header keyword matching fails (abbreviated, translated, or missing headers),
 *    runs deterministic content-based mathematical column inference (`inferColumnsFromContent`).
 * 3. Identifies the bank across all 47 NAPAS banks from preamble banners, filename, and
 *    the 9 dedicated bank header fingerprints.
 */
export function detectBankLayout(
  grid: readonly (readonly string[])[],
  options: DetectBankLayoutOptions = {}
): DetectedBankLayout {
  if (grid.length === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống hoặc không có dòng dữ liệu nào.")
  }

  let bestRowIndex = -1
  let bestMapping: ColumnMapping | null = null
  let bestMatchedCount = 0

  const scanLimit = Math.min(grid.length, MAX_HEADER_SCAN_ROWS)
  for (let rowIdx = 0; rowIdx < scanLimit; rowIdx += 1) {
    const row = grid[rowIdx]
    const { columns, matchedCount } = mapHeaderRow(row)
    if (!isUsableHeaderMapping(columns)) continue

    // Prefer rows with more matched financial columns (and explicit debit+credit over single amount).
    const bonus = columns.debit !== null && columns.credit !== null ? 2 : 0
    const score = matchedCount + bonus
    if (score > bestMatchedCount) {
      bestMatchedCount = score
      bestRowIndex = rowIdx
      bestMapping = columns
    }
  }

  let usedContentMath = false
  let headers: string[] = []
  let preambleEndRow = 0

  if (bestRowIndex >= 0 && bestMapping) {
    headers = grid[bestRowIndex].map((h) => h.trim())
    preambleEndRow = bestRowIndex
  } else {
    const inferred = inferColumnsFromContent(grid)
    if (!inferred) {
      throw new StatementCheckerError(
        "NO_HEADER_FOUND",
        "Không nhận diện được hàng tiêu đề hoặc cấu trúc số dư liên tục trong sao kê (cần tối thiểu cột ngày hoặc nội dung kèm cột phát sinh nợ/có hoặc số tiền). Vui lòng kiểm tra lại định dạng tệp CSV/Excel."
      )
    }
    usedContentMath = true
    bestRowIndex = inferred.headerRowIndex
    bestMapping = inferred.columns
    headers = inferred.headers
    preambleEndRow = Math.max(0, inferred.headerRowIndex + (inferred.headers.length > 0 ? 0 : 1))
  }

  const preambleText = grid
    .slice(0, preambleEndRow)
    .flatMap((row) => row)
    .map((cell) => normalizeHeaderText(cell))
    .join(" ")

  const fileNameText = options.fileName ? normalizeHeaderText(stripFileExtension(options.fileName)) : ""
  const normalizedHeaders = headers.map((cell) => normalizeHeaderText(cell))

  const preambleBank = identifyBankFromText(preambleText)
  const fileNameBank = !preambleBank && fileNameText ? identifyBankFromText(fileNameText) : null

  let winningBankId: BankId = "generic"
  let winningBankName: string = BANK_DISPLAY_NAMES.generic
  let winningBankBin: string | null = null
  let winningIsDedicated = false
  let winningScore = 0
  let identityMatched = false

  if (preambleBank) {
    winningBankId = preambleBank.bankId
    winningBankName = preambleBank.bankName
    winningBankBin = preambleBank.bankBin
    winningIsDedicated = preambleBank.isDedicated
    winningScore = 25
    identityMatched = true
  } else if (fileNameBank) {
    winningBankId = fileNameBank.bankId
    winningBankName = fileNameBank.bankName
    winningBankBin = fileNameBank.bankBin
    winningIsDedicated = fileNameBank.isDedicated
    winningScore = 15
    identityMatched = true
  } else if (!usedContentMath) {
    // Score the 9 dedicated bank header fingerprints when no explicit bank banner/filename exists.
    // Generic debit/credit column pairs alone (e.g. Thu/Chi, Tiền vào/Tiền ra, Phát sinh nợ/có)
    // must stay below the >= 6 multi-signal threshold so unlabeled tables never get misattributed.
    let hasTie = false
    for (const matcher of CATALOG_MATCHERS) {
      if (matcher.headerBoosts.length === 0) continue
      let score = 0
      for (const boost of matcher.headerBoosts) {
        score += boost(normalizedHeaders)
      }
      if (score > winningScore) {
        winningScore = score
        winningBankId = matcher.bankId
        winningBankName = matcher.bankName
        winningBankBin = matcher.bankBin
        winningIsDedicated = matcher.isDedicated
        hasTie = false
      } else if (score > 0 && score === winningScore) {
        hasTie = true
      }
    }

    // Require strong, unambiguous multi-signal header evidence (>= 6) to claim a specific bank.
    if (winningScore < 6 || hasTie) {
      winningBankId = "generic"
      winningBankName = BANK_DISPLAY_NAMES.generic
      winningBankBin = null
      winningIsDedicated = false
    }
  }

  const detectionMethod: DetectionMethod = usedContentMath
    ? "content-math"
    : winningIsDedicated
      ? "dedicated"
      : "header-generic"

  const confidence: DetectedBankLayout["confidence"] = usedContentMath
    ? identityMatched
      ? "high"
      : "medium"
    : winningBankId === "generic"
      ? "fallback"
      : identityMatched || winningScore >= 6
        ? "high"
        : "medium"

  return {
    bankId: winningBankId,
    bankName: winningBankName,
    bankBin: winningBankBin,
    detectionMethod,
    confidence,
    headerRowIndex: bestRowIndex,
    columns: bestMapping,
    headers,
  }
}
