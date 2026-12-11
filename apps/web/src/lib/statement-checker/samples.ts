import { makeReferenceCode } from "./reconciliation-matcher"
import type { SampleBankId, SampleBankPreset } from "./types"

/**
 * 5 realistic 1-tap illustrative bank statement CSV presets (DOS/Give#528):
 * MB Bank, Vietcombank, BIDV, ACB, Techcombank.
 *
 * Strict safety invariants:
 * - Strictly fake account identifier `DEMO-93-GIVE-2026`.
 * - Zero real Vietnamese bank account numbers and zero real personal phone/CCCDs.
 * - Includes clearly synthetic placeholder phone (`0900000123`) & CCCD (`001200005678`)
 *   in sample rows so visitors immediately see automatic in-browser PII masking in action.
 * - Uses genuine checksum-valid `GV...` codes (via `makeReferenceCode`) alongside
 *   illustrative `GV-DEMO-...` codes, with 100% continuous running balances.
 */

const GV_MB_1 = makeReferenceCode("7K2M9Q")
const GV_MB_2 = makeReferenceCode("4P8N3R")
const GV_MB_3 = makeReferenceCode("9W5T6X")
const GV_VCB_1 = makeReferenceCode("3H7B5D")
const GV_VCB_2 = makeReferenceCode("6C9F2K")
const GV_BIDV_1 = makeReferenceCode("5M4J8P")
const GV_BIDV_2 = makeReferenceCode("8R3N7W")
const GV_ACB_1 = makeReferenceCode("2T6V9Y")
const GV_ACB_2 = makeReferenceCode("7D4H5M")
const GV_TCB_1 = makeReferenceCode("4X8K3P")
const GV_TCB_2 = makeReferenceCode("9B5C2N")

