import { Request, Response, NextFunction } from "express";
import { validarToken } from "./routes/auth";

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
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
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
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

export async function requireDeletePermission(req: Request, res: Response, next: NextFunction): Promise<void> {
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
  if (session.role !== "admin" && !session.podeExcluir) {
    res.status(403).json({ error: "Sem permissão para excluir. Solicite ao administrador." });
    return;
  }
  next();
}
