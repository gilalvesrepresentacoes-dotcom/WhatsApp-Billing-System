import { Router } from "express";
import { eq, ilike, or } from "drizzle-orm";
import { db, clientesTable } from "@workspace/db";
import {
  ListClientesQueryParams,
  CreateClienteBody,
  GetClienteParams,
  UpdateClienteParams,
  UpdateClienteBody,
  DeleteClienteParams,
} from "@workspace/api-zod";

const router = Router();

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
        (c.telefone && c.telefone.includes(search)) ||
        (c.cnpj && c.cnpj.includes(search))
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

  const [cliente] = await db.insert(clientesTable).values(parsed.data).returning();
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

  const [cliente] = await db
    .update(clientesTable)
    .set(parsed.data)
    .where(eq(clientesTable.id, params.data.id))
    .returning();

  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  res.json({ ...cliente, createdAt: cliente.createdAt.toISOString() });
});

router.delete("/clientes/:id", async (req, res): Promise<void> => {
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

export default router;
