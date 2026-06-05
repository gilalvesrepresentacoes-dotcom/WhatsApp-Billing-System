import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, configuracoesTable } from "@workspace/db";
import { UpdateConfiguracoesBody } from "@workspace/api-zod";
import { requireAdmin } from "../middleware";

const router = Router();
router.use(requireAdmin);

async function getOrCreateConfig() {
  const [existing] = await db.select().from(configuracoesTable).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(configuracoesTable).values({}).returning();
  return created;
}

router.get("/configuracoes", async (req, res): Promise<void> => {
  const config = await getOrCreateConfig();
  res.json({ ...config, updatedAt: config.updatedAt.toISOString() });
});

router.patch("/configuracoes", async (req, res): Promise<void> => {
  const parsed = UpdateConfiguracoesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const config = await getOrCreateConfig();

  if (Object.keys(parsed.data).length === 0) {
    res.json({ ...config, updatedAt: config.updatedAt.toISOString() });
    return;
  }

  const [updated] = await db
    .update(configuracoesTable)
    .set(parsed.data)
    .where(eq(configuracoesTable.id, config.id))
    .returning();

  res.json({ ...updated, updatedAt: updated.updatedAt.toISOString() });
});

export default router;
