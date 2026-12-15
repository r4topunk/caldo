/**
 * Words of the Projetos screen (CALDO-48), in PT-BR and English. `projectsWords(locale)` gives one
 * language. Pure: safe on server and client.
 */
import type { DirectoryProject } from "@/contracts";
import type { Locale } from "@/i18n/locale";

type Role = NonNullable<DirectoryProject["role"]>;
const count = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

const pt = {
  title: "Projetos",
  sub: "entre num projeto para ver e criar cards nele",
  mine: "Seus projetos",
  others: "Outros projetos",
  colProject: "Projeto",
  colPeople: "Pessoas",
  colOpen: "Abertos",
  colAction: "Ação",
  role: { lead: "líder", member: "membro", viewer: "leitor" } as Record<Role, string>,
  private: "privado",
  people: (n: number) => count(n, "pessoa", "pessoas"),
  open: (n: number) => count(n, "aberto", "abertos"),
  join: "Entrar",
  joining: "Entrando…",
  leave: "Sair",
  leaving: "Saindo…",
  leaveConfirm: (name: string) => `Sair de ${name}? Você continua vendo os cards em que é dono ou solicitante.`,
  leavePrivateConfirm: (name: string) => `Sair de ${name}? É um projeto privado: para voltar, só pelo líder.`,
  noneMine: "Você ainda não está em nenhum projeto. Entre em um abaixo.",
  noneOthers: "Você já está em todos os projetos abertos.",
  note: "Projetos privados aparecem só para quem já é membro; para entrar num deles, fale com o líder. Seu projeto Pessoal fica na barra lateral e não aparece aqui.",
};

type ProjectsWords = typeof pt;

const en: ProjectsWords = {
  title: "Projects",
  sub: "join a project to see and create cards in it",
  mine: "Your projects",
  others: "Other projects",
  colProject: "Project",
  colPeople: "People",
  colOpen: "Open",
  colAction: "Action",
  role: { lead: "lead", member: "member", viewer: "viewer" },
  private: "private",
  people: (n) => count(n, "person", "people"),
  open: (n) => count(n, "open", "open"),
  join: "Join",
  joining: "Joining…",
  leave: "Leave",
  leaving: "Leaving…",
  leaveConfirm: (name) => `Leave ${name}? You still see the cards you own or requested.`,
  leavePrivateConfirm: (name) => `Leave ${name}? It is a private project: only its lead can bring you back.`,
  noneMine: "You are not in any project yet. Join one below.",
  noneOthers: "You are already in every open project.",
  note: "Private projects show only to their members; to join one, ask its lead. Your Personal project is in the sidebar and not listed here.",
};

export function projectsWords(locale: Locale): ProjectsWords {
  return locale === "en" ? en : pt;
}
