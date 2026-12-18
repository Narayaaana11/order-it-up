/**
 * Public legal-operator details.
 *
 * These values must identify the actual person or existing legal entity
 * operating the pilot. Do not substitute a product/brand name for the operator
 * unless that is genuinely the legal operator. Configure them in the hosting
 * environment before a production build.
 */
export const legalConfig = {
  productName: "Order It Up",
  operatorLegalName: process.env.NEXT_PUBLIC_OIU_OPERATOR_NAME?.trim() || "",
  operatorDescription: process.env.NEXT_PUBLIC_OIU_OPERATOR_DESC?.trim() || "",
  correspondenceAddress: process.env.NEXT_PUBLIC_OIU_CORRESPONDENCE_ADDRESS?.trim() || "",
  legalEmail: process.env.NEXT_PUBLIC_OIU_LEGAL_EMAIL?.trim() || "",
  supportEmail: process.env.NEXT_PUBLIC_OIU_SUPPORT_EMAIL?.trim() || "",
  phone: process.env.NEXT_PUBLIC_OIU_SUPPORT_PHONE?.trim() || "",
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

const PLACEHOLDER_VALUE = /(?:\[INSERT|\[OPTIONAL|replace[- ]with|your[- ](name|address|email)|example\.invalid|todo|tbd|pending)/i;

export function isLegalConfigComplete(): boolean {
  const requiredValues = legalPlaceholderFields.map((key) => legalConfig[key]);
  const allPresent = requiredValues.every(
    (value, index) => {
      const minimumLength = legalPlaceholderFields[index] === "correspondenceAddress"
        ? 12
        : legalPlaceholderFields[index] === "operatorDescription"
          ? 10
          : 3;
      return typeof value === "string" &&
        value.trim().length >= minimumLength &&
        !PLACEHOLDER_VALUE.test(value);
    }
  );
  const validEmails =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legalConfig.legalEmail) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legalConfig.supportEmail);
  return allPresent && validEmails && legalConfig.correspondenceAddress.length >= 12;
}
