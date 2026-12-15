import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

/** Display name of an agent client label (`claude-code` -> "Claude Code"); unknown labels as given. */
const CLIENT_NAMES: Record<string, string> = {
  "claude-code": "Claude Code",
  claude: "Claude",
  chatgpt: "ChatGPT",
  cursor: "Cursor",
  codex: "Codex",
  openclaw: "OpenClaw",
};

export function clientName(label: string | null | undefined, locale: Locale): string {
  if (!label) return messages(locale).common.agent;
  return CLIENT_NAMES[label.toLowerCase()] ?? label;
}
