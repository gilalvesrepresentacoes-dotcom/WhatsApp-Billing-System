import { Router } from "express";
import { eq, sql } from "drizzle-orm";
import { db, configuracoesTable, clientesTable, faturasTable, visitasTable } from "@workspace/db";
import { UpdateConfiguracoesBody } from "@workspace/api-zod";
import { requireAdmin } from "../middleware";
import { logger } from "../lib/logger";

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

router.post("/admin/deduplicar-clientes", async (_req, res): Promise<void> => {
  try {
    const antes = await db.execute<{ total: string }>(
      sql`SELECT COUNT(*) as total FROM clientes`
    );
    const totalAntes = Number(antes.rows[0]?.total ?? 0);

    await db.execute(sql`
      UPDATE faturas SET cliente_id = canonical.canonical_id
      FROM (
        SELECT LOWER(TRIM(nome)) as nome_key, MIN(id) as canonical_id
        FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
      ) grupos
      JOIN clientes cl ON LOWER(TRIM(cl.nome)) = grupos.nome_key AND cl.id != grupos.canonical_id
      JOIN (
        SELECT LOWER(TRIM(nome)) as nome_key, MIN(id) as canonical_id
        FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
      ) canonical ON canonical.nome_key = grupos.nome_key
      WHERE faturas.cliente_id = cl.id
    `);

    await db.execute(sql`
      UPDATE visitas SET cliente_id = canonical.canonical_id
      FROM (
        SELECT LOWER(TRIM(nome)) as nome_key, MIN(id) as canonical_id
        FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
      ) grupos
      JOIN clientes cl ON LOWER(TRIM(cl.nome)) = grupos.nome_key AND cl.id != grupos.canonical_id
      JOIN (
        SELECT LOWER(TRIM(nome)) as nome_key, MIN(id) as canonical_id
        FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
      ) canonical ON canonical.nome_key = grupos.nome_key
      WHERE visitas.cliente_id = cl.id
    `);

    const deleted = await db.execute<{ id: string }>(sql`
      DELETE FROM clientes
      WHERE id IN (
        SELECT cl.id FROM clientes cl
        INNER JOIN (
          SELECT LOWER(TRIM(nome)) as nome_key, MIN(id) as canonical_id
          FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
        ) c ON LOWER(TRIM(cl.nome)) = c.nome_key AND cl.id != c.canonical_id
      )
      RETURNING id
    `);

    const removidos = deleted.rows.length;
    const depois = totalAntes - removidos;

    logger.info({ totalAntes, removidos, depois }, "Deduplicação de clientes concluída");
    res.json({ ok: true, totalAntes, removidos, depois });
  } catch (e) {
    logger.error({ err: e }, "Erro na deduplicação");
    res.status(500).json({ erro: "Erro ao deduplicar clientes" });
  }
});

export default router;
