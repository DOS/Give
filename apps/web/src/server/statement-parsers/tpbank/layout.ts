import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a TPBank (Ngân hàng TMCP Tiên Phong, BIN 970423) TPBank eBank /
 * TPBank Biz statement export (CSV or XLSX).
 */
const TPBANK_CONFIG: BankStatementConfig = {
  bankName: "TPBank",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("tpbank"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: [
        "ngay giao dich",
        "ngay gd",
        "thoi gian",
        "thoi gian giao dich",
        "ngay gio giao dich",
        "transaction date",
        "date",
        "time",
        "ngay",
      ],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "ma giao dich",
        "so but toan",
        "so chung tu",
        "so tham chieu",
        "so gd",
        "transaction id",
        "transaction no",
        "transaction number",
        "ref",
        "ref no",
        "reference",
        "reference no",
        "reference number",
      ],
      description: [
        "noi dung",
        "noi dung giao dich",
        "dien giai",
        "mo ta",
        "description",
        "transaction description",
        "details",
        "narrative",
        "remark",
        "remarks",
      ],
      counterpartyAccount: [
        "tai khoan doi ung",
        "so tai khoan doi ung",
        "tk doi ung",
        "stk doi ung",
        "so tk doi ung",
        "tai khoan nhan",
        "tai khoan chuyen",
        "counterparty account",
        "offset account",
      ],
      counterpartyName: [
        "ten tai khoan doi ung",
        "ten doi tac",
        "doi tac",
        "nguoi chuyen",
        "nguoi nhan",
        "counterparty name",
        "beneficiary",
      ],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
      debit: ["ghi no", "phat sinh no", "so tien ghi no", "so tien no", "debit", "debit amount", "dr"],
      credit: ["ghi co", "phat sinh co", "so tien ghi co", "so tien co", "credit", "credit amount", "cr"],
      fee: ["phi", "phi giao dich", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as TpbankLayoutError }

/** Parses a TPBank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseTpbankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, TPBANK_CONFIG)
}
