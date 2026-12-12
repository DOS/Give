import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a Sacombank (Ngân hàng TMCP Sài Gòn Thương Tín, BIN 970403)
 * Sacombank Pay / iBanking statement export (CSV or XLSX).
 */
const SACOMBANK_CONFIG: BankStatementConfig = {
  bankName: "Sacombank",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("sacombank"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay giao dich", "ngay gd", "ngay hach toan", "transaction date", "posting date", "ngay"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so chung tu",
        "so ct",
        "so tham chieu",
        "ma giao dich",
        "so but toan",
        "so gd",
        "doc no",
        "ref",
        "ref no",
        "reference",
        "reference no",
        "reference number",
        "transaction id",
        "transaction no",
        "transaction number",
      ],
      description: [
        "noi dung",
        "dien giai",
        "noi dung giao dich",
        "noi dung chi tiet",
        "mo ta",
        "description",
        "transaction description",
        "details",
        "particulars",
        "remark",
      ],
      counterpartyAccount: [
        "tai khoan doi ung",
        "so tai khoan doi ung",
        "tk doi ung",
        "stk doi ung",
        "so tk doi ung",
        "counterparty account",
        "offset account",
      ],
      counterpartyName: ["ten tai khoan doi ung", "ten doi tac", "doi tac", "counterparty name"],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
      debit: [
        "ghi no",
        "rut ra",
        "rut tien",
        "phat sinh no",
        "so tien ghi no",
        "debit",
        "withdrawal",
        "debit amount",
        "dr",
      ],
      credit: [
        "ghi co",
        "gui vao",
        "gui tien",
        "phat sinh co",
        "so tien ghi co",
        "credit",
        "deposit",
        "credit amount",
        "cr",
      ],
      fee: ["phi", "phi giao dich", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as SacombankLayoutError }

/** Parses a Sacombank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseSacombankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, SACOMBANK_CONFIG)
}
