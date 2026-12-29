import type { CategoryKind } from "@saporb/contracts";

export const DEFAULT_CATEGORIES: readonly { key: string; kind: CategoryKind; icon: string }[] = [
  { key: "food", kind: "expense", icon: "utensils" },
  { key: "transport", kind: "expense", icon: "car" },
  { key: "shopping", kind: "expense", icon: "shopping-bag" },
  { key: "bills", kind: "expense", icon: "receipt" },
  { key: "entertainment", kind: "expense", icon: "clapperboard" },
  { key: "health", kind: "expense", icon: "heart-pulse" },
  { key: "education", kind: "expense", icon: "graduation-cap" },
  { key: "subscription", kind: "expense", icon: "repeat" },
  { key: "fees", kind: "expense", icon: "landmark" },
  { key: "charity", kind: "expense", icon: "hand-heart" },
  { key: "other_expense", kind: "expense", icon: "circle-ellipsis" },
  { key: "salary", kind: "income", icon: "briefcase" },
  { key: "freelance", kind: "income", icon: "laptop" },
  { key: "gifts", kind: "income", icon: "gift" },
  { key: "other_income", kind: "income", icon: "circle-ellipsis" },
];
