/** Card event types (spec "Data model"). Kept here so contracts do not depend on the database schema. */
export const CARD_EVENT_TYPES = [
  "created",
  "update",
  "status_changed",
  "field_changed",
  "subtask_added",
  "subtask_done",
  "waiting_opened",
  "waiting_closed",
  "done",
  "discarded",
  "reopened",
  "reverted",
  "triaged",
] as const;
export type CardEventType = (typeof CARD_EVENT_TYPES)[number];
