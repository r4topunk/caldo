"use server";

import { requireUser } from "@/app/_lib/session";
import { MarkActivitySeenInput, parseInput } from "@/contracts";
import { markActivitySeen } from "@/services/activity";

/** Moves the viewer's "visto até aqui" line in Atividade (no refresh: the page keeps its line). */
export async function markActivitySeenAction(at: string): Promise<void> {
  const { ctx } = await requireUser();
  await markActivitySeen(ctx, parseInput(MarkActivitySeenInput, { at }));
}
