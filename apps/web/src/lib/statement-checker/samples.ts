import { makeReferenceCode } from "./reconciliation-matcher"
import type { SampleBankId, SampleBankPreset } from "./types"

/**
 * 9 realistic 1-tap illustrative bank statement CSV presets (DOS/Give#528, DOS/Give#594):
 * MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank.
 *
 * Strict safety invariants:
 * - Strictly fake account identifier `DEMO-93-GIVE-2026`.
 * - Zero real Vietnamese bank account numbers and zero real personal phone/CCCDs.
 * - Includes clearly synthetic placeholder phones (`0900000xxx`, `+84 900 000 xxx`),
 *   CCCDs (`00120000xxxx`), and account tokens in sample rows so visitors immediately
 *   see automatic in-browser Decree 13 PII masking in action.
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
const GV_VPB_1 = makeReferenceCode("3K8P4M")
const GV_VPB_2 = makeReferenceCode("6N2W9R")
const GV_TPB_1 = makeReferenceCode("5T7H3X")
const GV_TPB_2 = makeReferenceCode("8C4V6D")
const GV_VTB_1 = makeReferenceCode("2F9J7B")
const GV_VTB_2 = makeReferenceCode("7Q3M8K")
const GV_STB_1 = makeReferenceCode("4R6Y2P")
const GV_STB_2 = makeReferenceCode("9D5N4W")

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
  {
    id: "vpbank",
    bankName: "VPBank",
    shortLabel: "VPBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "06/11/2026 – 17/11/2026",
    description:
      "Bố cục sao kê VPBank NEO (Ngày thực hiện / Nội dung chuyển khoản / Rút ra / Nộp vào / Số dư khả dụng).",
    csv: [
      "NGAN HANG TMCP VIET NAM THINH VUONG - VPBANK NEO (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 06/11/2026,Den ngay: 17/11/2026,Loai tien: VND",
      "Ngày thực hiện,Mã tham chiếu,Nội dung chuyển khoản,Rút ra (VND),Nộp vào (VND),Số dư khả dụng,Tài khoản đối ứng",
      `06/11/2026 08:40,FT26310VPB01,"${GV_VPB_1} NGUYEN MINH KHOA TK 2800009988 UNG HO BUA AN VUNG CAO",0,3.000.000,13.000.000,28000000112233`,
      `09/11/2026 11:15,FT26313VPB02,"GV-DEMO-702 TRAN THU TRANG SDT 0900000789 UNG HO HOC BONG",0,1.500.000,14.500.000,28000000445566`,
      `11/11/2026 16:05,FT26315VPB03,"CHUYEN KHOAN UNG HO BUA AN CHO EM QUEN GHI MA",0,800.000,15.300.000,28000000778899`,
      `14/11/2026 09:50,FT26318VPB04,"${GV_VPB_2} NHOM KY SU MAU CCCD 001200001234 DONG GOP MOC 2",0,5.700.000,21.000.000,28000000223344`,
      `17/11/2026 14:20,FT26321VPB05,"CHI MUA GAO VA THUC PHAM TRUONG BAN MAY CT-DEMO-04",6.000.000,0,15.000.000,28000000889900`,
    ].join("\n"),
  },
  {
    id: "tpbank",
    bankName: "TPBank",
    shortLabel: "TPBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "07/11/2026 – 18/11/2026",
    description:
      "Bố cục sao kê TPBank eBank (Thời gian giao dịch / Tiền ra / Tiền vào / Số dư sau giao dịch / Đối ứng).",
    csv: [
      "NGAN HANG TMCP TIEN PHONG - TPBANK (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 07/11/2026,Den ngay: 18/11/2026,Loai tien: VND",
      "Thời gian giao dịch,Mã giao dịch,Tiền ra (VND),Tiền vào (VND),Số dư sau giao dịch,Nội dung giao dịch,Tên tài khoản đối ứng,Tài khoản đối ứng",
      `07/11/2026 09:05,TPB261107001,0,2.000.000,10.000.000,"${GV_TPB_1} PHAM GIA BAO UNG HO THIEU NHI VUNG CAO",Phạm Gia Bảo,35000000112233`,
      `09/11/2026 13:30,TPB261109002,0,1.000.000,11.000.000,"GV-DEMO-802 LE NGOC ANH SDT 0900000321 UNG HO TU SACH",Lê Ngọc Anh,35000000445566`,
      `12/11/2026 17:45,TPB261112003,0,600.000,11.600.000,"UNG HO TU SACH CHO EM KHONG GHI MA",Người ủng hộ ẩn danh,35000000778899`,
      `15/11/2026 10:20,TPB261115004,0,4.400.000,16.000.000,"${GV_TPB_2} CLB DOC SACH MAU CCCD 001200004321 DONG GOP",CLB Đọc Sách Mẫu,35000000223344`,
      `18/11/2026 15:10,TPB261118005,4.500.000,0,11.500.000,"CHI IN SACH VA KE GO THU VIEN XA BAN MAY CT-DEMO-05",Đơn vị Xuất bản Mẫu,35000000889900`,
    ].join("\n"),
  },
  {
    id: "vietinbank",
    bankName: "VietinBank",
    shortLabel: "VietinBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "08/11/2026 – 19/11/2026",
    description:
      "Bố cục sao kê VietinBank eFAST (Ngày hạch toán / Số tiền nợ / Số tiền có / Mô tả giao dịch), thứ tự mới → cũ.",
    csv: [
      "NGAN HANG TMCP CONG THUONG VIET NAM - VIETINBANK EFAST (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 08/11/2026,Den ngay: 19/11/2026,Loai tien: VND",
      "STT,Ngày hạch toán,Số chứng từ,Số tiền nợ,Số tiền có,Số dư,Mô tả giao dịch,Tài khoản đối ứng,Ngân hàng đối ứng",
      `1,19/11/2026 16:25,VTB261119005,9.000.000,0,21.000.000,"CHI LAP DAT 12 TRU DEN NANG LUONG MAT TROI CT-DEMO-06",10900000889900,VietinBank`,
      `2,16/11/2026 10:50,VTB261116004,0,8.500.000,30.000.000,"${GV_VTB_2} HOI PHU HUYNH MAU SDT 0900000654 DONG GOP",10900000223344,VietinBank`,
      `3,14/11/2026 18:10,VTB261114003,0,1.000.000,21.500.000,"CHUYEN TIEN UNG HO CHIEU SANG BAN MAY",10900000778899,Vietcombank`,
      `4,11/11/2026 13:05,VTB261111002,0,2.500.000,20.500.000,"GV-DEMO-902 BUI THI LAN CCCD 001200008765 UNG HO",10900000445566,BIDV`,
      `5,08/11/2026 08:30,VTB261108001,0,3.000.000,18.000.000,"${GV_VTB_1} DOAN VAN HUNG UNG HO DEN NANG LUONG MAT TROI",10900000112233,MB Bank`,
    ].join("\n"),
  },
  {
    id: "sacombank",
    bankName: "Sacombank",
    shortLabel: "Sacombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "09/11/2026 – 20/11/2026",
    description:
      "Bố cục sao kê Sacombank iBanking (Ngày chứng từ / Rút tiền / Nộp tiền / Số dư cuối / Chi tiết giao dịch).",
    csv: [
      "NGAN HANG TMCP SAI GON THUONG TIN - SACOMBANK (SAO KE MINH HOA)",
      "So tai khoan: DEMO-93-GIVE-2026,Tu ngay: 09/11/2026,Den ngay: 20/11/2026,Loai tien: VND",
      "Ngày chứng từ,Số chứng từ,Rút tiền (VND),Nộp tiền (VND),Số dư cuối,Chi tiết giao dịch,Tài khoản đối ứng",
      `09/11/2026 08:20,STB261109001,0,4.000.000,16.000.000,"${GV_STB_1} VU THANH BINH TK 06000000991122 UNG HO PHONG HOC VUNG CAO",06000000112233`,
      `12/11/2026 11:40,STB261112002,0,1.800.000,17.800.000,"GV-DEMO-952 DANG NGOC MAI LH +84 900 000 456 UNG HO",06000000445566`,
      `15/11/2026 19:15,STB261115003,0,700.000,18.500.000,"UNG HO SUA CHUA MAI TON DIEM TRUONG BAN MAY",06000000778899`,
      `18/11/2026 09:55,STB261118004,0,6.500.000,25.000.000,"${GV_STB_2} NHOM BAN CUU HOC SINH CCCD 001200006789 DONG GOP",06000000223344`,
      `20/11/2026 15:30,STB261120005,8.000.000,0,17.000.000,"CHI MUA TON LOP VA BAN GHE DIEM TRUONG CT-DEMO-07",06000000889900`,
    ].join("\n"),
  },
] as const

export function getSampleBankPreset(id: SampleBankId): SampleBankPreset {
  return STATEMENT_SAMPLE_PRESETS.find((preset) => preset.id === id) ?? STATEMENT_SAMPLE_PRESETS[0]
}
