import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, configuracoesTable } from "@workspace/db";
import { UpdateConfiguracoesBody } from "@workspace/api-zod";
import { requireAdmin } from "../middleware";
import { gerarApiKeySeNaoExistir, regenerarApiKey } from "./sync";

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
  // Garante que a API key de integração existe
  if (!config.integracaoApiKey) {
    await gerarApiKeySeNaoExistir();
    const [updated] = await db.select().from(configuracoesTable).where(eq(configuracoesTable.id, config.id));
    res.json({ ...updated, updatedAt: updated.updatedAt.toISOString() });
    return;
  }
  res.json({ ...config, updatedAt: config.updatedAt.toISOString() });
});

router.post("/configuracoes/regenerar-api-key", async (_req, res): Promise<void> => {
  const key = await regenerarApiKey();
  res.json({ integracaoApiKey: key });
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
