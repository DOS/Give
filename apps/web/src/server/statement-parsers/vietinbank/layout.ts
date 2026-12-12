import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a VietinBank (Ngân hàng TMCP Công thương Việt Nam, BIN 970415)
 * iPay / eFAST statement export (CSV or XLSX). See
 * docs/research/bank-statements.md, section 2.
 */
const VIETINBANK_CONFIG: BankStatementConfig = {
  bankName: "VietinBank",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("vietinbank"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay giao dich", "ngay gd", "ngay hach toan", "transaction date", "posting date", "ngay"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so but toan",
        "so chung tu",
        "so ct",
        "so tham chieu",
        "ma giao dich",
        "so giao dich",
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
        "noi dung giao dich",
        "dien giai",
        "noi dung",
        "noi dung chi tiet",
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
        "so tk doi ung",
        "counterparty account",
        "offset account",
      ],
      counterpartyName: [
        "ten tai khoan doi ung",
        "ten tk doi ung",
        "ten doi tac",
        "doi tac",
        "ten don vi doi ung",
        "counterparty name",
        "offset account name",
      ],
      counterpartyBank: ["ngan hang doi ung", "ten ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
      debit: ["phat sinh no", "ghi no", "so tien ghi no", "so tien no", "debit", "debit amount", "dr"],
      credit: ["phat sinh co", "ghi co", "so tien ghi co", "so tien co", "credit", "credit amount", "cr"],
      fee: ["phi", "phi giao dich", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as VietinbankLayoutError }

/** Parses a VietinBank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseVietinbankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, VIETINBANK_CONFIG)
}
