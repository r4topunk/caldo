import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardsSkeleton } from "@/components/cards/cards-view";
import { FeedSkeleton } from "@/components/feed/feed-skeleton";
import { StatusChip } from "@/components/feed/status-mark";
import { Sidebar } from "@/components/shell/sidebar";
import { LanguageForm } from "@/components/settings/language-form";
import type { SidebarResponse } from "@/contracts";

const sidebar: SidebarResponse = {
  viewer: { handle: "jasper", name: "Jasper", avatar_url: null },
  organization: { slug: "solar", name: "SOLAR" },
  is_admin: true,
  attention_count: 2,
  open_count: 5,
  projects: [],
  agent: null,
};

describe("screens render in the chosen language", () => {
  it("renders the sidebar in English and in PT-BR", () => {
    const en = renderToStaticMarkup(createElement(Sidebar, { data: sidebar, path: "/settings", locale: "en" }));
    expect(en).toContain("My day");
    expect(en).toContain("Activity");
    expect(en).toContain("Settings");
    expect(en).toContain("Connect an agent");
    expect(en).toContain("Sign out");
    expect(en).not.toContain("Meu dia");
    const pt = renderToStaticMarkup(createElement(Sidebar, { data: sidebar, path: "/me", locale: "pt" }));
    expect(pt).toContain("Meu dia");
    expect(pt).toContain("Configurações");
    expect(pt).toContain("Sair");
  });

  it("renders status chips and loading states", () => {
    expect(renderToStaticMarkup(createElement(StatusChip, { outcome: "waiting", locale: "en" }))).toContain("Waiting");
    expect(renderToStaticMarkup(createElement(StatusChip, { outcome: "waiting", locale: "pt" }))).toContain("Aguardando");
    expect(renderToStaticMarkup(createElement(FeedSkeleton, { locale: "en" }))).toContain("Loading the activity");
    expect(renderToStaticMarkup(createElement(CardsSkeleton, { locale: "en" }))).toContain("Loading the cards");
  });

  it("marks the current language in the selector, each name in its own language", () => {
    const html = renderToStaticMarkup(createElement(LanguageForm, { current: "en", action: async () => {} }));
    expect(html).toMatch(/<button[^>]*value="en"[^>]*aria-pressed="true"[^>]*>English</);
    expect(html).toMatch(/<button[^>]*value="pt"[^>]*lang="pt-BR"[^>]*aria-pressed="false"[^>]*>Português</);
  });
});
