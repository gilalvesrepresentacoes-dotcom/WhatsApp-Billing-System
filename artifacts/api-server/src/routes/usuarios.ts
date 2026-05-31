import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { db, usuariosTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { invalidarTokensUsuario, validarToken, gerarInviteToken } from "./auth";

const router = Router();

async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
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
    res.status(403).json({ error: "Acesso restrito ao administrador" });
    return;
  }
  next();
}

router.get("/usuarios", requireAdmin, async (_req, res): Promise<void> => {
  const usuarios = await db
    .select({
      id: usuariosTable.id,
      email: usuariosTable.email,
      nome: usuariosTable.nome,
      role: usuariosTable.role,
      podeExcluir: usuariosTable.podeExcluir,
      ativo: usuariosTable.ativo,
      primeiroAcesso: usuariosTable.senhaHash,
      createdAt: usuariosTable.createdAt,
    })
    .from(usuariosTable)
    .orderBy(usuariosTable.createdAt);

  res.json(
    usuarios.map((u) => ({
      ...u,
      primeiroAcesso: !u.primeiroAcesso,
      createdAt: u.createdAt.toISOString(),
    })),
  );
});

router.post("/usuarios", requireAdmin, async (req, res): Promise<void> => {
  const { email, nome, role } = req.body as { email?: string; nome?: string; role?: string };

  if (!email || !nome) {
    res.status(400).json({ error: "Email e nome são obrigatórios" });
    return;
  }

  const emailNorm = email.toLowerCase().trim();
  const [existing] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.email, emailNorm))
    .limit(1);

  if (existing) {
    res.status(409).json({ error: "Email já cadastrado" });
    return;
  }

  const { inviteToken, inviteTokenExpiry } = gerarInviteToken();

  const [criado] = await db
    .insert(usuariosTable)
    .values({
      email: emailNorm,
      nome: nome.trim(),
      role: role === "admin" ? "admin" : "usuario",
      inviteToken,
      inviteTokenExpiry,
    })
    .returning();

  res.status(201).json({
    id: criado.id,
    email: criado.email,
    nome: criado.nome,
    role: criado.role,
    ativo: criado.ativo,
    primeiroAcesso: true,
    inviteToken,
    createdAt: criado.createdAt.toISOString(),
  });
});

router.patch("/usuarios/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const { nome, role, ativo, podeExcluir } = req.body as { nome?: string; role?: string; ativo?: boolean; podeExcluir?: boolean };

  const updates: Partial<typeof usuariosTable.$inferInsert> = {};
  if (nome !== undefined) updates.nome = nome.trim();
  if (role !== undefined) updates.role = role === "admin" ? "admin" : "usuario";
  if (podeExcluir !== undefined) updates.podeExcluir = podeExcluir;
  if (ativo !== undefined) {
    updates.ativo = ativo;
    if (!ativo) invalidarTokensUsuario(id);
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "Nenhum campo para atualizar" });
    return;
  }

  const [updated] = await db
    .update(usuariosTable)
    .set(updates)
    .where(eq(usuariosTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Usuário não encontrado" });
    return;
  }

  res.json({
    id: updated.id,
    email: updated.email,
    nome: updated.nome,
    role: updated.role,
    podeExcluir: updated.podeExcluir,
    ativo: updated.ativo,
    primeiroAcesso: !updated.senhaHash,
    createdAt: updated.createdAt.toISOString(),
  });
});

router.post("/usuarios/:id/resetar-senha", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);

  const { inviteToken, inviteTokenExpiry } = gerarInviteToken();

  const [updated] = await db
    .update(usuariosTable)
    .set({ senhaHash: null, inviteToken, inviteTokenExpiry })
    .where(eq(usuariosTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Usuário não encontrado" });
    return;
  }

  await invalidarTokensUsuario(id);
  res.json({ ok: true, inviteToken });
});

router.delete("/usuarios/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);

  const [deleted] = await db
    .delete(usuariosTable)
    .where(eq(usuariosTable.id, id))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Usuário não encontrado" });
    return;
  }

  await invalidarTokensUsuario(id);
  res.json({ ok: true });
});

router.patch("/usuarios/:id/senha", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const { senhaAtual, senhaNova } = req.body as { senhaAtual?: string; senhaNova?: string };

  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Não autenticado" });
    return;
  }
  const session = await validarToken(auth.slice(7));
  if (!session || session.userId !== id) {
    res.status(403).json({ error: "Sem permissão" });
    return;
  }

  if (!senhaNova || senhaNova.length < 6) {
    res.status(400).json({ error: "A nova senha deve ter pelo menos 6 caracteres" });
    return;
  }

  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(eq(usuariosTable.id, id))
    .limit(1);

  if (!usuario) {
    res.status(404).json({ error: "Usuário não encontrado" });
    return;
  }

  if (usuario.senhaHash) {
    if (!senhaAtual) {
      res.status(400).json({ error: "Senha atual obrigatória" });
      return;
    }
    const valida = await bcrypt.compare(senhaAtual, usuario.senhaHash);
    if (!valida) {
      res.status(401).json({ error: "Senha atual incorreta" });
      return;
    }
  }

  const hash = await bcrypt.hash(senhaNova, 10);
  await db.update(usuariosTable).set({ senhaHash: hash }).where(eq(usuariosTable.id, id));

  res.json({ ok: true });
});

export default router;
