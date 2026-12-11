import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a BIDV (Ngân hàng TMCP Đầu tư và Phát triển Việt Nam, BIN 970418)
 * SmartBanking / iBank statement export (CSV or XLSX). See
 * docs/research/bank-statements.md, section 2.
 */
const BIDV_CONFIG: BankStatementConfig = {
  bankName: "BIDV",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("bidv"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay giao dich", "ngay gd", "transaction date", "ngay hach toan", "posting date", "ngay"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so chung tu",
        "so ct",
        "so tham chieu",
        "ma giao dich",
        "so but toan",
        "doc no",
        "ref",
        "ref no",
        "reference",
        "reference no",
        "reference number",
        "transaction no",
        "transaction number",
      ],
      description: [
        "noi dung giao dich",
        "noi dung",
        "noi dung chi tiet",
        "dien giai",
        "mo ta",
        "description",
        "transaction description",
        "details",
      ],
      counterpartyAccount: [
        "tai khoan doi ung",
        "so tai khoan doi ung",
        "tk doi ung",
        "stk doi ung",
        "counterparty account",
      ],
      counterpartyName: ["ten tai khoan doi ung", "ten doi tac", "doi tac", "counterparty name"],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
      debit: ["ghi no", "phat sinh no", "so tien ghi no", "debit", "debit amount", "dr"],
      credit: ["ghi co", "phat sinh co", "so tien ghi co", "credit", "credit amount", "cr"],
      fee: ["phi", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as BidvLayoutError }

/** Parses a BIDV CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseBidvGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, BIDV_CONFIG)
}
