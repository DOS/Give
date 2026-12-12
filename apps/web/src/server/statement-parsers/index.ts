import "server-only"

import { acbParser } from "./acb"
import { bidvParser } from "./bidv"
import { mbBankParser } from "./mb-bank"
import { ParserRegistry } from "./registry"
import { sacombankParser } from "./sacombank"
import { tcbBusinessParser } from "./techcombank-business"
import { tpbankParser } from "./tpbank"
import { universalVnParser } from "./universal-vn"
import { vietcombankParser } from "./vietcombank"
import { vietinbankParser } from "./vietinbank"
import { vpbankParser } from "./vpbank"

export { assertSupportedFormat, PARSER_NAME, ParserRegistry } from "./registry"
export type { ParsedStatement, StatementFormat, StatementParser } from "./types"

/**
 * Production Vietnamese bank statement parsers (DOS/Give#17, DOS/Give#527,
 * DOS/Give#593, DOS/Give#609). Nine dedicated bank parsers come first so
 * `forBank(bankBin)` always prioritizes a bank's dedicated parser, followed by
 * `universal-vn` covering all 47 NAPAS banks in `@/lib/banks`.
 *
 * Every registered parser enforces exact integer bigint VND math, fail-closed
 * format/continuity checks, and Decree 13 counterparty account masking.
 */
export const statementParsers = new ParserRegistry([
  tcbBusinessParser,
  mbBankParser,
  vietcombankParser,
  bidvParser,
  acbParser,
  vpbankParser,
  tpbankParser,
  vietinbankParser,
  sacombankParser,
  universalVnParser,
])
