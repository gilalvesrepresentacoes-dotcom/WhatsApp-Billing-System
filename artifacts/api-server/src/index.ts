import app from "./app";
import { logger } from "./lib/logger";
import { db, configuracoesTable, backupsTable, usuariosTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import { criarBackupInterno } from "./routes/backups";
import bcrypt from "bcryptjs";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Bootstrap: se não houver usuários, cria o admin padrão
  try {
    const [existente] = await db.select().from(usuariosTable).limit(1);
    if (!existente) {
      const hash = await bcrypt.hash("admin123", 10);
      await db.insert(usuariosTable).values({
        email: "admin@cobrawhats.com",
        nome: "Administrador",
        senhaHash: hash,
        role: "admin",
        ativo: true,
      });
      logger.info("Usuário admin padrão criado: admin@cobrawhats.com / admin123");
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro ao criar usuário admin padrão");
  }
});

// Scheduled backup: check every minute if it's time to create a backup
setInterval(async () => {
  try {
    const [config] = await db.select().from(configuracoesTable).limit(1);
    if (!config?.backupAtivo || !config.backupHorario) return;

    const now = new Date();
    const [hh, mm] = config.backupHorario.split(":").map(Number);
    if (now.getHours() !== hh || now.getMinutes() !== mm) return;

    // Check if a scheduled backup already happened in the last 2 minutes
    const recentes = await db
      .select({ criadoEm: backupsTable.criadoEm })
      .from(backupsTable)
      .orderBy(desc(backupsTable.criadoEm))
      .limit(1);

    if (recentes.length > 0) {
      const diff = now.getTime() - recentes[0].criadoEm.getTime();
      if (diff < 2 * 60 * 1000) return;
    }

    await criarBackupInterno("agendado");
    logger.info({ horario: config.backupHorario }, "Backup agendado executado");
  } catch (e) {
    logger.warn({ err: e }, "Erro no backup agendado");
  }
}, 60 * 1000);
