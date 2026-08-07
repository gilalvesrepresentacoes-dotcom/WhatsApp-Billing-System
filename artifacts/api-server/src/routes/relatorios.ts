import { Router } from "express";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, faturasTable, clientesTable } from "@workspace/db";
import { requireAuth } from "../middleware";

const router = Router();
router.use(requireAuth);

// ── Helpers ────────────────────────────────────────────────────────────────────

const MONTH_LABELS: Record<string, string> = {
  "01": "Jan", "02": "Fev", "03": "Mar", "04": "Abr",
  "05": "Mai", "06": "Jun", "07": "Jul", "08": "Ago",
  "09": "Set", "10": "Out", "11": "Nov", "12": "Dez",
};

function labelMes(key: string): string {
  const [ano, m] = key.split("-");
  return `${MONTH_LABELS[m] ?? m}/${ano?.slice(2)}`;
}

function labelDia(dateStr: string): string {
  const [ano, m, d] = dateStr.split("-");
  return `${d}/${m}/${ano}`;
}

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

// ── Relatório de Recebimentos ──────────────────────────────────────────────────
router.get("/relatorios/recebimentos", async (req, res): Promise<void> => {
  const { dataInicio, dataFim, clienteId, agrupamento = "dia" } = req.query as {
    dataInicio?: string; dataFim?: string; clienteId?: string; agrupamento?: string;
  };

  const [allFaturas, clientes] = await Promise.all([
    db.select().from(faturasTable),
    db.select().from(clientesTable),
  ]);
  const clienteMap = Object.fromEntries(clientes.map((c) => [c.id, c.nome]));

  // Determina intervalo padrão: mês atual
  const hoje = new Date();
  const defaultInicio = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
  const ultimoDia = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const defaultFim = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`;

  const inicio = dataInicio ?? defaultInicio;
  const fim = dataFim ?? defaultFim;
  const cId = clienteId ? parseInt(clienteId, 10) : undefined;

  function toDateStr(d: Date): string {
    return d.toISOString().substring(0, 10);
  }

  // Filtra apenas faturas pagas no período
  const pagas = allFaturas.filter((f) => {
    if (f.status !== "pago") return false;
    if (!f.dataPagamento) return false;
    const dp = toDateStr(f.dataPagamento);
    if (dp < inicio || dp > fim) return false;
    if (cId !== undefined && f.clienteId !== cId) return false;
    return true;
  });

  // Monta linhas enriquecidas
  const linhas = pagas.map((f) => {
    const dp = toDateStr(f.dataPagamento!);

    const venc = new Date(f.vencimento + "T00:00:00");
    const pago = new Date(dp + "T00:00:00");
    const diasAtraso = Math.max(0, Math.floor((pago.getTime() - venc.getTime()) / 86400000));

    return {
      id: f.id,
      clienteId: f.clienteId,
      clienteNome: clienteMap[f.clienteId] ?? "Desconhecido",
      descricao: f.descricao ?? null,
      valor: parseFloat(f.valor),
      pagoR: f.pagoR ? parseFloat(f.pagoR) : null,
      descontoR: f.descontoR ? parseFloat(f.descontoR) : null,
      multaR: f.multaR ? parseFloat(f.multaR) : null,
      jurosR: f.jurosR ? parseFloat(f.jurosR) : null,
      acrescimoR: f.acrescimoR ? parseFloat(f.acrescimoR) : null,
      dataPagamento: dp,
      vencimento: f.vencimento,
      formaPagamento: f.formaPagamento ?? null,
      categoria: f.categoria ?? null,
      numeroPedido: f.numeroPedido ?? null,
      parcelaAtual: f.parcelaAtual ?? null,
      parcelaTotal: f.parcelaTotal ?? null,
      referente: f.descricao ?? null,
      diasAtraso,
      caixaConta: f.caixaConta ?? null,
      detalhePagamento: f.detalhePagamento ?? null,
      nossoNumero: f.nossoNumero ?? null,
    };
  }).sort((a, b) => a.dataPagamento.localeCompare(b.dataPagamento));

  // Totais
  // valorTotal = valor da fatura + multas + juros (o que realmente foi recebido)
  const valorTotal = (l: (typeof linhas)[number]) => l.valor + (l.multaR ?? 0) + (l.jurosR ?? 0);
  const totalRecebido = linhas.reduce((s, l) => s + valorTotal(l), 0);
  const totalLiquido = linhas.reduce((s, l) => s + (l.pagoR ?? valorTotal(l)), 0);
  const totalDescontos = linhas.reduce((s, l) => s + (l.descontoR ?? 0), 0);
  const totalMultas = linhas.reduce((s, l) => s + (l.multaR ?? 0), 0);
  const totalJuros = linhas.reduce((s, l) => s + (l.jurosR ?? 0), 0);
  const totalAcrescimos = linhas.reduce((s, l) => s + (l.acrescimoR ?? 0), 0);
  const valores = linhas.map((l) => valorTotal(l));
  const quantDias = (() => {
    const d1 = new Date(inicio + "T00:00:00");
    const d2 = new Date(fim + "T00:00:00");
    return Math.max(1, Math.floor((d2.getTime() - d1.getTime()) / 86400000) + 1);
  })();

  const totais = {
    totalRecebido: round2(totalRecebido),
    quantidadeFaturas: linhas.length,
    ticketMedio: linhas.length > 0 ? round2(totalRecebido / linhas.length) : 0,
    maiorRecebimento: valores.length > 0 ? round2(Math.max(...valores)) : 0,
    menorRecebimento: valores.length > 0 ? round2(Math.min(...valores)) : 0,
    totalDescontos: round2(totalDescontos),
    totalMultas: round2(totalMultas),
    totalJuros: round2(totalJuros),
    totalAcrescimos: round2(totalAcrescimos),
    totalLiquidoRecebido: round2(totalLiquido),
    mediaRecebimentosDia: linhas.length > 0 ? round2(totalRecebido / quantDias) : null,
  };

  // Agrupamento
  const grupoMap: Record<string, { total: number; quantidade: number; label: string }> = {};

  for (const l of linhas) {
    let chave: string;
    let label: string;

    if (agrupamento === "mes") {
      chave = l.dataPagamento.substring(0, 7);
      label = labelMes(chave);
    } else if (agrupamento === "cliente") {
      chave = String(l.clienteId);
      label = l.clienteNome;
    } else if (agrupamento === "forma_pagamento") {
      chave = l.formaPagamento ?? "Não informado";
      label = l.formaPagamento ?? "Não informado";
    } else {
      // dia (default)
      chave = l.dataPagamento;
      label = labelDia(l.dataPagamento);
    }

    if (!grupoMap[chave]) grupoMap[chave] = { total: 0, quantidade: 0, label };
    grupoMap[chave].total += valorTotal(l);
    grupoMap[chave].quantidade++;
  }

  const grupos = Object.entries(grupoMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, g]) => ({
      chave,
      label: g.label,
      total: round2(g.total),
      quantidade: g.quantidade,
      percentual: totalRecebido > 0 ? round2((g.total / totalRecebido) * 100) : 0,
    }));

  res.json({ dataInicio: inicio, dataFim: fim, agrupamento, totais, linhas, grupos });
});

// ── Baixas automáticas InfinitePay ─────────────────────────────────────────────
router.get("/relatorios/infinitepay-baixas", async (req, res): Promise<void> => {
  const { dataInicio, dataFim } = req.query as { dataInicio?: string; dataFim?: string };

  const hoje = new Date();
  const defaultInicio = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
  const ultimoDia = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const defaultFim = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`;

  const inicio = dataInicio ?? defaultInicio;
  const fim    = dataFim   ?? defaultFim;

  const [baixasFaturas, clientes] = await Promise.all([
    db.select().from(faturasTable).where(
      and(
        eq(faturasTable.status, "pago"),
        isNotNull(faturasTable.infinitepayStatus)
      )
    ),
    db.select().from(clientesTable),
  ]);

  const clienteMap = Object.fromEntries(clientes.map((c) => [c.id, c.nome]));

  function toDateStr(d: Date): string {
    return d.toISOString().substring(0, 10);
  }

  // Filtra pelo intervalo de dataPagamento
  const noPeriodo = baixasFaturas.filter((f) => {
    if (!f.dataPagamento) return false;
    const dp = toDateStr(f.dataPagamento);
    return dp >= inicio && dp <= fim;
  });

  const METHOD_LABELS: Record<string, string> = {
    pix: "PIX", credit: "Crédito", credit_card: "Crédito",
    debit: "Débito", debit_card: "Débito", pago: "Pago (manual)",
  };

  // Linhas enriquecidas
  const linhas = noPeriodo.map((f) => {
    const dp = toDateStr(f.dataPagamento!);
    const venc = new Date(f.vencimento + "T00:00:00");
    const pago = new Date(dp + "T00:00:00");
    const diasAtraso = Math.max(0, Math.floor((pago.getTime() - venc.getTime()) / 86400000));
    const rawMethod = f.infinitepayStatus ?? "pago";
    return {
      id: f.id,
      clienteId: f.clienteId,
      clienteNome: clienteMap[f.clienteId] ?? "Desconhecido",
      descricao: f.descricao ?? null,
      numeroPedido: f.numeroPedido ?? null,
      valor: parseFloat(f.valor),
      pagoR: f.pagoR ? parseFloat(f.pagoR) : null,
      dataPagamento: dp,
      vencimento: f.vencimento,
      captureMethod: rawMethod,
      captureMethodLabel: METHOD_LABELS[rawMethod.toLowerCase()] ?? rawMethod,
      diasAtraso,
    };
  }).sort((a, b) => b.dataPagamento.localeCompare(a.dataPagamento));

  // KPIs gerais
  const totalRecebido   = round2(linhas.reduce((s, l) => s + (l.pagoR ?? l.valor), 0));
  const quantidadeBaixas = linhas.length;
  const ticketMedio     = quantidadeBaixas > 0 ? round2(totalRecebido / quantidadeBaixas) : 0;

  // Breakdown por método de captura
  const metodoMap: Record<string, { label: string; count: number; total: number }> = {};
  for (const l of linhas) {
    const m = l.captureMethod.toLowerCase();
    const label = METHOD_LABELS[m] ?? l.captureMethod;
    if (!metodoMap[m]) metodoMap[m] = { label, count: 0, total: 0 };
    metodoMap[m].count++;
    metodoMap[m].total = round2(metodoMap[m].total + (l.pagoR ?? l.valor));
  }
  const porMetodo = Object.entries(metodoMap).map(([method, v]) => ({ method, ...v }));

  res.json({
    dataInicio: inicio,
    dataFim: fim,
    totais: { totalRecebido, quantidadeBaixas, ticketMedio, porMetodo },
    linhas,
  });
});

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export default router;
