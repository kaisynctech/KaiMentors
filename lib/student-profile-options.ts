// The same choices the student made when they joined (student-registration-form).
export const PROFILE_TRADING_LEVELS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
  { value: "funded", label: "Funded Trader" },
] as const;

export const PROFILE_YEARS_TRADING = [
  { value: "less_than_1", label: "Less than 1 year" },
  { value: "1_to_3", label: "1–3 years" },
  { value: "3_to_5", label: "3–5 years" },
  { value: "5_plus", label: "5+ years" },
] as const;

export function profileOptionLabel(
  options: ReadonlyArray<{ value: string; label: string }>,
  value: string | null | undefined,
) {
  return options.find((option) => option.value === value)?.label ?? null;
}