export const STATEMENT_SAMPLE_PRESETS: readonly SampleBankPreset[] = [
  {
    id: "mb",
    bankName: "MB Bank",
    shortLabel: "MB Bank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "01/11/2026 – 10/11/2026",
    description: "Bố cục sao kê CSV MB Bank (Phát sinh nợ / Phát sinh có / Số dư), thứ tự cũ → mới.",
    csv: [
      "NGAN HANG TMCP QUAN DOI - MB BANK (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 01/11/2026,Den ngay: 10/11/2026",
      "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
      `01/11/2026 08:15,FT2630500001,0,5.000.000,15.000.000,"${GV_MB_1} NGUYEN MINH ANH UNG HO NUOC SACH BAN MAY",19000000112233`,
      `02/11/2026 10:42,FT2630600002,0,2.000.000,17.000.000,"${GV_MB_2} TRAN HOANG NAM SDT 0900000123 UNG HO DU AN",19000000445566`,
      `04/11/2026 14:20,FT2630800003,0,1.500.000,18.500.000,"GV-DEMO-204 LE THI THU HA CCCD 001200005678 CHUC THANH CONG",19000000778899`,
      `05/11/2026 19:05,FT2630900004,0,3.000.000,21.500.000,"UNG HO NUOC SACH VUNG CAO BAN MAY",19000000223344`,
      `07/11/2026 09:30,FT2631100005,0,10.000.000,31.500.000,"${GV_MB_3} TAP THE KY THUAT DONG GOP MOC 1",19000000556677`,
      `08/11/2026 15:10,FT2631200006,12.000.000,0,19.500.000,"CHI VAT TU ONG DAN HDPE MOC 1 HOA DON CT-DEMO-01",19000000889900`,
      `10/11/2026 11:00,FT2631400007,0,500.000,20.000.000,"GV-DEMO-208 DO KHANH LINH UNG HO AN DANH",19000000334455`,
    ].join("\n"),
  },
  {
    id: "vcb",
    bankName: "Vietcombank",
    shortLabel: "Vietcombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "02/11/2026 – 12/11/2026",
    description: "Bố cục sao kê Vietcombank (Số CT / Ghi nợ / Ghi có / Nội dung chi tiết), thứ tự mới → cũ.",
    csv: [
      "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK (MINH HOA)",
      "Account No: DEMO-93-GIVE-2026,Currency: VND",
      "Ngày GD,Số CT,Ghi nợ,Ghi có,Số dư,Nội dung chi tiết",
      `12/11/2026 16:40,5219.88210,8.500.000,0,28.500.000,"CT-DEMO-02 THANH TOAN BE LOC CAT THACH ANH MOC 2"`,
      `10/11/2026 13:18,5219.77402,0,4.000.000,37.000.000,"MBVCB.998123. ${GV_VCB_2} PHAM QUOC BAO LH 0900000456 UNG HO"`,
      `08/11/2026 09:50,5219.66109,0,1.000.000,33.000.000,"CHUYEN KHOAN UNG HO NUOC SACH CHO CAC EM"`,
      `05/11/2026 11:05,5219.55012,0,20.000.000,32.000.000,"GV-DEMO-305 CONG TY NANG LUONG XANH DOI UNG CSR 1:1"`,
      `02/11/2026 08:25,5219.44201,0,2.000.000,12.000.000,"MBVCB.881204. ${GV_VCB_1} NGUYEN THI LAN UNG HO BAN MAY"`,
    ].join("\n"),
  },
  {
    id: "bidv",
    bankName: "BIDV",
    shortLabel: "BIDV",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "03/11/2026 – 14/11/2026",
    description: "Bố cục sao kê BIDV (Số tham chiếu / Số tiền ghi nợ / Số tiền ghi có / Tài khoản đối ứng).",
    csv: [
      "NGAN HANG TMCP DAU TU VA PHAT TRIEN VIET NAM - BIDV (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
      `03/11/2026 09:10,BIDV26110301,0,3.500.000,13.500.000,"${GV_BIDV_1} HOANG MINH DUC UNG HO TRAM NUOC SACH",21500000123456`,
      `06/11/2026 14:35,BIDV26110602,0,1.200.000,14.700.000,"GV-DEMO-402 VO THI MAI CCCD 001200009876 UNG HO",21500000234567`,
      `09/11/2026 18:12,BIDV26110903,0,800.000,15.500.000,"CHUYEN TIEN UNG HO BAN MAY QUEN GHI MA",21500000345678`,
      `11/11/2026 10:05,BIDV26111104,0,6.500.000,22.000.000,"${GV_BIDV_2} NHOM CUU SINH VIEN K60 SDT 0900000123",21500000456789`,
      `14/11/2026 15:45,BIDV26111405,7.000.000,0,15.000.000,"CHI VAN CHUYEN VAT TU LEN XA BAN MAY CT-DEMO-03",21500000567890`,
    ].join("\n"),
  },
  {
    id: "acb",
    bankName: "ACB",
    shortLabel: "ACB",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "04/11/2026 – 15/11/2026",
    description:
      "Bố cục sao kê ACB (Mã giao dịch / Số tiền rút / Số tiền gửi / Diễn giải) phân tách bằng dấu chấm phẩy.",
    csv: [
      "NGAN HANG TMCP A CHAU - ACB (DU LIEU MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026",
      "Ngày giao dịch;Mã giao dịch;Số tiền rút;Số tiền gửi;Số dư;Diễn giải",
      `04/11/2026 07:55;ACB26110401;0;2.500.000;7.500.000;"${GV_ACB_1} BUI THANH TUNG UNG HO NUOC SACH"`,
      `07/11/2026 12:10;ACB26110702;0;1.500.000;9.000.000;"GV-DEMO-502 NGUYEN HAI YEN DT 0900000123 UNG HO"`,
      `10/11/2026 20:02;ACB26111003;0;500.000;9.500.000;"UNG HO CONG TRINH NUOC SACH VUNG CAO"`,
      `12/11/2026 09:40;ACB26111204;0;4.500.000;14.000.000;"${GV_ACB_2} CLB THIEN NGUYEN TRE DONG GOP"`,
      `15/11/2026 16:00;ACB26111505;5.000.000;0;9.000.000;"CHI KIEM NGHIEM MAU NUOC QCVN VA LAP VOI CONG CONG"`,
    ].join("\n"),
  },
  {
    id: "tcb",
    bankName: "Techcombank",
    shortLabel: "Techcombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "05/11/2026 – 16/11/2026",
    description: "Bố cục sao kê song ngữ Techcombank Business (Nợ/Debit · Có/Credit · Số dư/Running Balance).",
    csv: [
      "TRUY VẤN GIAO DỊCH TÀI KHOẢN / TRANSACTION ENQUIRY - TECHCOMBANK (MINH HOA)",
      "Số tài khoản/Account No: DEMO-93-GIVE-2026,Từ ngày/From: 05/11/2026,Đến ngày/To: 16/11/2026",
      "Ngày giao dịch/Transaction Date,Số bút toán/Transaction No,Đối tác giao dịch/Remitter,Tài khoản đối ứng,Diễn giải/Description,Nợ/Debit,Có/Credit,Số dư/Running Balance",
      `05/11/2026 09:00,FT26309TCB01,Lê Quang Huy,19030000111222,"${GV_TCB_1} LE QUANG HUY UNG HO BAN MAY",0,4.000.000,24.000.000`,
      `08/11/2026 11:25,FT26312TCB02,Trần Minh Châu,19030000333444,"GV-DEMO-602 TRAN MINH CHAU SDT +84 900 000 123 UNG HO",0,2.000.000,26.000.000`,
      `11/11/2026 15:40,FT26315TCB03,Người ủng hộ ẩn danh,19030000555666,"CHUYEN TIEN UNG HO DU AN NUOC SACH",0,1.500.000,27.500.000`,
      `13/11/2026 10:15,FT26317TCB04,Quỹ Công đoàn Mẫu,19030000777888,"${GV_TCB_2} QUY CONG DOAN DONG GOP MOC 3",0,12.500.000,40.000.000`,
      `16/11/2026 14:30,FT26320TCB05,Đơn vị Lắp đặt Nước sạch Mẫu,19030000999000,"CHI NGHIEM THU VA BAN GIAO 6 VOI CONG CONG CT-DEMO-03",15.000.000,0,25.000.000`,
    ].join("\n"),
  },
] as const

export function getSampleBankPreset(id: SampleBankId): SampleBankPreset {
  return STATEMENT_SAMPLE_PRESETS.find((preset) => preset.id === id) ?? STATEMENT_SAMPLE_PRESETS[0]
}
