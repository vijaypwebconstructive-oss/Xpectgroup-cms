import type { OverlayField } from "./contractLayout";

/**
 * Field mapping for the Contractor Services Agreement
 * (public/ContractorServicesAgreement.pdf, XG-HR-CSA-001 v1.0, 25 A4 pages).
 *
 * Coordinates are preview px (page drawn 850px wide, from the top-left),
 * measured from the PDF itself. See utils/contractLayout.ts.
 * Text sits 2–3px above each printed blank or line.
 *
 * Company-side fields (directors' signatures and dates, "Company" initials)
 * are left blank: the directors sign after the contractor.
 */

export const CONTRACT_PDF_URL = "/ContractorServicesAgreement.pdf";

// Every page except the cover has an "Initials: Company [ ] Contractor [ ]" footer
const FOOTER_PAGES = Array.from({ length: 24 }, (_, i) => i + 2); // 2–25

// Key Terms Summary table (page 3): "Initials" column is x 688–749.
// Each row's top and bottom border (y).
const KEY_TERM_ROWS: [number, number][] = [
  [270, 309], // Self-employed
  [309, 379], // Hours and pay
  [379, 433], // Time off
  [433, 487], // Illness or emergency
  [487, 541], // Breaches
  [541, 627], // Costs and deductions
  [627, 681], // Removal and suspension
  [681, 720], // Clients
  [720, 758], // Confidentiality and photos
  [758, 860], // Vetting
  [860, 898], // Ending the agreement
];

// A signature sits in a 180 x 36 box just above a signature line
const signatureAbove = (page: number, lineY: number): OverlayField => ({
  id: "employeeSignature",
  page,
  x: 330,
  y: lineY - 38,
  width: 180,
  height: 36,
});

// Text written on a signature-block line (x 324–749)
const textOnLine = (id: string, page: number, lineY: number): OverlayField => ({
  id,
  page,
  x: 330,
  baseline: lineY - 3,
  width: 415,
});

export const overlayFields: OverlayField[] = [
  // ---------- Page 1: cover ----------
  // "DATED ________________ 20____"
  { id: "contractDayMonth", page: 1, x: 340, baseline: 317, width: 178, fontSize: 15, align: "center" },
  { id: "contractYearSuffix", page: 1, x: 545, baseline: 317, width: 23, fontSize: 15, align: "center" },
  // "(2) ____________________ (Contractor)"
  { id: "employeeName", page: 1, x: 338, baseline: 490, width: 207, fontSize: 16, align: "center" },

  // ---------- Every page 2–25: Contractor initials box (x 700–749, y 1156–1176) ----------
  { id: "employeeInitials", pages: FOOTER_PAGES, x: 700, baseline: 1170, width: 49, fontSize: 11, align: "center" },

  // ---------- Page 3: Key Terms Summary ----------
  ...KEY_TERM_ROWS.map(([top, bottom]): OverlayField => ({
    id: "employeeInitials",
    page: 3,
    x: 688,
    baseline: Math.round((top + bottom) / 2 + 5),
    width: 61,
    fontSize: 13,
    align: "center",
  })),
  signatureAbove(3, 1026), // "Contractor signature"
  textOnLine("employeeDate", 3, 1063), // "Date"

  // ---------- Page 4: Parties ----------
  // "THIS AGREEMENT is dated ____________"
  { id: "contractDate", page: 4, x: 302, baseline: 119, width: 170 },
  // "(2) ______________ of ______________ / ______________ (the Contractor)"
  { id: "employeeName", page: 4, x: 162, baseline: 254, width: 215 },
  {
    id: "employeeAddress",
    page: 4,
    x: 455,
    baseline: 254,
    width: 283,
    overflow: { x: 162, baseline: 274, width: 250 },
  },

  // ---------- Page 6: clause 4.1 "£________ per hour" ----------
  { id: "hourlyRate", page: 6, x: 581, baseline: 214, width: 52, align: "center" },

  // ---------- Page 15: Execution ----------
  // Signed by the Contractor
  signatureAbove(15, 553), // Signature
  textOnLine("employeeName", 15, 606), // Full name
  textOnLine("employeeDate", 15, 659), // Date
  // Contractor's acknowledgement of Schedules 1 and 2
  signatureAbove(15, 974), // Signature
  textOnLine("employeeDate", 15, 1015), // Date

  // ---------- Page 25: Privacy Notice acknowledgement ----------
  signatureAbove(25, 239), // Signature
  textOnLine("employeeDate", 25, 280), // Date
];
