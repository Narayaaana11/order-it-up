/**
 * REQUIRED BEFORE PUBLICATION
 * Replace every value below with accurate operator details.
 * Do not invent a company name, CIN, GSTIN, registered office or certification.
 * If no company has been incorporated, identify the actual individual / existing
 * legal person operating the pilot and provide a valid correspondence address.
 */
export const legalConfig = {
  productName: "Order It Up",
  operatorLegalName: process.env.NEXT_PUBLIC_OIU_OPERATOR_NAME || "Order It Up",
  operatorDescription: process.env.NEXT_PUBLIC_OIU_OPERATOR_DESC || "Restaurant Operations Platform",
  correspondenceAddress: process.env.NEXT_PUBLIC_OIU_CORRESPONDENCE_ADDRESS || "",
  legalEmail: process.env.NEXT_PUBLIC_OIU_LEGAL_EMAIL || "legal@orderitup.in",
  supportEmail: process.env.NEXT_PUBLIC_OIU_SUPPORT_EMAIL || "support@orderitup.in",
  phone: process.env.NEXT_PUBLIC_OIU_SUPPORT_PHONE || "",
  effectiveDate: "1 November 2026",
  lastUpdated: "1 November 2026",
  governingState: "Andhra Pradesh",
};

export const legalPlaceholderFields = [
  "operatorLegalName",
  "operatorDescription",
  "correspondenceAddress",
  "legalEmail",
  "supportEmail",
] as const;

export function isLegalConfigComplete() {
  return legalPlaceholderFields.every((key) => {
    const value = legalConfig[key];
    return typeof value === "string" && value.trim().length > 0 && !value.includes("[INSERT") && !value.includes("[OPTIONAL");
  });
}
