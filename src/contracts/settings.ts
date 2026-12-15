/** Personal settings of the signed-in person (Configurações). */
import { z } from "zod";
import { LOCALES } from "@/i18n/locale";

export const LocaleSchema = z.enum(LOCALES).describe("UI language: pt (PT-BR, the default) or en.");

export const SetLocaleInput = z.object({ locale: LocaleSchema });
export type SetLocaleInput = z.infer<typeof SetLocaleInput>;
