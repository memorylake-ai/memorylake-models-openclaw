import { styleText } from "node:util";
import { SIGNUP_URL, SUPPORT_EMAIL } from "./constants.js";

/**
 * Build the signup note text for new users.
 * withColors: true  → ANSI highlights for URL, email, "invitation code"
 * withColors: false → plain text (safe fallback)
 */
export function buildSignupNoteText(withColors: boolean): string {
  const url = withColors
    ? styleText(["cyan", "underline"], SIGNUP_URL)
    : SIGNUP_URL;
  const email = withColors
    ? styleText("cyan", SUPPORT_EMAIL)
    : SUPPORT_EMAIL;
  const invitationCode = withColors
    ? styleText("bold", "invitation code")
    : "invitation code";

  return [
    "Visit the link below to create your account and obtain an API key:",
    url,
    "",
    `An ${invitationCode} is currently required to use Memorylake.ai.`,
    `If you need one, please contact: ${email}`,
    "",
    "Once you have your API key, enter it in the next step.",
  ].join("\n");
}

/** Build select options for model picker, pre-marking the suggested default. */
export function buildModelSelectOptions(
  models: readonly { readonly id: string; readonly created: number }[],
  suggestedDefaultId: string,
): readonly { value: string; label: string; hint?: string }[] {
  const sorted = [...models].sort((a, b) => b.created - a.created);
  // Put the suggested default first so it is pre-selected in UIs that
  // default to the first option (e.g. OpenClaw's prompter.select).
  const reordered = [
    ...sorted.filter((m) => m.id === suggestedDefaultId),
    ...sorted.filter((m) => m.id !== suggestedDefaultId),
  ];
  return reordered.map((m) => ({
    value: m.id,
    label: m.id,
    hint: m.id === suggestedDefaultId ? "recommended" : undefined,
  }));
}
