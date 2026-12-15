/**
 * LOCAL DEVELOPMENT ONLY. Demo data for the feed and the attention queue: a small fictional team,
 * six projects, and a believable week of cards. Every card write goes through the services with a
 * past `ctx.now`, so each one has a real `card_event` with a historical time. Nothing here is real:
 * people, projects and links are made up, and avatars fall back to initials.
 *
 * Dates are relative to the run: day 0 is today in the org timezone, -1 and -2 the two days before.
 * Idempotent: users and memberships are upserted, and a card whose title already exists in its
 * project is skipped whole (so a second run, even on a later day, changes nothing; reset the
 * database to move the dates). Refuses to run when NODE_ENV=production.
 * The CLI entry point is scripts/seed-demo.ts (`pnpm db:seed:demo`). Pass an `admin` to
 * `seedDemo` (the CLI does when seed.json exists) to sign in as the seeded admin with your own login.
 */
import { and, eq } from "drizzle-orm";
import type { CreateCardInput, SetStatusInput } from "@/contracts";
import { addDays, businessDaysBetween, todayIn } from "@/domain/size";
import { createCard, setStatus } from "@/services/cards";
import { type Ctx, dayStart } from "@/services/context";
import { logUpdate } from "@/services/events";
import { card, organization, orgMember, project, projectMember, user } from "./schema";
import { type SeedConfig, seed } from "./seed";
import type { Db } from "./types";

/** The org the demo seeds; its admin is the demo's first person. */
export const DEMO_SEED: SeedConfig = {
  organization: { slug: "solar", name: "Solar", timezone: "America/Sao_Paulo" },
  admin: { handle: "ana", displayName: "Ana" },
  projects: [{ slug: "SOLAR", name: "SOLAR" }],
};
const SEED_ORG = DEMO_SEED.organization;

export const DEMO_PEOPLE = [
  { handle: "ana", displayName: "Ana" },
  { handle: "bruno", displayName: "Bruno" },
  { handle: "gabe", displayName: "Gabriel" },
  { handle: "carla", displayName: "Carla" },
  { handle: "diego", displayName: "Diego Fontes" },
  { handle: "eva", displayName: "Eva" },
  { handle: "felipe", displayName: "Felipe" },
] as const;
type Login = (typeof DEMO_PEOPLE)[number]["handle"];

export const DEMO_PROJECTS = [
  { slug: "BIRCH", name: "BIRCH" },
  { slug: "GROVE", name: "Grove" },
  { slug: "KITE", name: "Kite" },
  { slug: "NIMBUS", name: "Nimbus" },
  { slug: "SAGE", name: "Sage" },
  { slug: "SOLAR", name: "SOLAR" },
] as const;
type Slug = (typeof DEMO_PROJECTS)[number]["slug"];

/**
 * Day offset from today, or "the day that leaves the card idle for N business days today".
 * `recheckDay` is also an offset from today (not from the step's day).
 */
type When = { day: number | { idle: number }; time: string };
type Step = When & { who: Login; via: string } & (
    | { create: Omit<CreateCardInput, "project" | "title" | "recheck_on"> & { recheckDay?: number } }
    | { status: Omit<SetStatusInput, "ref" | "recheck_on"> & { recheckDay?: number } }
    | { update: { text: string; link?: string } }
  );
type DemoCard = { project: Slug; title: string; steps: Step[] };

const GH = "https://github.com/solar-co/";

