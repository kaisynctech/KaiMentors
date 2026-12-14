export const STUDENT_PROJECT_CATEGORIES = [
  { value: "trade-analysis", label: "Trade analysis" },
  { value: "strategy", label: "Strategy" },
  { value: "trading-journal", label: "Trading journal" },
  { value: "indicator-tool", label: "Indicator or tool" },
  { value: "other", label: "Other" },
] as const;

// Earlier category values, so any old project still shows a readable label.
const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  "web-app": "Web App",
  "ai-agent": "AI Agent",
  automation: "Automation",
  "mobile-app": "Mobile App",
};

/**
 * Each academy names its own categories. Clean what the mentor typed:
 * trim, collapse spaces, cap the length. Empty means "Other".
 */
export function normalizeStudentProjectCategory(value: unknown): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return text || "Other";
}

/** Suggestions for the category box: the academy's own names first, then starters. */
export function studentProjectCategorySuggestions(used: string[]): string[] {
  const names = [
    ...used.map((value) => studentProjectCategoryLabel(value)),
    ...STUDENT_PROJECT_CATEGORIES.map((category) => category.label),
  ];
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type StudentProjectCategory =
  (typeof STUDENT_PROJECT_CATEGORIES)[number]["value"];

export interface StudentProject {
  id: string;
  title: string;
  student_name: string;
  description: string | null;
  category: string;
  live_url: string | null;
  github_url: string | null;
  thumbnail_url: string | null;
  tools: string[];
  featured: boolean;
  published: boolean;
  created_at: string;
}

export function studentProjectCategoryLabel(value: string) {
  return (
    STUDENT_PROJECT_CATEGORIES.find((category) => category.value === value)
      ?.label ?? LEGACY_CATEGORY_LABELS[value] ?? value
  );
}

export function parseStudentProjectTools(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split(",")
    .map((tool) => tool.trim())
    .filter(Boolean);
}
