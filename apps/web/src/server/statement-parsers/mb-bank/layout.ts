import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of an MB Bank (Ngân hàng TMCP Quân đội, BIN 970422) statement export
 * (BIZ MBBank Excel/CSV and personal/charity CSV/XLSX). See
 * docs/research/bank-statements.md, sections 2, 4.1 and 6.
 */
const MB_CONFIG: BankStatementConfig = {
  bankName: "MB Bank",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("mb"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay giao dich", "ngay gd", "transaction date", "ngay hach toan", "posting date", "ngay"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so but toan",
        "so chung tu",
        "so ct",
        "so tham chieu",
        "ma giao dich",
        "ref",
        "ref no",
        "reference",
        "reference no",
        "reference number",
        "doc no",
        "transaction no",
        "transaction number",
      ],
      description: [
        "noi dung",
        "noi dung giao dich",
        "noi dung chi tiet",
        "dien giai",
        "mo ta",
        "description",
        "transaction description",
        "details",
        "remark",
        "remarks",
      ],
      counterpartyAccount: [
        "tai khoan doi ung",
        "so tai khoan doi ung",
        "tk doi ung",
        "stk doi ung",
        "counterparty",
        "counterparty account",
        "offset account",
      ],
      counterpartyName: [
        "ten tai khoan doi ung",
        "ten doi tac",
        "doi tac",
        "doi tac giao dich",
        "counterparty name",
        "ten don vi doi ung",
      ],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank", "bank name"],
      debit: ["phat sinh no", "ghi no", "so tien ghi no", "so tien no", "debit", "debit amount", "dr"],
      credit: ["phat sinh co", "ghi co", "so tien ghi co", "so tien co", "credit", "credit amount", "cr"],
      fee: ["phi", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance", "balance after"],
    },
  },
}

export { StatementLayoutError as MbBankLayoutError }

/** Parses an MB Bank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseMbBankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, MB_CONFIG)
}
