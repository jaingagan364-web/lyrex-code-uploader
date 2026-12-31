import { isDesignatedStagingTestCallbackPhone } from "./staging-test-phone.ts";

export type NormalizedCallbackPhone =
  | { ok: true; phone: string }
  | { ok: false; reason: "invalid" | "reserved_example" };

/**
 * Normalize callback numbers to E.164.
 *
 * Unprefixed 10-digit numbers and 11-digit numbers beginning with 1 are treated
 * as US/NANP because this business serves the US market. A caller outside the
 * US must provide the complete number with an explicit +country calling code;
 * the caller's location or accent is never used to infer a country.
 */
export function normalizeCustomerPhone(
  value: unknown,
  allowDesignatedStagingTestPhone = false,
): NormalizedCallbackPhone {
  const raw = typeof value === "string"
    ? value.trim()
    : typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : "";
  if (!raw || raw.length > 40) return { ok: false, reason: "invalid" };

  const compact = raw.replace(/[().\s-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return { ok: false, reason: "invalid" };

  // Explicit international numbers must carry their country code. Keep the
  // stronger NANP validation for +1; other E.164 numbers are checked for
  // canonical length and a non-zero country-code prefix.
  if (compact.startsWith("+") && !compact.startsWith("+1")) {
    const internationalDigits = compact.slice(1);
    if (!/^[1-9]\d{7,14}$/.test(internationalDigits)) {
      return { ok: false, reason: "invalid" };
    }
    return { ok: true, phone: "+" + internationalDigits };
  }

  let nationalNumber: string;
  if (compact.startsWith("+1")) {
    nationalNumber = compact.slice(2);
  } else if (compact.length === 11 && compact.startsWith("1")) {
    nationalNumber = compact.slice(1);
  } else {
    nationalNumber = compact;
  }

  if (nationalNumber.length !== 10) return { ok: false, reason: "invalid" };

  const areaCode = nationalNumber.slice(0, 3);
  const exchangeCode = nationalNumber.slice(3, 6);
  const lineNumber = nationalNumber.slice(6);
  const isValidNanpCode = (code: string) => /^[2-9](?!11)\d{2}$/.test(code);

  if (!isValidNanpCode(areaCode) || !isValidNanpCode(exchangeCode) || areaCode === "555") {
    return { ok: false, reason: "invalid" };
  }

  // NANPA reserves 555-0100 through 555-0199 as non-working fictional numbers.
  if (exchangeCode === "555" && lineNumber >= "0100" && lineNumber <= "0199") {
    if (
      allowDesignatedStagingTestPhone &&
      nationalNumber === "2025550143" &&
      isDesignatedStagingTestCallbackPhone(value)
    ) {
      return { ok: true, phone: "+1" + nationalNumber };
    }
    return { ok: false, reason: "reserved_example" };
  }

  return { ok: true, phone: "+1" + nationalNumber };
}
