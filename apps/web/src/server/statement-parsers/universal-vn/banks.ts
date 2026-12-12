import { BANKS } from "@/lib/banks"

/** All 47 NAPAS six-digit bank BINs supported by Give (from `@/lib/banks`). */
export const ALL_VN_BANK_BINS: readonly string[] = BANKS.map((bank) => bank.bin)

export interface BankIdentityPattern {
  bin: string
  shortName: string
  pattern: RegExp
}

/**
 * Word-boundary bank identity patterns for all 47 Vietnamese NAPAS banks,
 * matched against diacritic-folded lowercase text (via `sheet/text.ts` `label()`).
 *
 * Care is taken with negative lookaheads where one bank's legal name is a
 * prefix of another (e.g. Vietcombank vs CBBank "Vietcombank Neo", SCB vs
 * Sacombank / SHB / Saigonbank, PublicBank vs PVcomBank).
 */
export const VN_BANK_IDENTITY_PATTERNS: readonly BankIdentityPattern[] = [
  {
    bin: "970436",
    shortName: "Vietcombank",
    pattern:
      /\b(?:vietcombank(?!\s+neo)|vcb\s+digibank|vcb\s+digibiz|ngan hang tmcp ngoai thuong|ngoai thuong viet nam)\b/,
  },
  {
    bin: "970415",
    shortName: "VietinBank",
    pattern:
      /\b(?:vietinbank|vietin\s+bank|ngan hang tmcp cong thuong|cong thuong viet nam|vietnam joint stock commercial bank for industry and trade)\b/,
  },
  {
    bin: "970418",
    shortName: "BIDV",
    pattern: /\b(?:bidv|ngan hang tmcp dau tu va phat trien|dau tu va phat trien viet nam)\b/,
  },
  {
    bin: "970405",
    shortName: "Agribank",
    pattern: /\b(?:agribank|ngan hang nong nghiep va phat trien nong thon|nong nghiep va phat trien nong thon)\b/,
  },
  {
    bin: "970407",
    shortName: "Techcombank",
    pattern: /\b(?:techcombank|ngan hang tmcp ky thuong|ky thuong viet nam)\b/,
  },
  {
    bin: "970422",
    shortName: "MBBank",
    pattern: /\b(?:mbbank|mb\s+bank|ngan hang tmcp quan doi|ngan hang quan doi|military commercial joint stock bank)\b/,
  },
  {
    bin: "970416",
    shortName: "ACB",
    pattern: /\b(?:acb|acb\s+one|ngan hang tmcp a chau|asia commercial(?:\s+joint stock)?\s+bank)\b/,
  },
  {
    bin: "970432",
    shortName: "VPBank",
    pattern:
      /\b(?:vpbank|vp\s+bank|ngan hang tmcp viet nam thinh vuong|vietnam prosperity(?:\s+joint stock)?\s+commercial bank)\b/,
  },
  {
    bin: "970423",
    shortName: "TPBank",
    pattern:
      /\b(?:tpbank|tp\s+bank|tien phong(?:\s+commercial(?:\s+joint stock)?)?\s+bank|ngan hang tmcp tien phong)\b/,
  },
  {
    bin: "970403",
    shortName: "Sacombank",
    pattern:
      /\b(?:sacombank|ngan hang tmcp sai gon thuong tin|sai gon thuong tin|saigon thuong tin commercial(?:\s+joint stock)?\s+bank)\b/,
  },
  {
    bin: "970437",
    shortName: "HDBank",
    pattern:
      /\b(?:hdbank|hd\s+bank|ngan hang tmcp phat trien thanh pho ho chi minh|ngan hang tmcp phat trien tp\.?\s*hcm|ho chi minh city development(?:\s+joint stock)?\s+commercial bank)\b/,
  },
  {
    bin: "970441",
    shortName: "VIB",
    pattern:
      /\b(?:vib|ngan hang tmcp quoc te viet nam|vietnam international(?:\s+commercial)?(?:\s+joint stock)?\s+bank)\b/,
  },
  {
    bin: "970443",
    shortName: "SHB",
    pattern:
      /\b(?:shb|ngan hang tmcp sai gon\s*[-–—]?\s*ha noi|saigon\s*[-–—]?\s*hanoi commercial(?:\s+joint stock)?\s+bank)\b/,
  },
  {
    bin: "970431",
    shortName: "Eximbank",
    pattern:
      /\b(?:eximbank|ngan hang tmcp xuat nhap khau viet nam|vietnam export import commercial(?:\s+joint stock)?\s+bank)\b/,
  },
  {
    bin: "970426",
    shortName: "MSB",
    pattern: /\b(?:msb|maritime\s+bank|ngan hang tmcp hang hai)\b/,
  },
  {
    bin: "970448",
    shortName: "OCB",
    pattern: /\b(?:ocb|orient commercial(?:\s+joint stock)?\s+bank|ngan hang tmcp phuong dong)\b/,
  },
  {
    bin: "970440",
    shortName: "SeABank",
    pattern: /\b(?:seabank|sea\s+bank|southeast asia commercial(?:\s+joint stock)?\s+bank|ngan hang tmcp dong nam a)\b/,
  },
  {
    bin: "970449",
    shortName: "LPBank",
    pattern:
      /\b(?:lpbank|lp\s+bank|lienvietpostbank|lien viet post bank|ngan hang tmcp loc phat viet nam|ngan hang tmcp buu dien lien viet)\b/,
  },
  {
    bin: "970454",
    shortName: "BVBank",
    pattern: /\b(?:bvbank|bv\s+bank|ban viet bank|viet capital bank|ngan hang tmcp ban viet)\b/,
  },
  {
    bin: "970429",
    shortName: "SCB",
    pattern:
      /\b(?:scb|saigon commercial(?:\s+joint stock)?\s+bank|ngan hang tmcp sai gon(?!\s*(?:thuong tin|ha noi|cong thuong|[-–—])))\b/,
  },
  {
    bin: "970400",
    shortName: "Saigonbank",
    pattern: /\b(?:saigonbank|saigon\s+bank|ngan hang tmcp sai gon cong thuong|saigon bank for industry and trade)\b/,
  },
  {
    bin: "970409",
    shortName: "BacABank",
    pattern: /\b(?:bacabank|bac\s+a\s+bank|ngan hang tmcp bac a)\b/,
  },
  {
    bin: "970412",
    shortName: "PVcomBank",
    pattern:
      /\b(?:pvcombank|pvcom\s+bank|ngan hang tmcp dai chung viet nam|vietnam public(?:\s+joint stock)?\s+commercial bank)\b/,
  },
  {
    bin: "970414",
    shortName: "MBV",
    pattern: /\b(?:mbv|oceanbank|ocean\s+bank|ngan hang tnhh mtv viet nam hien dai)\b/,
  },
  {
    bin: "970419",
    shortName: "NCB",
    pattern: /\b(?:ncb|national citizen(?:\s+commercial)?(?:\s+joint stock)?\s+bank|ngan hang tmcp quoc dan)\b/,
  },
  {
    bin: "970425",
    shortName: "ABBANK",
    pattern: /\b(?:abbank|ab\s+bank|an binh(?:\s+commercial)?(?:\s+joint stock)?\s+bank|ngan hang tmcp an binh)\b/,
  },
  {
    bin: "970427",
    shortName: "VietABank",
    pattern: /\b(?:vietabank|viet\s+a\s+bank|ngan hang tmcp viet a)\b/,
  },
  {
    bin: "970428",
    shortName: "NamABank",
    pattern: /\b(?:namabank|nam\s+a\s+bank|ngan hang tmcp nam a)\b/,
  },
  {
    bin: "970430",
    shortName: "PGBank",
    pattern:
      /\b(?:pgbank|pg\s+bank|petrolimex group commercial(?:\s+joint stock)?\s+bank|ngan hang tmcp thinh vuong va phat trien)\b/,
  },
  {
    bin: "970433",
    shortName: "VietBank",
    pattern: /\b(?:vietbank|viet\s+bank|ngan hang tmcp viet nam thuong tin)\b/,
  },
  {
    bin: "970438",
    shortName: "BaoVietBank",
    pattern: /\b(?:baovietbank|baoviet\s+bank|bao viet bank|ngan hang tmcp bao viet)\b/,
  },
  {
    bin: "970446",
    shortName: "Co-opBank",
    pattern: /\b(?:co-?opbank|co-?op\s+bank|ngan hang hop tac xa viet nam)\b/,
  },
  {
    bin: "970452",
    shortName: "KienLongBank",
    pattern: /\b(?:kienlongbank|kien long bank|ngan hang tmcp kien long)\b/,
  },
  {
    bin: "970444",
    shortName: "CBBank",
    pattern: /\b(?:cbbank|cb\s+bank|vietcombank\s+neo|vcbneo|ngan hang tnhh mtv ngoai thuong cong nghe so)\b/,
  },
  {
    bin: "970408",
    shortName: "GPBank",
    pattern: /\b(?:gpbank|gp\s+bank|global petro(?:\s+commercial)?\s+bank|ngan hang tnhh mtv dau khi toan cau)\b/,
  },
  {
    bin: "970406",
    shortName: "Vikki",
    pattern: /\b(?:vikki\s+(?:digital\s+)?bank|ngan hang tnhh mtv so vikki|dongabank|dong\s+a\s+bank)\b/,
  },
  {
    bin: "970421",
    shortName: "VRB",
    pattern:
      /\b(?:vrb|vietnam\s*[-–—]?\s*russia(?:\s+joint venture)?\s+bank|ngan hang lien doanh viet\s*[-–—]?\s*nga)\b/,
  },
  {
    bin: "970434",
    shortName: "IndovinaBank",
    pattern: /\b(?:indovinabank|indovina\s+bank|ngan hang tnhh indovina|ivb)\b/,
  },
  {
    bin: "970424",
    shortName: "ShinhanBank",
    pattern: /\b(?:shinhanbank|shinhan\s+bank|ngan hang tnhh mtv shinhan viet nam)\b/,
  },
  {
    bin: "970457",
    shortName: "Woori",
    pattern: /\b(?:wooribank|woori\s+bank|ngan hang tnhh mtv woori viet nam)\b/,
  },
  {
    bin: "970439",
    shortName: "PublicBank",
    pattern: /\b(?:publicbank|(?<!vietnam\s)public\s+bank(?:\s+vietnam)?|ngan hang tnhh mtv public viet nam)\b/,
  },
  {
    bin: "970442",
    shortName: "HongLeong",
    pattern: /\b(?:hongleong|hong\s+leong\s+bank|ngan hang tnhh mtv hong leong viet nam)\b/,
  },
  {
    bin: "970410",
    shortName: "StandardChartered",
    pattern: /\b(?:standardchartered|standard\s+chartered|ngan hang tnhh mtv standard chartered viet nam)\b/,
  },
  {
    bin: "458761",
    shortName: "HSBC",
    pattern: /\b(?:hsbc|ngan hang tnhh mtv hsbc)\b/,
  },
  {
    bin: "422589",
    shortName: "CIMB",
    pattern: /\b(?:cimb|ngan hang tnhh mtv cimb viet nam)\b/,
  },
  {
    bin: "970458",
    shortName: "UOB",
    pattern: /\b(?:uob|united\s+overseas\s+bank|ngan hang united overseas)\b/,
  },
  {
    bin: "668888",
    shortName: "KBank",
    pattern: /\b(?:kbank|kasikornbank|ngan hang dai chung tnhh kasikornbank)\b/,
  },
]

/**
 * Returns the distinct NAPAS BINs explicitly named in diacritic-folded
 * preamble/footer text lines.
 */
export function detectBannerBankBins(foldedLines: readonly string[]): string[] {
  const matched = new Set<string>()
  for (const line of foldedLines) {
    if (line === "") continue
    for (const entry of VN_BANK_IDENTITY_PATTERNS) {
      if (entry.pattern.test(line)) matched.add(entry.bin)
    }
  }
  return [...matched]
}
