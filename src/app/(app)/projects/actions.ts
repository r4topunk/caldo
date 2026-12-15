"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/app/_lib/session";
import { JoinProjectInput, LeaveProjectInput, parseInput } from "@/contracts";
import { joinProject, leaveProject } from "@/services/projects";

/** "Entrar" on /projects: joins an open project as a member; the sidebar picks it up on refresh. */
export async function joinProjectAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  await joinProject(ctx, parseInput(JoinProjectInput, { project: form.get("project") }));
  refresh();
}

/** "Sair" on /projects. */
export async function leaveProjectAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  await leaveProject(ctx, parseInput(LeaveProjectInput, { project: form.get("project") }));
  refresh();
}
