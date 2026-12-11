import type { Grid } from "../sheet/read"
import {
  foreignBankBanners,
  parseBankStatementGrid,
  StatementLayoutError,
  type BankStatementConfig,
} from "../sheet/table"
import type { ParsedStatement } from "../types"

/**
 * Layout of an ACB (Ngân hàng TMCP Á Châu, BIN 970416) statement export
 * (ACB ONE / ACB ONE BIZ Excel or CSV). See docs/research/bank-statements.md,
 * section 6.1:
 *
 * - Confirmed grid columns: `Ngày | Số GD | Diễn giải | Ghi nợ | Ghi có | Số dư`
 *   (plus bilingual/modern variants such as `Ngày giao dịch`, `Ngày hiệu lực`,
 *   `Mã giao dịch`, `Rút tiền`, `Gửi tiền`, `Nội dung`).
 * - Header block: `Từ ngày: dd/mm/yyyy Đến ngày: dd/mm/yyyy` and
 *   `Số dư đầu: <amount> (VND)`.
 * - Footer block: `Tổng rút ra`, `Tổng gửi vào`, and `Số dư cuối` (`(VND)`).
 */
const ACB_CONFIG: BankStatementConfig = {
  bankName: "ACB",
  hasStableRowId: false,
  hasRunningBalance: true,
  requireHeaderBalances: true,
  foreignBankPatterns: foreignBankBanners("acb"),
  columns: {
    required: ["date", "description", "debit", "credit", "balance"],
    headers: {
      date: ["ngay", "ngay giao dich", "ngay gd", "transaction date"],
      valueDate: ["ngay hieu luc", "value date"],
      ref: [
        "so gd",
        "so giao dich",
        "ma giao dich",
        "so chung tu",
        "so tham chieu",
        "transaction no",
        "transaction id",
        "ref no",
        "reference",
        "reference no",
      ],
      description: ["dien giai", "noi dung", "noi dung giao dich", "mo ta", "description", "details"],
      counterpartyAccount: ["tai khoan doi ung", "so tai khoan doi ung", "tk doi ung", "counterparty account"],
      counterpartyName: ["ten tai khoan doi ung", "ten doi tac", "doi tac", "counterparty name"],
      counterpartyBank: ["ngan hang doi ung", "ngan hang doi tac", "counterparty bank"],
      debit: ["ghi no", "rut tien", "phat sinh no", "so tien ghi no", "debit", "withdrawal", "debit amount"],
      credit: ["ghi co", "gui tien", "phat sinh co", "so tien ghi co", "credit", "deposit", "credit amount"],
      fee: ["phi", "fee", "fees"],
      vat: ["thue gtgt", "vat"],
      balance: ["so du", "balance", "running balance"],
    },
  },
}

export { StatementLayoutError as AcbLayoutError }

/** Parses an ACB CSV/XLSX grid. Throws StatementLayoutError on unrecognised or invalid input. */
export function parseAcbGrid(grid: Grid): ParsedStatement {
  return parseBankStatementGrid(grid, ACB_CONFIG)
}
