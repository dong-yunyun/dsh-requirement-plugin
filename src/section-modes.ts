/**
 * Section matching mode context (TODO 90a / user decision).
 *
 * New requirements (workflowVersion=2) use `enforced` section matching (H2–H4, numbering, no
 * substring matching, ambiguity errors). In-flight legacy requirements keep the old level-2
 * first-match behavior. Verification is synchronous, so a small module-local stack is enough to
 * scope one artifact validation call and let existing helpers (`findSection`, `parseSections`,
 * registry/UI extraction) consume the same parser without threading a mode parameter everywhere.
 */
export type SectionMode = "legacy" | "enforced";

const stack: SectionMode[] = ["legacy"];

export function getSectionMode(): SectionMode {
  return stack[stack.length - 1] ?? "legacy";
}

export function isEnforcedSections(): boolean {
  return getSectionMode() === "enforced";
}

/** Run a synchronous function under one section mode, always restoring the previous mode. */
export function withSectionMode<T>(mode: SectionMode, fn: () => T): T {
  stack.push(mode);
  try {
    return fn();
  } finally {
    stack.pop();
  }
}
