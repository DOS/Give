import "server-only"

import { statementImportChannel } from "./statement-import/channel"
import { tingeeChannel } from "./tingee/channel"
import type { ChannelKind, PaymentChannel } from "./types"

export type {
  ChannelKind,
  InstructionAccount,
  InstructionContribution,
  NormalizedTx,
  PaymentChannel,
  PaymentInstruction,
} from "./types"
export { statementImportChannel, tingeeChannel }

/** The channels Give runs: statement_import (M1) and tingee (M2 direct bank transfer). */
export const paymentChannels: Partial<Record<ChannelKind, PaymentChannel>> = {
  statement_import: statementImportChannel,
  tingee: tingeeChannel,
}
