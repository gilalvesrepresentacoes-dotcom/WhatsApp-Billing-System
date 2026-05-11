import { Router } from "express";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { db, configuracoesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

const sessions = new Map<string, number>();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function limparSessoesExpiradas() {
  const agora = Date.now();
  for (const [token, expiry] of sessions) {
    if (agora > expiry) sessions.delete(token);
  }
}

async function getConfig() {
  const [config] = await db.select().from(configuracoesTable).limit(1);
  if (config) return config;
  const [criado] = await db.insert(configuracoesTable).values({}).returning();
  return criado;
}

router.get("/auth/status", async (req, res): Promise<void> => {
  const config = await getConfig();
  res.json({ senhaConfigurada: !!config.senhaAcesso });
});

router.post("/auth/login", async (req, res): Promise<void> => {
  const { senha } = req.body as { senha?: string };
  if (!senha) {
    res.status(400).json({ error: "Senha obrigatória" });
    return;
  }

  const config = await getConfig();

  if (!config.senhaAcesso) {
    res.status(400).json({ error: "Nenhuma senha configurada" });
    return;
  }

  const valida = await bcrypt.compare(senha, config.senhaAcesso);
  if (!valida) {
    res.status(401).json({ error: "Senha incorreta" });
    return;
  }

  limparSessoesExpiradas();
  const token = randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + SESSION_TTL_MS);

  res.json({ token });
});

router.post("/auth/alterar-senha", async (req, res): Promise<void> => {
  const { senhaAtual, senhaNova } = req.body as { senhaAtual?: string; senhaNova?: string };

  if (!senhaNova || senhaNova.length < 4) {
    res.status(400).json({ error: "A nova senha deve ter pelo menos 4 caracteres" });
    return;
  }

  const config = await getConfig();

  if (config.senhaAcesso) {
    if (!senhaAtual) {
      res.status(400).json({ error: "Senha atual obrigatória" });
      return;
    }
    const valida = await bcrypt.compare(senhaAtual, config.senhaAcesso);
    if (!valida) {
      res.status(401).json({ error: "Senha atual incorreta" });
      return;
    }
  }

  const hash = await bcrypt.hash(senhaNova, 10);
  await db.update(configuracoesTable).set({ senhaAcesso: hash }).where(eq(configuracoesTable.id, config.id));

  sessions.clear();

  res.json({ ok: true });
});

router.post("/auth/remover-senha", async (req, res): Promise<void> => {
  const { senhaAtual } = req.body as { senhaAtual?: string };

  const config = await getConfig();

  if (config.senhaAcesso) {
    if (!senhaAtual) {
      res.status(400).json({ error: "Senha atual obrigatória para remover a proteção" });
      return;
    }
    const valida = await bcrypt.compare(senhaAtual, config.senhaAcesso);
    if (!valida) {
      res.status(401).json({ error: "Senha incorreta" });
      return;
    }
  }

  await db.update(configuracoesTable).set({ senhaAcesso: null }).where(eq(configuracoesTable.id, config.id));
  sessions.clear();

  res.json({ ok: true });
});

export function validarToken(token: string): boolean {
  limparSessoesExpiradas();
  const expiry = sessions.get(token);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export default router;
