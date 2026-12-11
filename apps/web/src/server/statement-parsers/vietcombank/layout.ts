import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a Vietcombank (Ngân hàng TMCP Ngoại thương Việt Nam, BIN 970436)
 * statement export (VCB Digibank / VCB DigiBiz CSV or XLSX). See
 * docs/research/bank-statements.md, sections 2 and 5.2.
 *
 * Vietcombank statements carry a per-transaction document/reference number
 * (`Số CT / Doc No` or `Số tham chiếu`) and do not always include a running
 * balance column. When the optional `Số dư / Balance` column is present, its
 * continuity is strictly verified as well.
 */
const VCB_CONFIG: BankStatementConfig = {
  bankName: "Vietcombank",
  hasStableRowId: true,
  hasRunningBalance: false,
  requireHeaderBalances: false,
  foreignBankPatterns: foreignBankBanners("vcb"),
  columns: {
    required: ["date", "ref", "debit", "credit", "description"],
    headers: {
      date: ["ngay gd", "ngay giao dich", "tnx date", "txn date", "transaction date", "ngay hieu luc", "ngay"],
      ref: [
        "so ct",
        "so chung tu",
        "doc no",
        "doc number",
        "so tham chieu",
        "reference",
        "reference no",
        "reference number",
        "ref no",
        "ma giao dich",
        "so but toan",
      ],
      debit: ["phat sinh no", "so tien ghi no", "ghi no", "debit", "debit amount"],
      credit: ["phat sinh co", "so tien ghi co", "ghi co", "credit", "credit amount"],
      balance: ["so du", "balance", "running balance"],
      description: [
        "noi dung chi tiet",
        "transactions in detail",
        "noi dung",
        "noi dung giao dich",
        "mo ta",
        "dien giai",
        "description",
        "details",
      ],
      counterpartyAccount: ["tai khoan doi ung", "so tai khoan doi ung", "tk doi ung", "counterparty account"],
      counterpartyName: ["ten tai khoan doi ung", "ten doi tac", "doi tac", "counterparty name"],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
    },
  },
}

export { StatementLayoutError as VietcombankLayoutError }

/** Parses a Vietcombank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseVietcombankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, VCB_CONFIG)
}
