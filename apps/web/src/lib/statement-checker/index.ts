import { analyzeStatementCsv } from "./core"
import { getSampleBankPreset } from "./samples"
import type { SampleBankId, StatementCheckResult } from "./types"

export * from "./core"
export * from "./pdf-table-extractor"
export * from "./samples"

/**
 * Runs the checker on one of the 9 built-in illustrative bank statement samples.
 */
export function analyzeSampleBank(bankId: SampleBankId): StatementCheckResult {
  const preset = getSampleBankPreset(bankId)
  return analyzeStatementCsv(preset.csv, {
    sourceKind: "sample",
    sourceLabel: `Sao kê mẫu ${preset.bankName} (${preset.accountLabel})`,
    fileName: null,
  })
}
