import { Router } from "express";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { db, usuariosTable, sessoesTable } from "@workspace/db";
import { eq, lt } from "drizzle-orm";

const router = Router();

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function limparSessoesExpiradas() {
  await db.delete(sessoesTable).where(lt(sessoesTable.expiry, new Date()));
}

async function gerarToken(data: {
  userId: number;
  email: string;
  role: string;
  nome: string;
}): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expiry = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessoesTable).values({ token, ...data, expiry });
  return token;
}

export async function validarToken(
  token: string,
): Promise<{ userId: number; email: string; role: string; nome: string } | null> {
  const [sessao] = await db
    .select()
    .from(sessoesTable)
    .where(eq(sessoesTable.token, token))
    .limit(1);

  if (!sessao) return null;

  if (sessao.expiry < new Date()) {
    await db.delete(sessoesTable).where(eq(sessoesTable.token, token));
    return null;
  }

  return {
    userId: sessao.userId,
    email: sessao.email,
    role: sessao.role,
    nome: sessao.nome,
  };
}

export async function invalidarTokensUsuario(userId: number) {
  await db.delete(sessoesTable).where(eq(sessoesTable.userId, userId));
}

// Limpeza automática a cada hora
setInterval(() => {
  limparSessoesExpiradas().catch(() => {});
}, 60 * 60 * 1000);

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

  const token = await gerarToken({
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

  const token = await gerarToken({
    userId: usuario.id,
    email: usuario.email,
    role: usuario.role,
    nome: usuario.nome,
  });

  res.json({ token, role: usuario.role, nome: usuario.nome });
});

router.post("/auth/logout", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    await db.delete(sessoesTable).where(eq(sessoesTable.token, auth.slice(7)));
  }
  res.json({ ok: true });
});

router.post("/auth/verificar-senha", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Não autenticado" });
    return;
  }
  const session = await validarToken(auth.slice(7));
  if (!session) {
    res.status(401).json({ error: "Sessão expirada" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Apenas administradores podem usar esta função" });
    return;
  }
  const { senha } = req.body as { senha?: string };
  if (!senha) {
    res.status(400).json({ error: "Senha obrigatória" });
    return;
  }
  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.id, session.userId))
    .limit(1);
  if (!usuario?.senhaHash) {
    res.status(400).json({ error: "Usuário sem senha definida" });
    return;
  }
  const valida = await bcrypt.compare(senha, usuario.senhaHash);
  if (!valida) {
    res.status(401).json({ error: "Senha incorreta" });
    return;
  }
  res.json({ ok: true });
});

export default router;
