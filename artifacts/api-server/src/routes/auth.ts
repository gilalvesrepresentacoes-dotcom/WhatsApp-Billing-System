import { Router } from "express";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { db, usuariosTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

interface SessionData {
  userId: number;
  email: string;
  role: string;
  nome: string;
  expiry: number;
}

const sessions = new Map<string, SessionData>();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function limparSessoesExpiradas() {
  const agora = Date.now();
  for (const [token, data] of sessions) {
    if (agora > data.expiry) sessions.delete(token);
  }
}

function gerarToken(data: Omit<SessionData, "expiry">): string {
  limparSessoesExpiradas();
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { ...data, expiry: Date.now() + SESSION_TTL_MS });
  return token;
}

export function validarToken(token: string): SessionData | null {
  limparSessoesExpiradas();
  const data = sessions.get(token);
  if (!data) return null;
  if (Date.now() > data.expiry) {
    sessions.delete(token);
    return null;
  }
  return data;
}

export function invalidarTokensUsuario(userId: number) {
  for (const [token, data] of sessions) {
    if (data.userId === userId) sessions.delete(token);
  }
}

router.get("/auth/status", async (_req, res): Promise<void> => {
  const [usuario] = await db.select().from(usuariosTable).limit(1);
  res.json({ sistemaConfigurado: !!usuario });
});

router.post("/auth/verificar-email", async (req, res): Promise<void> => {
  const { email } = req.body as { email?: string };
  if (!email) {
    res.status(400).json({ error: "Email obrigatório" });
    return;
  }

  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.email, email.toLowerCase().trim()))
    .limit(1);

  if (!usuario) {
    res.status(404).json({ error: "Email não cadastrado no sistema" });
    return;
  }

  if (!usuario.ativo) {
    res.status(403).json({ error: "Usuário inativo. Contate o administrador." });
    return;
  }

  res.json({
    existe: true,
    primeiroAcesso: !usuario.senhaHash,
    nome: usuario.nome,
  });
});

router.post("/auth/login", async (req, res): Promise<void> => {
  const { email, senha } = req.body as { email?: string; senha?: string };

  if (!email || !senha) {
    res.status(400).json({ error: "Email e senha obrigatórios" });
    return;
  }

  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.email, email.toLowerCase().trim()))
    .limit(1);

  if (!usuario || !usuario.ativo) {
    res.status(401).json({ error: "Credenciais inválidas" });
    return;
  }

  if (!usuario.senhaHash) {
    res.status(400).json({ error: "Primeiro acesso: defina sua senha primeiro" });
    return;
  }

  const valida = await bcrypt.compare(senha, usuario.senhaHash);
  if (!valida) {
    res.status(401).json({ error: "Senha incorreta" });
    return;
  }

  const token = gerarToken({
    userId: usuario.id,
    email: usuario.email,
    role: usuario.role,
    nome: usuario.nome,
  });

  res.json({ token, role: usuario.role, nome: usuario.nome });
});

router.post("/auth/primeiro-acesso", async (req, res): Promise<void> => {
  const { email, senha } = req.body as { email?: string; senha?: string };

  if (!email || !senha) {
    res.status(400).json({ error: "Email e senha obrigatórios" });
    return;
  }

  if (senha.length < 6) {
    res.status(400).json({ error: "A senha deve ter pelo menos 6 caracteres" });
    return;
  }

  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.email, email.toLowerCase().trim()))
    .limit(1);

  if (!usuario || !usuario.ativo) {
    res.status(401).json({ error: "Usuário não encontrado" });
    return;
  }

  if (usuario.senhaHash) {
    res.status(400).json({ error: "Senha já definida. Use a tela de login." });
    return;
  }

  const hash = await bcrypt.hash(senha, 10);
  await db
    .update(usuariosTable)
    .set({ senhaHash: hash })
    .where(eq(usuariosTable.id, usuario.id));

  const token = gerarToken({
    userId: usuario.id,
    email: usuario.email,
    role: usuario.role,
    nome: usuario.nome,
  });

  res.json({ token, role: usuario.role, nome: usuario.nome });
});

router.post("/auth/logout", (req, res): void => {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    sessions.delete(auth.slice(7));
  }
  res.json({ ok: true });
});

export default router;
