import "server-only"

import { acbParser } from "./acb"
import { bidvParser } from "./bidv"
import { mbBankParser } from "./mb-bank"
import { ParserRegistry } from "./registry"
import { tcbBusinessParser } from "./techcombank-business"
import { vietcombankParser } from "./vietcombank"

export { assertSupportedFormat, PARSER_NAME, ParserRegistry } from "./registry"
export type { ParsedStatement, StatementFormat, StatementParser } from "./types"

/**
 * Production Vietnamese bank statement parsers (DOS/Give#17, DOS/Give#527).
 * Every registered parser enforces exact integer bigint VND math, fail-closed
 * format/continuity checks, and counterparty account masking.
 */
export const statementParsers = new ParserRegistry([
  tcbBusinessParser,
  mbBankParser,
  vietcombankParser,
  bidvParser,
  acbParser,
])