export const DEMO_CARDS: DemoCard[] = [
  // ---- today
  {
    project: "BIRCH",
    title: "Liberar o acesso do cliente ao ambiente de testes",
    steps: [
      { day: -12, time: "10:00", who: "bruno", via: "claude-code", create: { status: "todo" } },
      {
        day: 0, time: "16:48", who: "bruno", via: "claude-code",
        status: { status: "waiting", waiting_for: "aprovação do TI do cliente (3 de 6 contas)", recheckDay: 2 },
      },
    ],
  },
  {
    project: "BIRCH",
    title: "Corrigir o login que falha com senha longa",
    steps: [
      { day: -11, time: "11:00", who: "gabe", via: "cursor", create: { status: "todo" } },
      {
        day: 0, time: "14:40", who: "gabe", via: "cursor",
        status: { status: "doing", done_when: "o login aceita senhas de até 128 caracteres no web e no app" },
      },
      {
        day: 0, time: "15:10", who: "gabe", via: "cursor",
        update: {
          text: "CI verde na branch. Falta testar no app com a senha de 128 caracteres. @carla pode conferir o texto do erro?",
          link: `${GH}birch-app/actions/runs/1001`,
        },
      },
    ],
  },
  {
    project: "BIRCH",
    title: "Revisar o texto da página de preços antes do envio",
    steps: [{ day: 0, time: "14:20", who: "eva", via: "chatgpt", create: { owner: "ana" } }],
  },
  {
    project: "BIRCH",
    title: "Gravar o tour de boas-vindas do produto",
    steps: [
      { day: -10, time: "15:00", who: "ana", via: "claude-code", create: { status: "todo" } },
      {
        day: 0, time: "09:40", who: "ana", via: "claude-code",
        status: { status: "doing", done_when: "o tour de 30 s estiver exportado e na pasta do BIRCH no Drive" },
      },
    ],
  },
  {
    project: "SOLAR",
    title: "Mostrar os pedidos recentes na home",
    steps: [
      {
        day: -11, time: "10:30", who: "bruno", via: "claude-code",
        create: { status: "doing", done_when: "a home mostra os pedidos recentes" },
      },
      { day: -9, time: "16:00", who: "bruno", via: "claude-code", update: { text: "Primeira versão no ar em preview." } },
      {
        day: 0, time: "16:23", who: "bruno", via: "claude-code",
        status: { status: "done", evidence: `${GH}web/pull/316`, size: "medium" },
      },
    ],
  },
  {
    project: "SAGE",
    title: "Abrir o menu Criar pelo botão + no celular",
    steps: [
      {
        day: 0, time: "12:10", who: "carla", via: "claude-ai",
        create: { status: "done", evidence: `${GH}sage-web/pull/281`, size: "small" },
      },
    ],
  },
  {
    project: "SAGE",
    title: "Postar o vídeo do lançamento no Instagram",
    steps: [
      {
        day: 0, time: "11:58", who: "carla", via: "claude-ai",
        create: { status: "done", evidence: "https://www.instagram.com/reel/exemplo/", size: "small" },
      },
    ],
  },
  {
    project: "SAGE",
    title: "Aplicar o novo visual na tela de quiz",
    steps: [
      {
        day: -11, time: "14:00", who: "carla", via: "claude-ai",
        create: { status: "doing", done_when: "a tela de quiz usa o visual novo do app" },
      },
      {
        day: 0, time: "11:20", who: "carla", via: "claude-ai",
        update: {
          text: "Layout fechado com o visual novo. Ficaram duas correções pequenas para hoje.",
          link: "https://www.figma.com/design/exemplo/quiz",
        },
      },
    ],
  },
  {
    project: "NIMBUS",
    title: "Montar uma loja própria para a Nimbus",
    steps: [
      { day: -13, time: "09:00", who: "diego", via: "claude-ai", create: {} },
      {
        day: 0, time: "11:00", who: "diego", via: "claude-ai",
        status: { status: "discarded", reason: "O catálogo da Nimbus entrou na loja do Grove. Não precisa de outra loja." },
      },
    ],
  },
  {
    project: "GROVE",
    title: "Mostrar as promoções do site na home do Grove",
    steps: [
      {
        day: -11, time: "16:00", who: "felipe", via: "claude-ai",
        create: { status: "doing", done_when: "a home do Grove mostra as promoções do site" },
      },
      {
        day: 0, time: "09:55", who: "felipe", via: "claude-ai",
        update: { text: "Abri a issue com o que a home deve mostrar.", link: `${GH}grove-site/issues/22` },
      },
      {
        day: 0, time: "10:05", who: "felipe", via: "claude-ai",
        update: {
          text: "A issue lista o que a home deve mostrar. O PR da @carla já põe as promoções da equipe primeiro.",
          link: `${GH}grove-site/pull/21`,
        },
      },
    ],
  },
  // ---- yesterday
  {
    project: "BIRCH",
    title: "Documentar onde ficam as métricas no painel do BIRCH",
    steps: [
      {
        day: -12, time: "17:00", who: "ana", via: "claude-code",
        create: { status: "doing", done_when: "o painel do BIRCH aponta para a página de métricas" },
      },
      {
        day: -1, time: "23:30", who: "ana", via: "claude-code",
        status: { status: "done", evidence: `${GH}web/pull/312`, size: "small" },
      },
    ],
  },
  {
    project: "GROVE",
    title: "Fechar o orçamento do vídeo de fim de ano do Grove",
    steps: [{ day: -1, time: "17:45", who: "bruno", via: "claude-code", create: { owner: "diego" } }],
  },
  {
    project: "KITE",
    title: "Atualizar a planilha de estoque da Kite",
    steps: [
      {
        day: -1, time: "09:12", who: "eva", via: "chatgpt",
        create: { status: "done", evidence: "https://docs.google.com/spreadsheets/d/exemplo", size: "small" },
      },
    ],
  },
  // ---- two days ago
  {
    project: "SOLAR",
    title: "Colocar o logo novo no banner do email da Sage",
    steps: [
      {
        day: -13, time: "11:00", who: "bruno", via: "claude-code",
        create: { status: "doing", done_when: "o email da Sage sai com o logo novo no banner" },
      },
      {
        day: -2, time: "18:02", who: "bruno", via: "claude-code",
        status: { status: "done", evidence: `${GH}web/pull/315`, size: "small" },
      },
    ],
  },
  {
    project: "SAGE",
    title: "Publicar o app da Sage na Play Store",
    steps: [
      {
        day: -12, time: "10:00", who: "diego", via: "claude-ai",
        create: { status: "doing", done_when: "o app da Sage está publicado na Play Store" },
      },
      {
        day: -2, time: "15:28", who: "diego", via: "claude-ai",
        update: { text: "Build enviada para a revisão do Google Play.", link: `${GH}sage-mobile/pull/105` },
      },
      {
        day: -2, time: "15:30", who: "diego", via: "claude-ai",
        status: { status: "waiting", waiting_for: "revisão do app pelo Google Play", recheckDay: -1 },
      },
    ],
  },
  // ---- stale (attention only)
  {
    project: "SOLAR",
    title: "Ligar o domínio example.com na landing nova",
    steps: [
      {
        day: { idle: 3 }, time: "15:00", who: "ana", via: "claude-code",
        create: { status: "doing", done_when: "example.com abre a landing nova com HTTPS" },
      },
    ],
  },
  {
    project: "SAGE",
    title: "Traduzir o app da Sage para espanhol",
    steps: [
      {
        day: { idle: 4 }, time: "14:00", who: "gabe", via: "cursor",
        create: { status: "doing", done_when: "todas as telas do app da Sage têm texto em espanhol" },
      },
    ],
  },
];

