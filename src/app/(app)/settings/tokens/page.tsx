import { redirect } from "next/navigation";

/** Tokens moved into the Agentes screen (app v3). */
export default function TokensPage() {
  redirect("/settings/agents#tokens");
}
