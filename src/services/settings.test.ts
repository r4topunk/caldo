import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { SetLocaleInput } from "@/contracts";
import { organization, user } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedOrgAndUser } from "@/server/auth/test-fixtures";
import type { Ctx } from "./context";
import { getLocaleSetting, setLocale } from "./settings";

let db: TestDb;
let ctx: Ctx;
let seeded: Awaited<ReturnType<typeof seedOrgAndUser>>;

beforeEach(async () => {
  db = await createTestDb();
  seeded = await seedOrgAndUser(db, { handle: "ralf" });
  ctx = { db, actor: { userId: seeded.user.id, organizationId: seeded.org.id, client: "web" } };
});

describe("UI language setting", () => {
  it("is PT-BR until the person picks another", async () => {
    expect(await getLocaleSetting(ctx)).toEqual({ locale: "pt" });
  });

  it("persists the choice on the person and changes nobody else", async () => {
    const [other] = await db
      .insert(user)
      .values({ organizationId: seeded.org.id, handle: "jasper", displayName: "Jasper" })
      .returning();
    expect(await setLocale(ctx, { locale: "en" })).toEqual({ locale: "en" });
    expect(await getLocaleSetting(ctx)).toEqual({ locale: "en" });
    const [row] = await db.select({ locale: user.locale }).from(user).where(eq(user.id, other.id));
    expect(row.locale).toBe("pt");
    expect(await setLocale(ctx, { locale: "pt" })).toEqual({ locale: "pt" });
  });

  it("does not reach a user of another organization", async () => {
    const [org] = await db.insert(organization).values({ slug: "other", name: "Other" }).returning();
    await expect(setLocale({ ...ctx, actor: { ...ctx.actor, organizationId: org.id } }, { locale: "en" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("accepts only the known languages", () => {
    expect(SetLocaleInput.safeParse({ locale: "en" }).success).toBe(true);
    expect(SetLocaleInput.safeParse({ locale: "es" }).success).toBe(false);
    expect(SetLocaleInput.safeParse({}).success).toBe(false);
  });
});