/** The latest day before `today` that leaves `idle` business days between it and today. */
function idleDay(today: string, idle: number): string {
  let day = addDays(today, -1);
  while (businessDaysBetween(day, today) < idle) day = addDays(day, -1);
  return day;
}

export type SeedDemoResult = { cardsCreated: number; cardsSkipped: number };

/**
 * `admin`, when given, replaces the first demo person's handle and name, so a developer's own
 * GitHub login attaches to the seeded admin.
 */
export async function seedDemo(
  db: Db,
  now: Date = new Date(),
  admin?: { handle: string; displayName: string },
): Promise<SeedDemoResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("db:seed:demo is local tooling and refuses to run with NODE_ENV=production.");
  }
  const adminPerson = admin ?? DEMO_SEED.admin;
  await seed(db, { ...DEMO_SEED, admin: adminPerson });
  const [org] = await db.select().from(organization).where(eq(organization.slug, SEED_ORG.slug));
  const today = todayIn(org.timezone, now);

  // People: upsert by handle; the seeded admin is reused, never duplicated.
  const people = DEMO_PEOPLE.map((person, i) => (i === 0 ? { ...person, ...adminPerson } : person));
  const userIds = new Map<string, string>();
  for (const person of people) {
    await db
      .insert(user)
      .values({ organizationId: org.id, handle: person.handle, displayName: person.displayName, avatarUrl: null })
      .onConflictDoNothing();
    const [row] = await db.select().from(user).where(eq(user.handle, person.handle));
    userIds.set(person.handle, row.id);
    await db
      .insert(orgMember)
      .values({ organizationId: org.id, userId: row.id, role: person.handle === adminPerson.handle ? "admin" : "member" })
      .onConflictDoNothing();
  }
  // Steps name people by demo handle; the first one is whoever the admin is.
  userIds.set(DEMO_PEOPLE[0].handle, userIds.get(adminPerson.handle) as string);

  // Projects: add the missing ones, set the icons, everyone is a member (the admin stays lead).
  await db
    .insert(project)
    .values(DEMO_PROJECTS.map((p) => ({ organizationId: org.id, slug: p.slug, name: p.name })))
    .onConflictDoNothing();
  for (const p of DEMO_PROJECTS) {
    const [row] = await db
      .update(project)
      .set({ iconUrl: null })
      .where(and(eq(project.organizationId, org.id), eq(project.slug, p.slug)))
      .returning();
    await db
      .insert(projectMember)
      .values(
        [...userIds.values()].map((userId) => ({
          organizationId: org.id,
          projectId: row.id,
          userId,
          role: "member" as const,
        })),
      )
      .onConflictDoNothing();
  }

  // Factor that keeps every step dated today (fixed times of day) in the past, keeping their order.
  const todayEnd = Math.max(
    ...DEMO_CARDS.flatMap((c) => c.steps.filter((st) => st.day === 0).map((st) => {
      const [h, m] = st.time.split(":").map(Number);
      return h * 60 + m;
    })),
  );
  const nowMinutes = Math.floor((now.getTime() - dayStart(today, org.timezone).getTime()) / 60_000);
  const todayScale = Math.min(1, Math.max(0, nowMinutes - 20) / todayEnd);

  const instant = (when: When): Date => {
    const day = typeof when.day === "number" ? addDays(today, when.day) : idleDay(today, when.day.idle);
    const [h, m] = when.time.split(":").map(Number);
    let minutes = h * 60 + m;
    // Today's events must not be dated after `now`: compress today's times of day to end 20 minutes ago.
    if (day === today) minutes = Math.floor(minutes * todayScale);
    return new Date(dayStart(day, org.timezone).getTime() + minutes * 60_000);
  };
  const recheck = (days: number | undefined) => (days === undefined ? undefined : addDays(today, days));

  let cardsCreated = 0;
  let cardsSkipped = 0;
  for (const demo of DEMO_CARDS) {
    const [proj] = await db
      .select()
      .from(project)
      .where(and(eq(project.organizationId, org.id), eq(project.slug, demo.project)));
    const [existing] = await db
      .select({ id: card.id })
      .from(card)
      .where(and(eq(card.projectId, proj.id), eq(card.title, demo.title)));
    if (existing) {
      cardsSkipped += 1;
      continue;
    }

    let ref = "";
    for (const step of demo.steps) {
      const at = instant(step);
      const ctx: Ctx = {
        db,
        actor: { userId: userIds.get(step.who) as string, organizationId: org.id, client: step.via },
        now: () => at,
      };
      if ("create" in step) {
        const { recheckDay, ...fields } = step.create;
        const created = await createCard(ctx, {
          ...fields,
          owner: fields.owner === DEMO_PEOPLE[0].handle ? adminPerson.handle : fields.owner,
          project: demo.project,
          title: demo.title,
          recheck_on: recheck(recheckDay),
        });
        ref = created.ref;
      } else if ("status" in step) {
        const { recheckDay, ...fields } = step.status;
        await setStatus(ctx, { ...fields, ref, recheck_on: recheck(recheckDay) });
      } else {
        await logUpdate(ctx, { ref, ...step.update });
      }
    }
    cardsCreated += 1;
  }
  return { cardsCreated, cardsSkipped };
}
