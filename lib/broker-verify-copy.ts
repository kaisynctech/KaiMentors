export const XM_ADAPTER_KEY = "xm-mypartners-v1";

export function isXmBrokerName(name: string | null | undefined) {
  return /xm/i.test(name ?? "");
}

export function isXmAdapterKey(adapterKey: string | null | undefined) {
  return adapterKey === XM_ADAPTER_KEY || /xm/i.test(adapterKey ?? "");
}

export function affiliateMismatchMessage(isXm: boolean) {
  if (isXm) {
    return "This XM ID is not under this academy. Open your XM account with this academy's partner link, or check the number and try again.";
  }
  return "This account number is not under this academy. Check the number, or open an account with this academy's partner link.";
}

export function affiliateMismatchStatusLabel(isXm: boolean) {
  return isXm
    ? "XM ID is not under this academy"
    : "Account is not under this academy";
}

export function requiredAccountNumberMessage(isXm: boolean) {
  return isXm
    ? "Enter your XM client ID number. You cannot leave this blank."
    : "Enter your trading account number. You cannot leave this blank.";
}

export function isAffiliateMismatchReason(reason: string | null | undefined) {
  return reason === "AFFILIATE_MISMATCH";
}

// Set by /api/student/verify and verify-broker-account when the number is
// already verified for another student in the same academy.
export const DUPLICATE_BROKER_ID_REASON = "BROKER_ID_ALREADY_VERIFIED";

export function isDuplicateBrokerIdReason(reason: string | null | undefined) {
  return reason === DUPLICATE_BROKER_ID_REASON;
}

export function duplicateBrokerIdTitle(isXm: boolean) {
  return isXm
    ? "This XM ID is already linked to another account."
    : "This account number is already linked to another account.";
}

export function duplicateBrokerIdMessage(isXm: boolean) {
  const what = isXm ? "XM ID" : "account number";
  return `You can't use this ${what} because it is already linked to another account in this academy. Please give us a different ${what}: if you typed it wrong, enter the correct one and we'll check it again.`;
}

// Codes the automatic broker check stores in student_applications.status_reason.
// Mentors write free text there too, which is shown unchanged.
const REVIEW_NOTE_CODES: Record<string, (isXm: boolean) => string> = {
  AFFILIATE_MATCH: (isXm) =>
    isXm
      ? "Verified automatically: the XM account is under this academy."
      : "Verified automatically: the account is under this academy.",
  AFFILIATE_MATCH_ARCHIVED: () =>
    "Verified automatically from the academy's earlier partner records.",
  AFFILIATE_MISMATCH: (isXm) => affiliateMismatchStatusLabel(isXm),
  BROKER_ID_ALREADY_VERIFIED: (isXm) =>
    isXm
      ? "This XM account number is already verified for another student in this academy."
      : "This account number is already verified for another student in this academy.",
  ACCOUNT_ID_REQUIRED: () => "No account number was entered.",
  PROOF_RESUBMITTED: () =>
    "The student sent a new picture after you asked for more information.",
  STUDENT_REPLIED: () =>
    "The student replied to your request. Their reply is below.",
  ADAPTER_ERROR: () =>
    "The automatic broker check failed. Review this student manually.",
  ADAPTER_CONFIGURATION_INCOMPLETE: () =>
    "The academy's broker connection isn't fully set up, so the automatic check couldn't run.",
  XM_UNAUTHORIZED: () =>
    "XM rejected the academy's partner login, so the automatic check couldn't run.",
  XM_GATEWAY_UNAUTHORIZED: () =>
    "XM rejected the academy's partner login, so the automatic check couldn't run.",
  XM_TIMEOUT: () => "XM didn't respond in time, so the automatic check couldn't run.",
  XM_NETWORK_ERROR: () =>
    "XM couldn't be reached, so the automatic check couldn't run.",
  XM_BAD_REQUEST: () =>
    "XM couldn't check this account number. Check the number manually.",
};

export function reviewNoteLabel(reason: string, isXm: boolean) {
  const known = REVIEW_NOTE_CODES[reason];
  if (known) return known(isXm);
  if (/^[A-Z][A-Z0-9_]+$/.test(reason)) {
    const words = reason.toLowerCase().replace(/_/g, " ");
    return `Automatic check: ${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
  }
  return reason;
}

/**
 * A note the mentor typed, for the student to read. Automatic-check codes
 * (UPPER_SNAKE) are internal and are never shown to students.
 */
export function mentorNoteForStudent(reason: string | null | undefined) {
  const note = (reason ?? "").trim();
  if (!note || /^[A-Z][A-Z0-9_]+$/.test(note)) return null;
  return note;
}
