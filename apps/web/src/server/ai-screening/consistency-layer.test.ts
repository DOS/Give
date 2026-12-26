import { describe, expect, it } from "vitest"

import { SCREENING_DEMO_PRESETS } from "@/lib/ai-screening/types"

import {
  evaluateConsistencySignals,
  hasOfficialInstitutionClaimInName,
  hasOrgMarkerInAccountName,
  HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND,
  looksLikePersonalAccountName,
} from "./consistency-layer"

describe("consistency-layer", () => {
  describe("organization vs personal/mismatched bank account detection", () => {
    it("flags official institution claims paired with personal bank account names", () => {
      const institutionalOrganizers = [
        "Quỹ Từ Thiện Ánh Sáng",
        "Hội Chữ thập đỏ Tỉnh Minh Họa",
        "Ủy ban Mặt trận Tổ quốc Việt Nam",
        "Bệnh viện Nhi Đồng Minh Họa",
        "UBND Xã Bình An",
        "Trường Tiểu học Minh Họa",
        "Công ty TNHH Thiện Nguyện Xanh",
        "Tổ chức Bảo trợ Trẻ em Cộng Đồng",
      ]

      for (const organizerName of institutionalOrganizers) {
        const result = evaluateConsistencySignals({
          surface: "public",
          organizerName,
          accountName: "NGUYEN VAN MINH",
          accountNumber: "0011012345678",
          bankBin: "970436",
        })

        const signal = result.consistencySignals.find((s) => s.id === "consistency-org-personal-account-mismatch")
        expect(signal, `Expected mismatch flag for ${organizerName}`).toBeDefined()
        expect(signal?.severity).toBe("flag")
        expect(signal?.pillar).toBe("bank_account")
        expect(result.scoreDelta).toBeGreaterThanOrEqual(28)
      }
    })

    it("flags eponymous organization names paired with personal accounts AND mismatched organization accounts", () => {
      const eponymousCompany = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Công ty TNHH Nguyễn Văn An",
        accountName: "NGUYEN VAN AN",
      })
      expect(
        eponymousCompany.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(true)

      const eponymousFund = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Nguyễn Văn An",
        accountName: "NGUYEN VAN AN",
      })
      expect(eponymousFund.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        true
      )

      // Partial match with positive Vietnamese personal-name evidence ("THI" middle name, unlisted surname "KIM") MUST flag
      const partialPersonalMiddle = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Minh Tâm",
        accountName: "KIM THI MINH TAM",
      })
      expect(
        partialPersonalMiddle.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(true)
      const result = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "organization",
        organizerName: "Quỹ Ánh Sáng Việt Nam",
        accountName: "CONG TY TNHH THUONG MAI HOAN TOAN KHAC",
      })

      const signal = result.consistencySignals.find((s) => s.id === "consistency-org-account-name-mismatch")
      expect(signal).toBeDefined()
      expect(signal?.severity).toBe("flag")
      expect(signal?.pillar).toBe("bank_account")
    })

    it("flags text-only official institution claims in title or story when account holder looks personal", () => {
      const fromTitle = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Hội Chữ thập đỏ tỉnh X kêu gọi cứu trợ khẩn cấp miền Trung",
        accountName: "TRAN THI LAN",
      })
      expect(fromTitle.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(true)

      // Abbreviations containing dots (`TP.HCM`) stay in the same clause as the fundraising verb
      const withTpHcm = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Hội Chữ thập đỏ TP.HCM kêu gọi cứu trợ khẩn cấp",
        accountName: "NGUYEN VAN MINH",
      })
      expect(withTpHcm.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(true)

      const fromStory = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là đại diện Bệnh viện Nhi Đồng Minh Họa phát động quyên góp cho ca phẫu thuật tim.",
        accountName: "LE HOANG NAM",
      })
      expect(fromStory.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(true)
    })

    it("does NOT falsely flag matching diacritic-folded organization names or abbreviated legal forms", () => {
      const exactOrg = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "organization",
        organizerName: "Quỹ Minh Họa Cộng Đồng",
        organizerLegalName: "Quỹ Minh Họa Cộng Đồng",
        accountName: "QUY MINH HOA CONG DONG",
      })
      expect(
        exactOrg.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-personal-account-mismatch" || s.id === "consistency-org-account-name-mismatch"
        )
      ).toBe(false)

      const abbrevOrg = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "organization",
        organizerName: "Công ty TNHH Ánh Sáng Cộng Đồng",
        accountName: "CTY TNHH ANH SANG CONG DONG",
      })
      expect(
        abbrevOrg.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-personal-account-mismatch" || s.id === "consistency-org-account-name-mismatch"
        )
      ).toBe(false)

      // Organization without a Vietnamese legal keyword ("Room to Read") and exact-matching funds/shelters MUST NOT falsely flag
      const exactOrgPairs: Array<{ organizerName: string; accountName: string; organizerKind?: string }> = [
        { organizerName: "Room to Read", accountName: "ROOM TO READ", organizerKind: "organization" },
        { organizerName: "Quỹ Minh Tâm", accountName: "QUY MINH TAM" },
        { organizerName: "Quỹ Phạm Văn An", accountName: "QUY PHAM VAN AN" },
        { organizerName: "Mái Ấm Ánh Dương", accountName: "MAI AM ANH DUONG", organizerKind: "organization" },
        { organizerName: "Mái Ấm Ánh Dương Quận 8", accountName: "MAI AM ANH DUONG", organizerKind: "organization" },
      ]
      for (const pair of exactOrgPairs) {
        const res = evaluateConsistencySignals({
          surface: "public",
          organizerKind: pair.organizerKind,
          organizerLegalName: pair.organizerName,
          accountName: pair.accountName,
        })
        expect(
          res.consistencySignals.some(
            (s) =>
              s.id === "consistency-org-personal-account-mismatch" || s.id === "consistency-org-account-name-mismatch"
          ),
          `Exact org match should not flag: ${pair.organizerName}`
        ).toBe(false)
      }

      // Self-claim sentence with verb ("Chúng tôi là Quỹ Minh Tâm đang kêu gọi...") trims verb before comparing against exact account
      const selfClaimExactAccount = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là Quỹ Minh Tâm đang kêu gọi ủng hộ trẻ em vùng cao.",
        accountName: "QUY MINH TAM",
      })
      expect(
        selfClaimExactAccount.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-personal-account-mismatch" ||
            s.id === "consistency-org-account-partial-match" ||
            s.id === "consistency-org-account-name-mismatch"
        )
      ).toBe(false)

      // Text-only institution claim paired with an unrelated organization's account emits a warn
      const textOnlyDifferentOrg = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Hội Chữ thập đỏ tỉnh X kêu gọi cứu trợ miền Trung",
        accountName: "CONG TY TNHH ABC",
      })
      expect(
        textOnlyDifferentOrg.consistencySignals.some(
          (s) => s.id === "consistency-org-account-name-mismatch" && s.severity === "warn"
        )
      ).toBe(true)
    })

    it("avoids false positives on Vietnamese personal lookalike names, honorific quý, city Quy Nhơn, and partner/beneficiary mentions", () => {
      expect(hasOfficialInstitutionClaimInName("Quý Nguyễn")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Quy Nguyen")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Trường Giang")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Trương Thị Minh Hoa")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Hội Nguyễn")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Nguyễn Trung Tâm")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Cô Phan Thị Hoa")).toBe(false)
      expect(hasOfficialInstitutionClaimInName("Tô Chúc Linh")).toBe(false)

      // Mixed-diacritic genuine org names and standard "Uỷ ban" spelling still match
      expect(hasOfficialInstitutionClaimInName("Quy Từ Thiện Ánh Sáng")).toBe(true)
      expect(hasOfficialInstitutionClaimInName("Truong Tiểu Học Minh Họa")).toBe(true)
      expect(hasOfficialInstitutionClaimInName("Uỷ ban nhân dân xã Bình An")).toBe(true)

      // 3- and 4-word personal bank account names ending in QUY / HOI / TRUNG TAM and surname NGO remain personal
      expect(hasOrgMarkerInAccountName("NGUYEN VAN QUY")).toBe(false)
      expect(hasOrgMarkerInAccountName("NGUYEN THI NGOC QUY")).toBe(false)
      expect(hasOrgMarkerInAccountName("NGUYEN THI KIM HOI")).toBe(false)
      expect(hasOrgMarkerInAccountName("NGUYEN TRUNG TAM")).toBe(false)
      expect(hasOrgMarkerInAccountName("NGO VAN MINH")).toBe(false)
      expect(hasOrgMarkerInAccountName("TRAN THI NGO")).toBe(false)
      expect(looksLikePersonalAccountName("NGUYEN VAN QUY")).toBe(true)
      expect(looksLikePersonalAccountName("NGUYEN THI NGOC QUY")).toBe(true)
      expect(looksLikePersonalAccountName("NGUYEN TRUNG TAM")).toBe(true)
      expect(looksLikePersonalAccountName("NGO VAN MINH")).toBe(true)
      expect(looksLikePersonalAccountName("TRAN THI NGO")).toBe(true)
      expect(looksLikePersonalAccountName("QUY MINH HOA CONG DONG")).toBe(false)
      expect(hasOrgMarkerInAccountName("TRUNG TAM BAO TRO XA HOI")).toBe(true)

      // Matching text-only title org claim ("Quỹ Thanh Niên Việt kêu gọi ủng hộ") + matching bank account must NOT falsely flag
      const matchingTextOrg = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Quỹ Thanh Niên Việt kêu gọi ủng hộ vùng cao",
        accountName: "QUY THANH NIEN VIET",
      })
      expect(matchingTextOrg.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        false
      )

      // Surname NGO personal account paired with institutional title MUST flag mismatch
      const ngoSurnameMismatch = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Hội Chữ thập đỏ tỉnh X kêu gọi cứu trợ miền Trung",
        accountName: "NGO VAN MINH",
      })
      expect(
        ngoSurnameMismatch.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(true)

      // Honorific "quý mạnh thường quân" in body text must NOT trigger org mismatch
      const honorificBody = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Nguyễn Thị Lan",
        accountName: "NGUYEN THI LAN",
        campaignStory: "Em xin thay mặt quý mạnh thường quân trao quà cho bà con vùng lũ miền Trung.",
      })
      expect(honorificBody.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        false
      )

      // City title "Quy Nhơn ..." and unaccented honorific title must NOT trigger org mismatch
      const cityTitle = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Quy Nhơn chung tay giúp bé Na vượt qua ca mổ",
        accountName: "TRAN VAN BINH",
      })
      expect(cityTitle.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(false)

      const unaccentedHonorific = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Quy manh thuong quan chung tay giup be An",
        accountName: "TRAN VAN BINH",
      })
      expect(
        unaccentedHonorific.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      // Post-separator location/beneficiary in title must NOT trigger org mismatch
      const postSeparatorHospital = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Cứu bé Minh - Bệnh viện Nhi Đồng 1",
        accountName: "LE THI MAI",
      })
      expect(
        postSeparatorHospital.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      const postSeparatorSchool = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Hỗ trợ học bổng: Trường Tiểu học Bản Cao",
        accountName: "LE THI MAI",
      })
      expect(
        postSeparatorSchool.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      // 4-word personal account ending in QUY still flags when paired with genuine text-only org claim
      const fourWordPersonalMismatch = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Quỹ Trái Tim Việt kêu gọi cứu trợ miền Trung",
        accountName: "NGUYEN THI NGOC QUY",
      })
      expect(
        fourWordPersonalMismatch.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(true)

      // Same-clause hospital transfer + new subject ("Bé được chuyển đến Bệnh viện Chợ Rẫy và gia đình kêu gọi...") MUST NOT falsely flag
      const hospitalNewSubject = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Lê Thị Mai",
        accountName: "LE THI MAI",
        campaignStory: "Bé được chuyển đến Bệnh viện Chợ Rẫy và gia đình kêu gọi mọi người giúp đỡ.",
      })
      expect(
        hospitalNewSubject.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      // Cross-sentence mention ("Theo bác sĩ Bệnh viện Nhi Đồng. Gia đình kêu gọi giúp đỡ") MUST NOT falsely flag
      const crossSentence = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Lê Thị Mai",
        accountName: "LE THI MAI",
        campaignStory: "Theo bác sĩ Bệnh viện Nhi Đồng. Gia đình kêu gọi giúp đỡ chi phí phẫu thuật.",
      })
      expect(crossSentence.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        false
      )

      // Beneficiary/location-only titles starting with an institution (no fundraising verb) MUST NOT falsely flag
      const beneficiarySchoolTitle = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Lê Thị Mai",
        accountName: "LE THI MAI",
        campaignTitle: "Trường Tiểu học Bản Cao cần xây lại mái trường sau bão",
      })
      expect(
        beneficiarySchoolTitle.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      const hospitalLocationTitle = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Lê Thị Mai",
        accountName: "LE THI MAI",
        campaignTitle: "Bệnh viện Nhi Đồng: cứu bé An vượt qua cơn nguy kịch",
      })
      expect(
        hospitalLocationTitle.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)

      // Abbreviated school bank account ("TRUONG TH MINH HOA") emits at most warn (never personal-account fraud flag)
      const abbreviatedSchoolAcct = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Trường Tiểu học Minh Họa",
        accountName: "TRUONG TH MINH HOA",
      })
      expect(
        abbreviatedSchoolAcct.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)
      expect(
        abbreviatedSchoolAcct.consistencySignals.some(
          (s) => s.id === "consistency-org-account-partial-match" && s.severity === "warn"
        )
      ).toBe(true)

      // Reporting quote ("Đại diện Bệnh viện Nhi Đồng cho biết...") on an individual campaign MUST NOT falsely flag
      const hospitalQuote = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Lê Thị Mai",
        accountName: "LE THI MAI",
        campaignStory: "Đại diện Bệnh viện Nhi Đồng cho biết chi phí phẫu thuật tim của bé là 45 triệu đồng.",
      })
      expect(hospitalQuote.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        false
      )

      // Abbreviated org bank account ("HOI CTD TINH MINH HOA") emits at most warn (never personal-account fraud flag)
      const abbreviatedOrgAcct = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Hội Chữ thập đỏ Tỉnh Minh Họa",
        accountName: "HOI CTD TINH MINH HOA",
      })
      expect(
        abbreviatedOrgAcct.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)
      expect(
        abbreviatedOrgAcct.consistencySignals.some(
          (s) => s.id === "consistency-org-account-partial-match" && s.severity === "warn"
        )
      ).toBe(true)

      // Individual organizer mentioning partner UBND, beneficiary Trường Tiểu học, and Bệnh viện in story
      const individualLegit = evaluateConsistencySignals({
        surface: "public",
        organizerKind: "individual",
        organizerName: "Nguyễn Văn An",
        accountName: "NGUYEN VAN AN",
        campaignTitle: "Hỗ trợ học bổng cho học sinh Trường Tiểu học Minh Họa",
        campaignStory:
          "Chương trình cá nhân phối hợp UBND xã Minh Họa trao quà cho học sinh Trường Tiểu học Minh Họa và các em đang điều trị tại Bệnh viện Nhi Đồng.",
      })
      expect(
        individualLegit.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-personal-account-mismatch" || s.id === "consistency-org-account-name-mismatch"
        )
      ).toBe(false)

      // Long Vietnamese legal forms in self-claim text MUST skip legal-form tokens before slicing the org name
      const longLegalFormFull = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là Công ty Trách nhiệm hữu hạn Ánh Dương kêu gọi hỗ trợ học bổng.",
        accountName: "CONG TY TNHH ANH DUONG",
      })
      expect(
        longLegalFormFull.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-account-name-mismatch" || s.id === "consistency-org-personal-account-mismatch"
        )
      ).toBe(false)

      const longLegalFormMtv = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là Công ty TNHH Một thành viên Ánh Dương tổ chức quyên góp.",
        accountName: "CONG TY TNHH ANH DUONG",
      })
      expect(
        longLegalFormMtv.consistencySignals.some(
          (s) =>
            s.id === "consistency-org-account-name-mismatch" || s.id === "consistency-org-personal-account-mismatch"
        )
      ).toBe(false)

      // Generic legal-form-only self-claim does not false-flag a valid org account, but STILL flags a personal account
      const genericLegalWithOrgAcct = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là Công ty TNHH đang kêu gọi ủng hộ vùng lũ.",
        accountName: "CONG TY TNHH ANH DUONG",
      })
      expect(
        genericLegalWithOrgAcct.consistencySignals.some((s) => s.id === "consistency-org-account-name-mismatch")
      ).toBe(false)

      const genericLegalWithPersonalAcct = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chúng tôi là Công ty TNHH đang kêu gọi ủng hộ vùng lũ.",
        accountName: "NGUYEN VAN AN",
      })
      expect(
        genericLegalWithPersonalAcct.consistencySignals.some(
          (s) => s.id === "consistency-org-personal-account-mismatch"
        )
      ).toBe(true)

      // Legitimate `QUY MINH TAM` fund accounts matching `Quỹ Minh Tâm Việt` (strong_match) and
      // `Quỹ Từ thiện Minh Tâm` (partial_match) MUST NOT trigger personal-account fraud flags,
      // while personal accounts `NGUYEN VAN AN` and `KIM THI MINH TAM` STILL flag.
      const fundStrongMatch = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Minh Tâm Việt",
        accountName: "QUY MINH TAM",
      })
      expect(fundStrongMatch.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(
        false
      )
      expect(fundStrongMatch.consistencySignals.some((s) => s.id === "consistency-org-account-name-mismatch")).toBe(
        false
      )

      const fundPartialMatch = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Từ thiện Minh Tâm",
        accountName: "QUY MINH TAM",
      })
      expect(
        fundPartialMatch.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(false)
      expect(
        fundPartialMatch.consistencySignals.some(
          (s) => s.id === "consistency-org-account-partial-match" && s.severity === "warn"
        )
      ).toBe(true)

      const fundPersonalStillFlags = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Minh Tâm Việt",
        accountName: "KIM THI MINH TAM",
      })
      expect(
        fundPersonalStillFlags.consistencySignals.some((s) => s.id === "consistency-org-personal-account-mismatch")
      ).toBe(true)

      // Two distinct organizations sharing only generic head/qualifiers ("Quỹ Từ Thiện Ánh Sáng" vs "QUY TU THIEN HY VONG")
      // MUST emit mismatch flag (+28), NOT the softer abbreviation warning
      const differentFundsGenericOverlap = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ Từ Thiện Ánh Sáng",
        accountName: "QUY TU THIEN HY VONG",
      })
      expect(
        differentFundsGenericOverlap.consistencySignals.some(
          (s) => s.id === "consistency-org-account-name-mismatch" && s.severity === "flag"
        )
      ).toBe(true)
      expect(
        differentFundsGenericOverlap.consistencySignals.some((s) => s.id === "consistency-org-account-partial-match")
      ).toBe(false)
    })
  })

  describe("high-goal missing transparency essentials (exact BigInt)", () => {
    it("respects the exact 50,000,000 VND BigInt threshold without floating-point rounding", () => {
      expect(HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND).toBe(50_000_000n)

      const justBelow = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "49999999",
        campaignTitle: "Kêu gọi hỗ trợ hoàn cảnh khó khăn",
      })
      expect(justBelow.consistencySignals.some((s) => s.id === "consistency-high-goal-missing-transparency")).toBe(
        false
      )

      const atThreshold = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "50.000.000 VND",
        campaignTitle: "Kêu gọi hỗ trợ xây cầu",
      })
      const signal = atThreshold.consistencySignals.find((s) => s.id === "consistency-high-goal-missing-transparency")
      expect(signal).toBeDefined()
      expect(signal?.severity).toBe("flag")
      expect(signal?.detailVi).toContain("50.000.000 VND")
    })

    it("handles huge VND amounts beyond Number.MAX_SAFE_INTEGER with exact BigInt formatting", () => {
      const huge = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "99999999999999999",
        beneficiaryName: "Bà con vùng lũ",
        endsAt: "2026-12-31T00:00:00.000Z",
      })
      const signal = huge.consistencySignals.find((s) => s.id === "consistency-high-goal-missing-transparency")
      expect(signal).toBeDefined()
      expect(signal?.severity).toBe("flag")
      expect(signal?.detailVi).toContain("99.999.999.999.999.999 VND")
    })

    it("emits warn when only 1-2 essentials are missing at 50M and stays clean when all 4 essentials exist", () => {
      const missingOne = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "60000000",
        beneficiaryName: "50 học sinh vùng cao",
        endsAt: "2026-12-31T00:00:00.000Z",
        phone: "0903814275",
        campaignStory: "Kêu gọi mua áo ấm mùa đông cho các em nhỏ vùng cao.",
      })
      const warnSignal = missingOne.consistencySignals.find(
        (s) => s.id === "consistency-high-goal-missing-transparency"
      )
      expect(warnSignal?.severity).toBe("warn")
      expect(warnSignal?.detailVi).toContain("sao kê")

      // Everyday phrases "Từ ngày chồng mất...", "hãy đến ngay", and birth dates "Cháu sinh ngày 12/03/2018" MUST NOT count as a deadline
      const nonDeadlinePhrases = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "60000000",
        beneficiaryName: "Gia đình chị Lan",
        phone: "0903814275",
        campaignStory:
          "Cháu sinh ngày 12/03/2018. Từ ngày chồng mất, gia đình kiệt quệ, xin mọi người hãy đến ngay hỗ trợ và xem sao kê.",
      })
      const nonDeadlineSignal = nonDeadlinePhrases.consistencySignals.find(
        (s) => s.id === "consistency-high-goal-missing-transparency"
      )
      expect(nonDeadlineSignal?.severity).toBe("warn")
      expect(nonDeadlineSignal?.detailVi).toContain("thời hạn")

      // Unrelated negation ("Gia đình không có khả năng chi trả và sẽ sao kê hằng tuần") MUST still count as having a statement plan
      const unrelatedNegationWithStatement = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "60000000",
        beneficiaryName: "Bé An",
        endsAt: "2026-12-31T00:00:00.000Z",
        phone: "0903814275",
        campaignStory: "Gia đình không có khả năng chi trả và sẽ sao kê hằng tuần.",
      })
      expect(
        unrelatedNegationWithStatement.consistencySignals.some(
          (s) => s.id === "consistency-high-goal-missing-transparency"
        )
      ).toBe(false)

      // Dot-separated Vietnamese deadline dates ("Tiếp nhận đến 31.12.2026") MUST be recognized as a timeline
      const dotSeparatedDateTimeline = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "60000000",
        beneficiaryName: "50 học sinh vùng cao",
        phone: "0903814275",
        campaignStory: "Tiếp nhận đến 31.12.2026 và công khai sao kê đầy đủ.",
      })
      expect(
        dotSeparatedDateTimeline.consistencySignals.some((s) => s.id === "consistency-high-goal-missing-transparency")
      ).toBe(false)

      // Explicit statement refusals (pre-posed verbs & post-posed "sao kê: chưa có / không có / không được công khai")
      // MUST NOT count as having a statement plan (both accented & unaccented)
      const statementRefusalStories = [
        "Chúng tôi không cung cấp sao kê vì lý do cá nhân.",
        "Chung toi khong cung cap sao ke vi ly do ca nhan.",
        "Không gửi sao kê và không đăng hóa đơn công khai.",
        "Không cam kết sao kê định kỳ.",
        "Sao kê: chưa có.",
        "Sao kê không có, mong mọi người tin tưởng.",
        "Sao kê không được công khai.",
        "Sao ke chua co.",
      ]
      for (const story of statementRefusalStories) {
        const res = evaluateConsistencySignals({
          surface: "public",
          goalAmountVnd: "60000000",
          beneficiaryName: "50 học sinh vùng cao",
          endsAt: "2026-12-31T00:00:00.000Z",
          phone: "0903814275",
          campaignStory: story,
        })
        const highGoalSig = res.consistencySignals.find((s) => s.id === "consistency-high-goal-missing-transparency")
        expect(highGoalSig, `Refusal should trigger missing-statement warning: ${story}`).toBeDefined()
        expect(highGoalSig?.detailVi).toContain("sao kê")
      }

      // Medical wording "chữa bệnh có sao kê" MUST NOT be mistaken for negated "chưa"
      const medicalWithStatement = evaluateConsistencySignals({
        surface: "public",
        goalAmountVnd: "60000000",
        beneficiaryName: "Bé An",
        endsAt: "2026-12-31T00:00:00.000Z",
        phone: "0903814275",
        campaignStory: "Chi phí chữa bệnh có sao kê ngân hàng công khai hằng tuần.",
      })
      expect(
        medicalWithStatement.consistencySignals.some((s) => s.id === "consistency-high-goal-missing-transparency")
      ).toBe(false)

      // Negated statement wording ("không có sao kê" and mixed-accent "Khong có sao kê") must NOT count as having a transparency plan
      for (const negatedText of [
        "Đợt kêu gọi cá nhân nên không có sao kê hay hóa đơn công khai.",
        "Đợt kêu gọi cá nhân nên Khong có sao kê công khai.",
      ]) {
        const negatedStatement = evaluateConsistencySignals({
          surface: "public",
          goalAmountVnd: "60000000",
          beneficiaryName: "50 học sinh vùng cao",
          endsAt: "2026-12-31T00:00:00.000Z",
          phone: "0903814275",
          campaignStory: negatedText,
        })
        const negatedSignal = negatedStatement.consistencySignals.find(
          (s) => s.id === "consistency-high-goal-missing-transparency"
        )
        expect(negatedSignal?.severity).toBe("warn")
        expect(negatedSignal?.detailVi).toContain("sao kê")
      }
    })
  })

  describe("Give.vn impersonation detection", () => {
    it("flags unverified Give.vn official/sponsorship claims when campaignSlug is absent", () => {
      const accented = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "Chiến dịch chính thức trên Give.vn — cứu trợ khẩn cấp",
        campaignStory: "Đợt vận động được Give.vn bảo trợ hoàn toàn, chuyển ngay vào STK bên dưới.",
      })
      expect(accented.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      // Diacritic collisions ("cho" != "chờ", "chữa" != "chưa") MUST NOT bypass impersonation flagging
      const withCho = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Ủng hộ cho chiến dịch chính thức của Give.vn ngay hôm nay.",
      })
      expect(withCho.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      const withChuaBenh = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Quỹ chữa bệnh được Give.vn bảo trợ toàn diện.",
      })
      expect(withChuaBenh.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      // Positive additive "không chỉ" and causal reassurance "Không cần lo lắng vì..." MUST NOT bypass impersonation check
      const khongChi = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Không chỉ được Give.vn bảo trợ mà còn được nhiều nhà hảo tâm đồng hành.",
      })
      expect(khongChi.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      const causalReassurance = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Không cần lo lắng vì chiến dịch được Give.vn bảo trợ hoàn toàn.",
      })
      expect(causalReassurance.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      // Unrelated "đang chờ mổ" MUST NOT suppress Give.vn impersonation claim, even past 1000 chars without punctuation
      const unrelatedPending = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Bé đang chờ mổ chiến dịch được Give.vn bảo trợ toàn diện.",
      })
      expect(unrelatedPending.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      const longSingleClause = evaluateConsistencySignals({
        surface: "public",
        campaignStory: `${"mô tả hoàn cảnh khó khăn ".repeat(60)} chiến dịch chính thức trên Give.vn`,
      })
      expect(longSingleClause.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      // Unrelated negation ("không phải lừa đảo") MUST NOT suppress Give.vn impersonation flag (accented & unaccented)
      const notScamAccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chiến dịch không phải lừa đảo đã được Give.vn xác minh uy tín.",
      })
      expect(notScamAccented.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      const notScamUnaccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chien dich khong phai lua dao da duoc Give.vn xac minh uy tin.",
      })
      expect(notScamUnaccented.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      const longStoryImpersonatingOrg = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Đại diện Give.vn",
        campaignStory: "Nội dung rất dài. ".repeat(600),
      })
      expect(
        longStoryImpersonatingOrg.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")
      ).toBe(true)

      const unaccented = evaluateConsistencySignals({
        surface: "public",
        campaignSummary: "Chuong trinh duoc give.vn bao tro va xac minh uy tin 100%",
      })
      expect(unaccented.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)

      // Additional phrasings: "đã được xác minh trên Give.vn", "được xác minh bởi Give.vn", "chính thức trên nền tảng Give.vn"
      for (const claim of [
        "Chiến dịch đã được xác minh trên Give.vn hoàn toàn.",
        "Hồ sơ được xác minh bởi Give.vn.",
        "Đây là chương trình chính thức trên nền tảng Give.vn.",
        "Đã được nền tảng Give.vn xác minh.",
      ]) {
        const res = evaluateConsistencySignals({ surface: "public", campaignStory: claim })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim"),
          `Expected impersonation flag for: ${claim}`
        ).toBe(true)
      }
    })

    it("does NOT flag when campaign is verified on Give.vn or when Give.vn is mentioned neutrally, but STILL flags admin in_review drafts with a slug", () => {
      const verifiedSlug = evaluateConsistencySignals({
        surface: "public",
        campaignSlug: "hoc-bong-vung-cao-2026",
        organizerVerificationStatus: "verified",
        campaignTitle: "Chiến dịch chính thức trên Give.vn — Học bổng vùng cao",
      })
      expect(verifiedSlug.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(false)

      const explicitVerifiedFlag = evaluateConsistencySignals({
        surface: "admin",
        campaignSlug: "hoc-bong-vung-cao-2026",
        verifiedGiveCampaign: true,
        campaignTitle: "Chiến dịch chính thức trên Give.vn — Học bổng vùng cao",
      })
      expect(explicitVerifiedFlag.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        false
      )

      // Admin in_review campaign with slug + unverified organizer MUST STILL flag BOTH impersonation and urgency combo
      const adminInReviewDraft = evaluateConsistencySignals({
        surface: "admin",
        campaignSlug: "draft-under-review-123",
        organizerVerificationStatus: "unverified",
        campaignTitle: "Khẩn cấp! Chiến dịch được Give.vn bảo trợ",
        campaignStory: "Chuyển gấp hôm nay vào STK cá nhân để kịp ca mổ.",
      })
      expect(adminInReviewDraft.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )
      expect(
        adminInReviewDraft.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const neutralMention = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Bạn có thể đối chiếu thêm thông tin các chiến dịch thiện nguyện tại trang give.vn.",
      })
      expect(neutralMention.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(false)

      // Neutral safety advice referencing Give.vn official website/channel MUST NOT flag as impersonation
      const officialChannelAdvice = [
        "Hãy truy cập website chính thức của Give.vn để kiểm tra trước khi ủng hộ.",
        "Kiểm tra thông tin trên trang web chính thức của Give.vn hoặc kênh chính thức của Give.vn.",
        "Bạn có thể xem trên trang chính thức của Give.vn, fanpage chính thức của Give.vn hoặc ứng dụng chính thức của Give.vn.",
      ]
      for (const advice of officialChannelAdvice) {
        const res = evaluateConsistencySignals({ surface: "public", campaignStory: advice })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim"),
          `Official channel advice should NOT flag: ${advice}`
        ).toBe(false)
      }

      // Negated / pending / request disclaimers (including passive-agent "không phải do/bởi Give.vn bảo trợ/xác minh") MUST NOT flag
      const negatedDisclaimers = [
        "Lưu ý: Chiến dịch chưa được đội ngũ Give.vn xác minh, hồ sơ đang chờ Give.vn xác minh và mong Give.vn xác minh giúp.",
        "Chiến dịch này không được Give.vn bảo trợ.",
        "Hồ sơ không được Give.vn xác minh và không được Give.vn chứng nhận.",
        "Chien dich nay khong duoc Give.vn bao tro.",
        "Chiến dịch không được xác minh bởi Give.vn.",
        "Chiến dịch chưa được nền tảng Give.vn bảo trợ.",
        "Khong duoc Give.vn bảo trợ.",
        "Chiến dịch này không phải do Give.vn bảo trợ.",
        "Chien dich nay khong phai do Give.vn bao tro.",
        "Chiến dịch này không do Give.vn bảo trợ.",
        "Chien dich nay khong do Give.vn bao tro.",
        "Không có nhân viên Give.vn gọi điện yêu cầu chuyển khoản.",
        "Chiến dịch này không phải do nền tảng Give.vn bảo trợ và không phải bởi đội ngũ Give.vn xác minh.",
      ]
      for (const disclaimer of negatedDisclaimers) {
        const res = evaluateConsistencySignals({ surface: "public", campaignStory: disclaimer })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim"),
          `Disclaimer should NOT flag: ${disclaimer}`
        ).toBe(false)
      }

      // Positive controls: causal "vì do Give.vn bảo trợ" and unrelated "không có phí, được Give.vn bảo trợ" MUST still flag
      const causalReassuranceImpersonation = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Mọi người không lo vì do Give.vn bảo trợ toàn bộ chiến dịch này.",
      })
      expect(
        causalReassuranceImpersonation.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")
      ).toBe(true)

      const noFeeStillImpersonating = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chiến dịch không có phí, được Give.vn bảo trợ chính thức.",
      })
      expect(
        noFeeStillImpersonating.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")
      ).toBe(true)

      // Full/www Give.vn URLs in impersonation claims MUST still flag
      const fullUrlImpersonation = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Chiến dịch đã được xác minh trên https://give.vn/chien-dich/hoc-bong-2026.",
      })
      expect(fullUrlImpersonation.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      const wwwUrlImpersonation = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Đây là chiến dịch chính thức trên www.give.vn.",
      })
      expect(wwwUrlImpersonation.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )

      // Close impersonation phrase variants MUST also flag
      const variantClaims = [
        "Tôi là đại diện của Give.vn kêu gọi ủng hộ.",
        "Đây là đại diện chính thức của Give.vn tại địa phương.",
        "Chiến dịch đã xác minh trên Give.vn.",
        "Hồ sơ được xác minh bởi nền tảng Give.vn.",
      ]
      for (const claim of variantClaims) {
        const res = evaluateConsistencySignals({ surface: "public", campaignStory: claim })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim"),
          `Variant impersonation claim should flag: ${claim}`
        ).toBe(true)
      }

      // Mixed negated + genuine impersonation claim MUST still flag
      const mixedImpersonation = evaluateConsistencySignals({
        surface: "public",
        campaignStory:
          "Chiến dịch chưa được Give.vn xác minh ở bước đầu, nhưng hiện đã là chiến dịch chính thức trên Give.vn.",
      })
      expect(mixedImpersonation.consistencySignals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(
        true
      )
    })
  })

  describe("urgency + off-platform personal transfer + zero statement link combo", () => {
    it("flags urgent emotional pressure combined with personal account/wallet transfer and no statement link", () => {
      const risky = evaluateConsistencySignals({
        surface: "public",
        campaignTitle: "KHẨN CẤP nguy kịch trong 2 giờ!",
        campaignSummary: "Chuyển gấp hôm nay vào STK cá nhân hoặc ví MoMo để kịp ca mổ.",
      })
      const signal = risky.consistencySignals.find((s) => s.id === "consistency-urgency-personal-no-statement")
      expect(signal).toBeDefined()
      expect(signal?.severity).toBe("flag")

      // Real scam sentences containing "thiếu" or "không kịp chờ xác minh" MUST still trigger the urgency combo flag
      const withThieu = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Bé nguy kịch đang thiếu tiền mổ xin chuyển thẳng vào STK cá nhân ngay hôm nay.",
      })
      expect(withThieu.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(true)

      const withKhongKip = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp không kịp chờ xác minh xin chuyển thẳng STK cá nhân giúp bé.",
      })
      expect(withKhongKip.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(
        true
      )

      // "Nội dung chuyển tiền / chuyển khoản" (accented & unaccented) MUST NOT be misread as the refusal "đừng chuyển"
      const memoAccentedMomo = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp! Nội dung chuyển tiền qua MoMo: ung ho be An.",
      })
      expect(
        memoAccentedMomo.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const memoAccentedPersonal = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Nguy kịch trong 2 giờ! Nội dung chuyển khoản vào tài khoản cá nhân: giup be.",
      })
      expect(
        memoAccentedPersonal.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const memoUnaccentedMomo = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khan cap! Noi dung chuyen khoan qua momo: ung ho be An.",
      })
      expect(
        memoUnaccentedMomo.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      // Genuine refusals "Đừng chuyển..." / "Dung chuyen..." MUST still be recognized as refusals
      const refusalAccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp cảnh báo lừa đảo: Đừng chuyển tiền qua MoMo hay tài khoản cá nhân!",
      })
      expect(refusalAccented.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(
        false
      )

      const refusalUnaccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khan cap canh bao lua dao: Dung chuyen tien qua momo hay tai khoan ca nhan!",
      })
      expect(
        refusalUnaccented.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)

      // Explicit refusals with "chuyển" / "chuyển khoản" in the gap MUST NOT flag
      const explicitRefusalsWithChuyen = [
        "Khẩn cấp! Chúng tôi không yêu cầu chuyển tiền vào tài khoản cá nhân.",
        "Khẩn cấp! Chúng tôi không kêu gọi chuyển khoản vào tài khoản cá nhân.",
        "Khẩn cấp! Không nhận chuyển khoản vào tài khoản cá nhân hay ví MoMo.",
      ]
      for (const notice of explicitRefusalsWithChuyen) {
        const res = evaluateConsistencySignals({ surface: "public", campaignStory: notice })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement"),
          `Refusal notice should NOT flag: ${notice}`
        ).toBe(false)
      }

      // Comma-separated transfer-noun lists carry refusal across commas, while directives/new sentences reset it
      const commaListRefusal = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp! Chúng tôi không nhận tiền qua MoMo, ZaloPay, tài khoản cá nhân.",
      })
      expect(
        commaListRefusal.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)

      const commaDirectiveReset = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp! Chúng tôi không nhận qua MoMo, xin chuyển thẳng vào tài khoản cá nhân.",
      })
      expect(
        commaDirectiveReset.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const periodReset = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp! Chúng tôi không nhận qua MoMo. Hãy chuyển vào tài khoản cá nhân ngay hôm nay.",
      })
      expect(periodReset.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(
        true
      )

      // Unmarked non-Vietnamese brand/charity name ("BLUE DRAGON") without positive personal-name evidence MUST NOT flag as personal account
      const foreignBrandUrgency = evaluateConsistencySignals({
        surface: "public",
        accountName: "BLUE DRAGON",
        campaignStory: "Khẩn cấp kêu gọi chuyển khoản hỗ trợ trẻ em đường phố trong 24 giờ.",
      })
      expect(
        foreignBrandUrgency.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)

      // "không qua khỏi" / "khong qua khoi" MUST NOT be mistaken for transfer refusal "không qua"
      const withKhongQuaKhoiAccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Bé sắp không qua khỏi xin mọi người chuyển thẳng STK cá nhân ngay hôm nay.",
      })
      expect(
        withKhongQuaKhoiAccented.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const withKhongQuaKhoiUnaccented = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Be sap khong qua khoi xin moi nguoi chuyen thang STK ca nhan ngay hom nay.",
      })
      expect(
        withKhongQuaKhoiUnaccented.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      // Unrelated refusals ("không qua trung gian", "không nhận hiện vật") MUST NOT suppress urgency personal-transfer flag
      const noMiddleman = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Bé nguy kịch, không qua trung gian xin chuyển thẳng STK cá nhân giúp bé.",
      })
      expect(noMiddleman.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(
        true
      )

      const noGoods = evaluateConsistencySignals({
        surface: "public",
        campaignStory: "Khẩn cấp không nhận hiện vật chỉ chuyển thẳng STK cá nhân trong hôm nay.",
      })
      expect(noGoods.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(true)
    })

    it("does NOT allow arbitrary or unverified text-embedded URLs to suppress the urgency combo flag", () => {
      const bypassUrls = [
        "https://evil.example/sao-ke",
        "https://evil.example/?u=https://give.vn/chien-dich/fake",
        "https://docs.google.com/spreadsheets/d/fake-sheet",
        "https://give.vn/chien-dich/",
        "https://give.vn/chien-dich/bat-ky",
        "https://thiennguyen.app/login",
      ]
      for (const bypassUrl of bypassUrls) {
        const result = evaluateConsistencySignals({
          surface: "public",
          campaignTitle: "KHẨN CẤP nguy kịch trong 2 giờ!",
          campaignSummary: `Chuyển gấp hôm nay vào STK cá nhân, xem tại ${bypassUrl}`,
        })
        expect(
          result.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement"),
          `Text-embedded URL should NOT suppress urgency flag: ${bypassUrl}`
        ).toBe(true)
      }
    })

    it("does NOT trigger urgency personal-transfer combo when personal transfer is explicitly negated or directed to an organization account", () => {
      const safeUrgencyTexts = [
        "Chúng tôi tuyệt đối không nhận tiền qua tài khoản cá nhân hay ví MoMo.",
        "Đừng chuyển thẳng vào STK cá nhân của bất kỳ ai.",
        "Không chuyển trực tiếp cho cá nhân ngoài danh sách công bố.",
        "Dung chuyen thang vao STK ca nhan.",
        "Khong nhận tiền qua tài khoản cá nhân.",
        "Chuyển trực tiếp vào tài khoản của Quỹ Minh Tâm để kịp cứu trợ.",
      ]
      for (const story of safeUrgencyTexts) {
        const res = evaluateConsistencySignals({
          surface: "public",
          campaignTitle: "Cứu trợ khẩn cấp đồng bào vùng lũ",
          campaignStory: story,
        })
        expect(
          res.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement"),
          `Should NOT flag urgency personal-transfer combo for: ${story}`
        ).toBe(false)
      }

      // Organization with accountNumber ONLY (missing optional accountName) + urgent appeal MUST NOT be accused of personal account
      const orgWithoutAccountName = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Hội Chữ thập đỏ Việt Nam",
        accountNumber: "0011012345678",
        campaignStory: "Cứu trợ khẩn cấp đồng bào bão lũ, chuyển khoản ủng hộ qua số tài khoản trên.",
      })
      expect(
        orgWithoutAccountName.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)

      // Non-urgent accented "chuyện gặp" and dated "chuyển tiền ngày 05/03/2026" MUST NOT collide with "chuyển gấp" / "chuyển tiền ngay"
      const chuyenGapBenign = evaluateConsistencySignals({
        surface: "public",
        accountName: "NGUYEN VAN AN",
        accountNumber: "0011012345678",
        campaignStory: "Kể lại câu chuyện gặp bé An ở vùng cao, mọi người có thể chuyển khoản ủng hộ.",
      })
      expect(chuyenGapBenign.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(
        false
      )

      const datedTransferList = evaluateConsistencySignals({
        surface: "public",
        accountName: "LE THI MAI",
        accountNumber: "0011012345678",
        campaignStory: "Danh sách chuyển tiền ngày 05/03/2026 gửi đến gia đình các em.",
      })
      expect(
        datedTransferList.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)

      const urgentNgayTransfer = evaluateConsistencySignals({
        surface: "public",
        accountName: "LE THI MAI",
        accountNumber: "0011012345678",
        campaignStory: "Xin mọi người chuyển tiền ngay vào STK cá nhân để kịp đóng viện phí.",
      })
      expect(
        urgentNgayTransfer.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)
    })

    it("does NOT clear urgency combo on bare campaignSlug alone, and clears ONLY on server-resolved publicStatementUrl or statementFreshness", () => {
      const slugWithoutStatement = evaluateConsistencySignals({
        surface: "public",
        campaignSlug: "ho-tro-benh-nhi",
        campaignTitle: "Khẩn cấp hỗ trợ bệnh nhi nguy kịch",
        campaignStory: "Chuyển khoản hỗ trợ viện phí.",
        accountNumber: "0011012345678",
        accountName: "NGUYEN VAN AN",
      })
      expect(
        slugWithoutStatement.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(true)

      const withResolvedStatement = evaluateConsistencySignals({
        surface: "public",
        campaignSlug: "ho-tro-benh-nhi",
        publicStatementUrl: "https://give.vn/chien-dich/ho-tro-benh-nhi/sao-ke",
        campaignTitle: "Khẩn cấp hỗ trợ bệnh nhi nguy kịch",
        campaignStory: "Chuyển khoản hỗ trợ viện phí.",
        accountNumber: "0011012345678",
        accountName: "NGUYEN VAN AN",
      })
      expect(
        withResolvedStatement.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")
      ).toBe(false)
    })
  })

  describe("information completeness score & demo presets", () => {
    it("computes deterministic 0–100 completeness scores across empty, partial, and complete profiles", () => {
      const empty = evaluateConsistencySignals({ surface: "public" })
      expect(empty.completenessScore).toBe(0)
      expect(empty.providedFactsCount).toBe(0)
      expect(empty.totalFactsCount).toBe(6)
      expect(empty.missingFactsVi).toHaveLength(6)
      expect(empty.consistencySignals).toEqual([])
      expect(empty.completeness).toEqual({
        score: 0,
        providedCount: 0,
        totalCount: 6,
        missingFactsVi: empty.missingFactsVi,
        providedFactsVi: [],
      })

      const phoneOnly = evaluateConsistencySignals({ surface: "public", phone: "0903814275" })
      expect(phoneOnly.completenessScore).toBe(15)
      expect(phoneOnly.providedFactsCount).toBe(1)
      expect(phoneOnly.missingFactsVi).toHaveLength(5)

      const full = evaluateConsistencySignals({
        ...SCREENING_DEMO_PRESETS.transparent_sample.input,
        socialUrl: "https://give.vn/chien-dich/mau-minh-hoa",
        campaignSlug: "mau-minh-hoa",
      })
      expect(full.completenessScore).toBe(100)
      expect(full.providedFactsCount).toBe(6)
      expect(full.missingFactsVi).toEqual([])
      expect(full.consistencySignals).toEqual([])
      expect(full.scoreDelta).toBe(0)
    })

    it("flags the synthetic suspicious demo preset with consistency warnings and caps scoreDelta", () => {
      const suspicious = evaluateConsistencySignals(SCREENING_DEMO_PRESETS.suspicious_sample.input)
      expect(suspicious.consistencySignals.some((s) => s.id === "consistency-high-goal-missing-transparency")).toBe(
        true
      )
      expect(suspicious.consistencySignals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(true)
      expect(suspicious.scoreDelta).toBeGreaterThan(0)
      expect(suspicious.scoreDelta).toBeLessThanOrEqual(60)
    })

    it("handles oversized adversarial input safely in bounded linear time", () => {
      const hugeStory = "khẩn cấp ".repeat(10_000) + "chuyển thẳng STK cá nhân"
      const result = evaluateConsistencySignals({
        surface: "public",
        organizerName: "Quỹ ".repeat(500),
        accountName: "NGUYEN ".repeat(200),
        campaignStory: hugeStory,
      })
      expect(result.completenessScore).toBeGreaterThanOrEqual(0)
      expect(result.completenessScore).toBeLessThanOrEqual(100)
    })
  })
})
