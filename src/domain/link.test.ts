import { describe, expect, it } from "vitest";
import { describeLink } from "./link";

const GH = "https://github.com/solar-co";

describe("describeLink: one case per row of the link chip table", () => {
  it.each([
    [`${GH}/portal/pull/316`, { kind: "pull_request", label: "portal #316" }],
    [`${GH}/portal/pull/316/files#diff-1`, { kind: "pull_request_files", label: "portal #316", sub: "arquivos" }],
    ["https://github.com/grove-dao/grove.com/issues/22", { kind: "issue", label: "grove.com #22" }],
    [
      `${GH}/birch-ios-app/actions/runs/43072322443`,
      { kind: "workflow_run", label: "birch-ios-app", sub: "run 43072322443" },
    ],
    [
      `${GH}/portal/commit/9fceb02d0ae598e95dc970b74767f19372d61af8`,
      { kind: "commit", label: "portal", sub: "9fceb02" },
    ],
    [`${GH}/portal/blob/main/src/app/page.tsx`, { kind: "file", label: "portal", sub: "page.tsx" }],
    [`${GH}/portal`, { kind: "repository", label: "solar-co/portal" }],
    [`${GH}/portal/tree/main/docs`, { kind: "repository", label: "solar-co/portal" }],
    ["https://docs.google.com/spreadsheets/d/abc/edit", { kind: "sheet", label: "Planilha do Google" }],
    ["https://docs.google.com/document/d/abc/edit", { kind: "document", label: "Documento do Google" }],
    [
      "https://docs.google.com/presentation/d/abc/edit",
      { kind: "presentation", label: "Apresentação do Google" },
    ],
    ["https://drive.google.com/drive/folders/abc", { kind: "folder", label: "Pasta no Drive" }],
    [
      "https://www.figma.com/design/KEY123/Coach-Fred-dados?node-id=1-2",
      { kind: "design", label: "Coach Fred dados", sub: "Figma" },
    ],
    ["https://www.youtube.com/watch?v=abc", { kind: "video", label: "Vídeo no YouTube" }],
    ["https://youtu.be/abc", { kind: "video", label: "Vídeo no YouTube" }],
    ["https://vimeo.com/123", { kind: "video", label: "Vídeo no Vimeo" }],
    ["https://www.loom.com/share/abc", { kind: "video", label: "Vídeo no Loom" }],
    ["https://www.instagram.com/reel/exemplo/", { kind: "social", label: "Reel no Instagram" }],
    ["https://www.instagram.com/p/exemplo/", { kind: "social", label: "Post no Instagram" }],
    ["https://x.com/grove/status/1", { kind: "social", label: "Post no X" }],
    ["https://warpcast.com/grove/0xabc", { kind: "social", label: "Post no Farcaster" }],
    ["https://www.tiktok.com/@sage/video/1", { kind: "social", label: "Post no TikTok" }],
    [
      "https://cdn.example.com/media/coach_fred-banner.PNG",
      { kind: "image", label: "coach fred banner", sub: "cdn.example.com" },
    ],
    ["https://www.grove.com/", { kind: "site", label: "grove.com" }],
    ["https://sage.app/shop/dados", { kind: "site", label: "sage.app", sub: "/shop/dados" }],
    [
      "https://sage.app/a/very/long/path/that/goes/beyond/the/limit",
      { kind: "site", label: "sage.app" },
    ],
  ])("%s", (url, expected) => {
    expect(describeLink(url)).toEqual(expected);
  });
});

describe("describeLink: malformed input never throws", () => {
  it.each([
    ["not a url", { kind: "site", label: "not a url" }],
    ["", { kind: "site", label: "" }],
    ["https://github.com/", { kind: "site", label: "github.com" }],
    ["https://github.com/only-owner", { kind: "site", label: "github.com", sub: "/only-owner" }],
    ["https://github.com/o/r/pull/abc", { kind: "repository", label: "o/r" }],
    ["https://docs.google.com/forms/d/abc", { kind: "site", label: "docs.google.com", sub: "/forms/d/abc" }],
    ["https://example.com/%E0%A4%A.png", { kind: "image", label: "%E0%A4%A", sub: "example.com" }],
    ["mailto:someone@example.com", { kind: "site", label: "mailto:someone@example.com" }],
  ])("%j", (url, expected) => {
    expect(() => describeLink(url)).not.toThrow();
    expect(describeLink(url)).toEqual(expected);
  });
});
