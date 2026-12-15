import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentUser } from "@/app/_lib/session";
import { LoginCard } from "@/components/login/login-card";

/** "/": signed-in users go to /feed (Atividade); everyone else sees the login screen. */
export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <LoginCard />
    </main>
  );
}

async function RedirectIfSignedIn() {
  if (await currentUser()) redirect("/feed");
  return null;
}
