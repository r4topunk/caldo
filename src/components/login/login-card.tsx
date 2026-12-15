"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { useCookieLocale } from "@/i18n/client";
import { messages } from "@/i18n/messages";

/** The login card of "/". Signed out, the language is the locale cookie left by a past session. */
export function LoginCard() {
  const m = messages(useCookieLocale()).login;
  return (
    <Card className="w-full max-w-md gap-5 py-6 [--card-spacing:--spacing(6)]">
      <CardHeader>
        <h1 className="flex items-center gap-2 text-2xl leading-[30px] font-bold tracking-[-0.01em]">
          caldo <i aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
        </h1>
        <CardDescription>{m.tagline}</CardDescription>
      </CardHeader>
      <CardContent>
        {/* A full-page GET: /auth/github is a route handler that redirects to GitHub. */}
        <form action="/auth/github" method="get">
          <Button type="submit" size="lg" className="w-full">
            {m.signIn}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
