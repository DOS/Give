import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of a VPBank (Ngân hàng TMCP Việt Nam Thịnh Vượng, BIN 970432)
 * VPBank Neo / VPBank Online statement export (CSV or XLSX).
 */
const VPBANK_CONFIG: BankStatementConfig = {
  bankName: "VPBank",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("vpbank"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay giao dich", "ngay gd", "transaction date", "ngay hach toan", "posting date", "ngay"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so tham chieu",
        "ma giao dich",
        "so but toan",
        "so chung tu",
        "so gd",
        "ma tham chieu",
        "ft",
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
        "dien giai",
        "noi dung giao dich",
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
        "tai khoan thu huong",
        "so tai khoan thu huong",
        "counterparty account",
        "beneficiary account",
        "remitter account",
      ],
      counterpartyName: [
        "ten tai khoan doi ung",
        "ten doi tac",
        "doi tac",
        "ten nguoi thu huong",
        "ten nguoi chuyen",
        "counterparty name",
        "beneficiary name",
        "remitter name",
      ],
      counterpartyBank: [
        "ngan hang doi ung",
        "ngan hang doi tac",
        "ngan hang thu huong",
        "counterparty bank",
        "beneficiary bank",
      ],
      debit: ["ghi no", "phat sinh no", "so tien ghi no", "so tien no", "tien ra", "debit", "debit amount", "dr"],
      credit: ["ghi co", "phat sinh co", "so tien ghi co", "so tien co", "tien vao", "credit", "credit amount", "cr"],
      fee: ["phi", "phi giao dich", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "so du sau gd", "so du sau giao dich", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as VpbankLayoutError }

/** Parses a VPBank CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseVpbankGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, VPBANK_CONFIG)
}
