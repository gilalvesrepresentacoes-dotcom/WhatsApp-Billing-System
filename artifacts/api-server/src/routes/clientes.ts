import { Router } from "express";
import { eq, desc } from "drizzle-orm";
import { requireAdmin, requireAuth, requireDeletePermission } from "../middleware";
import { db, clientesTable, historicoMensagensTable } from "@workspace/db";
import {
  ListClientesQueryParams,
  CreateClienteBody,
  GetClienteParams,
  UpdateClienteParams,
  UpdateClienteBody,
  DeleteClienteParams,
  ListHistoricoMensagensParams,
  RegistrarHistoricoMensagemParams,
  RegistrarHistoricoMensagemBody,
} from "@workspace/api-zod";

const router = Router();
router.use(requireAuth);

router.get("/clientes", async (req, res): Promise<void> => {
  const query = ListClientesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  let results = await db.select().from(clientesTable).orderBy(clientesTable.nome);

  if (query.data.search) {
    const search = query.data.search.toLowerCase();
    results = results.filter(
      (c) =>
        c.nome.toLowerCase().includes(search) ||
        (c.codigoExterno && c.codigoExterno.toLowerCase().includes(search)) ||
        (c.telefone && c.telefone.includes(search)) ||
        (c.cnpj && c.cnpj.includes(search)) ||
        (c.documento && c.documento.includes(search))
    );
  }

  res.json(results.map((c) => ({
    ...c,
    createdAt: c.createdAt.toISOString(),
  })));
});

router.post("/clientes", async (req, res): Promise<void> => {
  const parsed = CreateClienteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { limiteCredito: lc1, ...rest1 } = parsed.data;
  const [cliente] = await db
    .insert(clientesTable)
    .values({ ...rest1, ...(lc1 != null ? { limiteCredito: String(lc1) } : {}) })
    .returning();
  res.status(201).json({ ...cliente, createdAt: cliente.createdAt.toISOString() });
});

router.get("/clientes/:id", async (req, res): Promise<void> => {
  const params = GetClienteParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, params.data.id));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  res.json({ ...cliente, createdAt: cliente.createdAt.toISOString() });
});

router.patch("/clientes/:id", async (req, res): Promise<void> => {
  const params = UpdateClienteParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateClienteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { limiteCredito: lc2, ...rest2 } = parsed.data;
  const [cliente] = await db
    .update(clientesTable)
    .set({ ...rest2, ...(lc2 != null ? { limiteCredito: String(lc2) } : {}) })
    .where(eq(clientesTable.id, params.data.id))
    .returning();

  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  res.json({ ...cliente, createdAt: cliente.createdAt.toISOString() });
});

router.delete("/clientes/:id", requireDeletePermission, async (req, res): Promise<void> => {
  const params = DeleteClienteParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [cliente] = await db
    .delete(clientesTable)
    .where(eq(clientesTable.id, params.data.id))
    .returning();

  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  res.sendStatus(204);
});

router.get("/clientes/:id/historico", async (req, res): Promise<void> => {
  const params = ListHistoricoMensagensParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, params.data.id));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const rows = await db
    .select()
    .from(historicoMensagensTable)
    .where(eq(historicoMensagensTable.clienteId, params.data.id))
    .orderBy(desc(historicoMensagensTable.criadoEm));

  res.json(rows.map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString() })));
});

router.post("/clientes/:id/historico", async (req, res): Promise<void> => {
  const params = RegistrarHistoricoMensagemParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const body = RegistrarHistoricoMensagemBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, params.data.id));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const [row] = await db
    .insert(historicoMensagensTable)
    .values({
      clienteId: params.data.id,
      clienteNome: cliente.nome,
      faturaId: body.data.faturaId ?? null,
      tipoMensagem: body.data.tipoMensagem,
      mensagem: body.data.mensagem,
    })
    .returning();

  res.status(201).json({ ...row, criadoEm: row.criadoEm.toISOString() });
});

export default router;
