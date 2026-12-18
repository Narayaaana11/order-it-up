import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(fileName) {
  const filePath = resolve(process.cwd(), fileName);
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    process.env[match[1]] = value;
  }
}

// Load least-specific files first; real process environment wins over all files.
loadEnvFile(".env");
loadEnvFile(".env.production");
loadEnvFile(".env.local");
loadEnvFile(".env.production.local");

const required = {
  NEXT_PUBLIC_OIU_OPERATOR_NAME: "actual legal name of the individual or entity operating the pilot",
  NEXT_PUBLIC_OIU_OPERATOR_DESC: "accurate description of the legal operator",
  NEXT_PUBLIC_OIU_CORRESPONDENCE_ADDRESS: "valid correspondence address",
  NEXT_PUBLIC_OIU_LEGAL_EMAIL: "monitored legal/privacy email address",
  NEXT_PUBLIC_OIU_SUPPORT_EMAIL: "monitored support email address",
};

const placeholder = /(?:replace[- ]with|your[- ](name|address|email)|example\.invalid|\[insert|\[optional|todo|tbd|pending|lorem ipsum)/i;
const missing = [];

for (const [key, description] of Object.entries(required)) {
  const value = (process.env[key] || "").trim();
  const minimumLength =
    key === "NEXT_PUBLIC_OIU_CORRESPONDENCE_ADDRESS" ? 12 :
    key === "NEXT_PUBLIC_OIU_OPERATOR_DESC" ? 10 : 3;
  if (!value || value.length < minimumLength || placeholder.test(value)) {
    missing.push(`${key}: ${description}`);
  }
}

for (const key of ["NEXT_PUBLIC_OIU_LEGAL_EMAIL", "NEXT_PUBLIC_OIU_SUPPORT_EMAIL"]) {
  const value = (process.env[key] || "").trim();
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    missing.push(`${key}: must be a valid email address`);
  }
}

const isCiBuild = ["1", "true"].includes((process.env.CI || "").toLowerCase());
const isCloudflarePagesBuild = ["1", "true"].includes((process.env.CF_PAGES || "").toLowerCase());
const localPreviewOverride =
  process.env.OIU_ALLOW_INCOMPLETE_LEGAL_CONFIG === "1" &&
  !isCiBuild &&
  !isCloudflarePagesBuild;

if (missing.length) {
  if (localPreviewOverride) {
    console.warn("\n[PUBLIC READINESS] WARNING: legal operator configuration is incomplete. This override is for local preview only.\n");
    for (const item of missing) console.warn(` - ${item}`);
    process.exit(0);
  }

  console.error("\n[PUBLIC READINESS] Production build blocked. Configure the following public legal disclosures:\n");
  for (const item of missing) console.error(` - ${item}`);
  console.error("\nUse the real operator details. Do not invent a company identity or contact address.\n");
  process.exit(1);
}

console.log("[PUBLIC READINESS] Required legal operator details are present and structurally valid.");
