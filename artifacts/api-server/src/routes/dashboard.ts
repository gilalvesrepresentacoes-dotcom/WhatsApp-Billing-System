import { Router } from "express";
import { db, faturasTable, clientesTable, enviosTable } from "@workspace/db";
import { eq, inArray, desc } from "drizzle-orm";
import { requireAuth } from "../middleware";

const router = Router();
router.use(requireAuth);

router.get("/dashboard/stats", async (req, res): Promise<void> => {
  const faturas = await db.select().from(faturasTable);
  const clientes = await db.select().from(clientesTable);
  const envios = await db.select().from(enviosTable);

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  let totalPendente = 0;
  let totalAtrasado = 0;
  let pendentes = 0;
  let atrasadas = 0;
  let pagas = 0;

  for (const f of faturas) {
    const valor = parseFloat(f.valor);
    if (f.status === "pago") {
      pagas++;
    } else {
      const venc = new Date(f.vencimento + "T00:00:00");
      const isAtrasado = venc.getTime() < hoje.getTime();
      if (isAtrasado) {
        atrasadas++;
        totalAtrasado += valor;
        totalPendente += valor;
      } else {
        pendentes++;
        totalPendente += valor;
      }
    }
  }

  res.json({
    totalClientes: clientes.length,
    totalFaturas: faturas.length,
    faturasPendentes: pendentes,
    faturasAtrasadas: atrasadas,
    faturasPagas: pagas,
    valorTotalPendente: totalPendente,
    valorTotalAtrasado: totalAtrasado,
    totalEnvios: envios.length,
  });
});

router.get("/dashboard/faturas-por-status", async (req, res): Promise<void> => {
  const faturas = await db.select().from(faturasTable);

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const counts: Record<string, { count: number; valor: number }> = {
    pendente: { count: 0, valor: 0 },
    atrasado: { count: 0, valor: 0 },
    pago: { count: 0, valor: 0 },
  };

  for (const f of faturas) {
    const valor = parseFloat(f.valor);
    if (f.status === "pago") {
      counts.pago.count++;
      counts.pago.valor += valor;
    } else {
      const venc = new Date(f.vencimento + "T00:00:00");
      const isAtrasado = venc.getTime() < hoje.getTime();
      const key = isAtrasado ? "atrasado" : "pendente";
      counts[key].count++;
      counts[key].valor += valor;
    }
  }

  res.json(
    Object.entries(counts).map(([status, data]) => ({
      status,
      count: data.count,
      valor: data.valor,
    }))
  );
});

router.get("/dashboard/envios-recentes", async (req, res): Promise<void> => {
  const envios = await db
    .select()
    .from(enviosTable)
    .orderBy(desc(enviosTable.criadoEm))
    .limit(10);

  res.json(envios.map((e) => ({ ...e, criadoEm: e.criadoEm.toISOString() })));
});

router.get("/dashboard/maiores-devedores", async (req, res): Promise<void> => {
  const faturas = await db
    .select()
    .from(faturasTable)
    .where(inArray(faturasTable.status, ["pendente", "atrasado"]));

  const clientes = await db.select().from(clientesTable);
  const clienteMap = Object.fromEntries(clientes.map((c) => [c.id, c.nome]));

  const devedores: Record<number, { clienteId: number; clienteNome: string; totalDevido: number; quantidadeFaturas: number }> = {};

  for (const f of faturas) {
    if (!devedores[f.clienteId]) {
      devedores[f.clienteId] = {
        clienteId: f.clienteId,
        clienteNome: clienteMap[f.clienteId] ?? "Desconhecido",
        totalDevido: 0,
        quantidadeFaturas: 0,
      };
    }
    devedores[f.clienteId].totalDevido += parseFloat(f.valor);
    devedores[f.clienteId].quantidadeFaturas++;
  }

  const sorted = Object.values(devedores)
    .sort((a, b) => b.totalDevido - a.totalDevido)
    .slice(0, 10);

  res.json(sorted);
});

export default router;
