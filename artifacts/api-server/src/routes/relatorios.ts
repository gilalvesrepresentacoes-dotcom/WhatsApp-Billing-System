import { Router } from "express";
import { db, faturasTable, clientesTable } from "@workspace/db";
import { requireAuth } from "../middleware";

const router = Router();
router.use(requireAuth);

router.get("/relatorios/stats", async (req, res): Promise<void> => {
  const faturas = await db.select().from(faturasTable);
  const clientes = await db.select().from(clientesTable);
  const clienteMap = Object.fromEntries(clientes.map((c) => [c.id, c.nome]));

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  // ── Summary totals ─────────────────────────────────────────────────────────
  let totalRecebido = 0;
  let totalPendente = 0;
  let totalAtrasado = 0;
  let countPago = 0;

  // ── Receita mensal (last 12 calendar months) ───────────────────────────────
  const receitaMap: Record<string, { recebido: number; emitido: number }> = {};
  for (let i = 11; i >= 0; i--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    receitaMap[key] = { recebido: 0, emitido: 0 };
  }

  // ── Aging buckets for overdue invoices ────────────────────────────────────
  const aging: Record<string, { count: number; valor: number }> = {
    "1-30 dias": { count: 0, valor: 0 },
    "31-60 dias": { count: 0, valor: 0 },
    "61-90 dias": { count: 0, valor: 0 },
    "+90 dias": { count: 0, valor: 0 },
  };

  // ── Top devedores ─────────────────────────────────────────────────────────
  const devedores: Record<number, { clienteId: number; clienteNome: string; totalDevido: number; quantidadeFaturas: number }> = {};

  for (const f of faturas) {
    const valor = parseFloat(f.valor);
    const emissaoKey = f.emissao
      ? f.emissao.substring(0, 7)
      : f.vencimento.substring(0, 7);

    if (f.status === "pago") {
      countPago++;
      totalRecebido += valor;
      const pagoKey = f.dataPagamento
        ? f.dataPagamento.toISOString().substring(0, 7)
        : emissaoKey;
      if (receitaMap[pagoKey]) receitaMap[pagoKey].recebido += valor;
    } else {
      const venc = new Date(f.vencimento + "T00:00:00");
      const isAtrasado = venc.getTime() < hoje.getTime();
      if (isAtrasado) {
        totalAtrasado += valor;
        totalPendente += valor;
        const dias = Math.floor((hoje.getTime() - venc.getTime()) / 86_400_000);
        const bucket =
          dias <= 30 ? "1-30 dias" : dias <= 60 ? "31-60 dias" : dias <= 90 ? "61-90 dias" : "+90 dias";
        aging[bucket].count++;
        aging[bucket].valor += valor;

        if (!devedores[f.clienteId]) {
          devedores[f.clienteId] = {
            clienteId: f.clienteId,
            clienteNome: clienteMap[f.clienteId] ?? "Desconhecido",
            totalDevido: 0,
            quantidadeFaturas: 0,
          };
        }
        devedores[f.clienteId].totalDevido += valor;
        devedores[f.clienteId].quantidadeFaturas++;
      } else {
        totalPendente += valor;
      }
    }

    // Emissão bucket for the "emitido" series
    if (receitaMap[emissaoKey] !== undefined) {
      receitaMap[emissaoKey].emitido += valor;
    }
  }

  const taxaCobranca =
    faturas.length === 0 ? 0 : Math.round((countPago / faturas.length) * 100);

  const receitaMensal = Object.entries(receitaMap).map(([mes, v]) => ({
    mes,
    recebido: Math.round(v.recebido * 100) / 100,
    emitido: Math.round(v.emitido * 100) / 100,
  }));

  const agingBuckets = Object.entries(aging).map(([faixa, v]) => ({
    faixa,
    count: v.count,
    valor: Math.round(v.valor * 100) / 100,
  }));

  const topDevedores = Object.values(devedores)
    .sort((a, b) => b.totalDevido - a.totalDevido)
    .slice(0, 8)
    .map((d) => ({ ...d, totalDevido: Math.round(d.totalDevido * 100) / 100 }));

  res.json({
    taxaCobranca,
    totalRecebido: Math.round(totalRecebido * 100) / 100,
    totalPendente: Math.round(totalPendente * 100) / 100,
    totalAtrasado: Math.round(totalAtrasado * 100) / 100,
    receitaMensal,
    agingBuckets,
    topDevedores,
  });
});

export default router;
