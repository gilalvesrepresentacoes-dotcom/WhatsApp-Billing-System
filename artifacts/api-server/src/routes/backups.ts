import { Router } from "express";
import { desc, eq } from "drizzle-orm";
import { db, backupsTable, clientesTable, faturasTable, configuracoesTable } from "@workspace/db";
import { logger } from "../lib/logger";

const router = Router();

export async function criarBackupInterno(tipo: "manual" | "automatico" | "agendado") {
  const clientes = await db.select().from(clientesTable);
  const faturas = await db.select().from(faturasTable);

  const dados = JSON.stringify({
    versao: "1.0",
    criadoEm: new Date().toISOString(),
    tipo,
    clientes,
    faturas,
  });

  const tamanhoBytes = Buffer.byteLength(dados, "utf8");

  const [backup] = await db.insert(backupsTable).values({
    tipo,
    totalClientes: clientes.length,
    totalFaturas: faturas.length,
    tamanhoBytes,
    dados,
  }).returning();

  logger.info({ tipo, totalClientes: clientes.length, totalFaturas: faturas.length, tamanhoBytes }, "Backup criado");

  // Limpeza de backups antigos conforme política de retenção
  const [config] = await db.select().from(configuracoesTable).limit(1);
  const retencaoDias = config?.backupRetencaoDias ?? 30;
  const dataLimite = new Date();
  dataLimite.setDate(dataLimite.getDate() - retencaoDias);
  const todos = await db.select({ id: backupsTable.id, criadoEm: backupsTable.criadoEm })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm));
  const antigos = todos.filter(b => b.criadoEm < dataLimite);
  for (const b of antigos) {
    await db.delete(backupsTable).where(eq(backupsTable.id, b.id));
  }

  return backup;
}

router.get("/backups", async (req, res): Promise<void> => {
  const backups = await db
    .select({
      id: backupsTable.id,
      criadoEm: backupsTable.criadoEm,
      tipo: backupsTable.tipo,
      totalClientes: backupsTable.totalClientes,
      totalFaturas: backupsTable.totalFaturas,
      tamanhoBytes: backupsTable.tamanhoBytes,
    })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm));

  res.json(backups.map(b => ({ ...b, criadoEm: b.criadoEm.toISOString() })));
});

router.post("/backups", async (req, res): Promise<void> => {
  const backup = await criarBackupInterno("manual");
  res.status(201).json({ ...backup, criadoEm: backup.criadoEm.toISOString() });
});

router.post("/backups/auto", async (req, res): Promise<void> => {
  const [config] = await db.select().from(configuracoesTable).limit(1);
  if (!config?.backupAtivo) {
    res.json({ criado: false });
    return;
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const backupHoje = await db
    .select({ id: backupsTable.id })
    .from(backupsTable)
    .orderBy(desc(backupsTable.criadoEm))
    .limit(1);

  if (backupHoje.length > 0) {
    const [ultimo] = await db.select().from(backupsTable).where(eq(backupsTable.id, backupHoje[0].id));
    const ultimoData = new Date(ultimo.criadoEm);
    ultimoData.setHours(0, 0, 0, 0);
    if (ultimoData.getTime() === hoje.getTime()) {
      res.json({ criado: false });
      return;
    }
  }

  const backup = await criarBackupInterno("automatico");
  res.json({ criado: true, backup: { ...backup, criadoEm: backup.criadoEm.toISOString() } });
});

router.get("/backups/:id/download", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [backup] = await db.select().from(backupsTable).where(eq(backupsTable.id, id));
  if (!backup) {
    res.status(404).json({ error: "Backup não encontrado" });
    return;
  }

  const criadoEmStr = backup.criadoEm.toISOString().slice(0, 10);
  const filename = `cobrawhats-backup-${criadoEmStr}-${backup.tipo}.json`;

  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Type", "application/json");
  res.send(backup.dados);
});

router.delete("/backups/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [backup] = await db.select({ id: backupsTable.id }).from(backupsTable).where(eq(backupsTable.id, id));
  if (!backup) {
    res.status(404).json({ error: "Backup não encontrado" });
    return;
  }

  await db.delete(backupsTable).where(eq(backupsTable.id, id));
  res.status(204).end();
});

export default router;
