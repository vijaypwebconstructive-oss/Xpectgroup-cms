/**
 * The values written into the contract and ethics PDFs.
 *
 * Used by the preview, the "Download" button and the final submission,
 * so all three always show the same data.
 */

interface ContractDataInput {
  personalDetails?: { name?: string; address?: string } | null;
  invitation?: {
    salaryAmount?: number | string;
    salaryType?: string;
    senderName?: string;
    senderDesignation?: string;
  } | null;
  employeeSignature?: string | null;
  date?: Date;
}

/** "Jane Mary Smith" → "JMS" */
export const getInitials = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase())
    .join("");

const formatAmount = (amount: number | string | undefined) => {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};

export function buildContractData({
  personalDetails,
  invitation,
  employeeSignature,
  date = new Date(),
}: ContractDataInput) {
  const name = personalDetails?.name?.trim() || "";

  // UK format, whatever the browser language is
  const shortDate = date.toLocaleDateString("en-GB"); // 24/12/2026
  const dayMonth = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  }); // 24 December
  const longDate = `${dayMonth} ${date.getFullYear()}`; // 24 December 2026

  return {
    // ---- Contractor ----
    employeeName: name,
    employeeInitials: getInitials(name),
    employeeAddress: personalDetails?.address?.trim() || "",
    employeeSignature: employeeSignature || null,
    employeeDate: shortDate,

    // ---- Agreement date ----
    // Cover page: "DATED <dayMonth> 20<yearSuffix>"
    contractDayMonth: dayMonth,
    contractYearSuffix: String(date.getFullYear()).slice(-2),
    // Page 4: "THIS AGREEMENT is dated <longDate>"
    contractDate: longDate,

    // ---- Fees (clause 4.1: "£____ per hour") ----
    // Only filled for hourly invitations, because the clause says "per hour"
    hourlyRate:
      invitation?.salaryType === "Hourly"
        ? formatAmount(invitation?.salaryAmount)
        : "",

    // ---- Company (used by the Employee Ethics document) ----
    Ownername: invitation?.senderName || "",
    designation: invitation?.senderDesignation || "",
    ownerDate: shortDate,
    ownerSignature: null,
  };
}

export type ContractData = ReturnType<typeof buildContractData>;
