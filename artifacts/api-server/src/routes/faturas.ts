import { Router } from "express";
import { eq, and, or, gte, lte, inArray, desc, isNull, isNotNull } from "drizzle-orm";
import { requireAdmin, requireAuth, requireDeletePermission } from "../middleware";
import { db, faturasTable, clientesTable, configuracoesTable, enviosTable, pixExtracoesTable } from "@workspace/db";
import { emitirBoleto, cancelarBoleto, isCoraConfigured } from "../services/cora";
import { criarOuAtualizarPixCoraLink } from "../lib/pix-cora-helper";
import { emitirLinkInfinitepayParaFatura } from "./infinitepay";
import {
  ListFaturasQueryParams,
  CreateFaturaBody,
  GetFaturaParams,
  UpdateFaturaParams,
  UpdateFaturaBody,
  DeleteFaturaParams,
  PagarFaturaParams,
  MarcarPagoLoteBody,
} from "@workspace/api-zod";

const router = Router();
router.use(requireAuth);

function calcDiasAtraso(vencimento: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = new Date(vencimento + "T00:00:00");
  const diff = hoje.getTime() - venc.getTime();
  return diff > 0 ? Math.floor(diff / (1000 * 60 * 60 * 24)) : 0;
}

function calcDiasParaVencer(vencimento: string): number | null {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = new Date(vencimento + "T00:00:00");
  const diff = venc.getTime() - hoje.getTime();
  return diff >= 0 ? Math.floor(diff / (1000 * 60 * 60 * 24)) : null;
}

type UltimaAcaoMap = Map<number, { tipoMensagem: string; criadoEm: Date }>;

type ClienteMap = Map<number, typeof clientesTable.$inferSelect>;

async function enrichFatura(
  f: typeof faturasTable.$inferSelect,
  ultimaAcaoMap?: UltimaAcaoMap,
  clienteMap?: ClienteMap,
) {
  const cliente = clienteMap
    ? clienteMap.get(f.clienteId)
    : await db.select().from(clientesTable).where(eq(clientesTable.id, f.clienteId)).then(([r]) => r);

  // Status calculado dinamicamente: "pago" vem do banco; os demais são derivados da data
  const status = f.status === "pago"
    ? "pago"
    : calcDiasAtraso(f.vencimento) > 0 ? "atrasado" : "pendente";

  const diasAtraso = status !== "pago" ? calcDiasAtraso(f.vencimento) : 0;
  const diasParaVencer = status !== "pago" ? calcDiasParaVencer(f.vencimento) : null;

  // Última ação: usa o mapa pré-carregado (batch) ou faz query individual
  let ultimaAcao: { tipoMensagem: string; criadoEm: Date } | undefined;
  if (ultimaAcaoMap) {
    ultimaAcao = ultimaAcaoMap.get(f.id);
  } else {
    const [envio] = await db
      .select({ tipoMensagem: enviosTable.tipoMensagem, criadoEm: enviosTable.criadoEm })
      .from(enviosTable)
      .where(eq(enviosTable.faturaId, f.id))
      .orderBy(desc(enviosTable.criadoEm))
      .limit(1);
    ultimaAcao = envio;
  }

  return {
    ...f,
    status,
    valor: parseFloat(f.valor),
    pagoR: f.pagoR ? parseFloat(f.pagoR) : null,
    descontoR: f.descontoR ? parseFloat(f.descontoR) : null,
    abatimentoR: f.abatimentoR ? parseFloat(f.abatimentoR) : null,
    multaR: f.multaR ? parseFloat(f.multaR) : null,
    multaPercent: f.multaPercent ? parseFloat(f.multaPercent) : null,
    jurosR: f.jurosR ? parseFloat(f.jurosR) : null,
    jurosMensalPercent: f.jurosMensalPercent ? parseFloat(f.jurosMensalPercent) : null,
    acrescimoR: f.acrescimoR ? parseFloat(f.acrescimoR) : null,
    clienteNome: cliente?.nome ?? "Desconhecido",
    clienteTelefone: cliente?.telefone ?? "",
    diasAtraso,
    diasParaVencer,
    dataPagamento: f.dataPagamento ? f.dataPagamento.toISOString() : null,
    createdAt: f.createdAt.toISOString(),
    ultimaAcaoEm: ultimaAcao ? ultimaAcao.criadoEm.toISOString() : null,
    ultimaAcaoTipo: ultimaAcao ? ultimaAcao.tipoMensagem : null,
  };
}

function getBaseUrl(): string {
  const domains = process.env["REPLIT_DOMAINS"] ?? "";
  const primaryDomain = domains.split(",")[0]?.trim();
  return primaryDomain
    ? `https://${primaryDomain}`
    : `http://localhost:${process.env["PORT"] ?? "8080"}`;
}

async function enrichFaturas(rows: (typeof faturasTable.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const clienteIds = [...new Set(rows.map((r) => r.clienteId))];

  // Busca todos os clientes em uma única query (elimina N+1)
  const [clientesRows, envios] = await Promise.all([
    clienteIds.length > 0
      ? db.select().from(clientesTable).where(inArray(clientesTable.id, clienteIds))
      : Promise.resolve([]),
    // Busca último envio por fatura em uma única query
    db
      .select({ faturaId: enviosTable.faturaId, tipoMensagem: enviosTable.tipoMensagem, criadoEm: enviosTable.criadoEm })
      .from(enviosTable)
      .where(inArray(enviosTable.faturaId, ids))
      .orderBy(desc(enviosTable.criadoEm)),
  ]);

  const clienteMap: ClienteMap = new Map(clientesRows.map((c) => [c.id, c]));

  const ultimaAcaoMap: UltimaAcaoMap = new Map();
  for (const e of envios) {
    if (e.faturaId == null) continue;
    // Sempre sobrescreve — envios vêm em ordem crescente, o último fica como ação mais recente
    ultimaAcaoMap.set(e.faturaId, { tipoMensagem: e.tipoMensagem, criadoEm: e.criadoEm });
  }

  // Busca extrações PIX — vínculo explícito por faturaId OU auto-match por clienteId+valor+vencimento
  const [pixPorFaturaId, pixAutoMatch] = await Promise.all([
    db.select({ faturaId: pixExtracoesTable.faturaId, shortCode: pixExtracoesTable.shortCode })
      .from(pixExtracoesTable)
      .where(and(isNotNull(pixExtracoesTable.faturaId), inArray(pixExtracoesTable.faturaId, ids))),
    clienteIds.length > 0
      ? db.select({
          clienteId: pixExtracoesTable.clienteId,
          shortCode: pixExtracoesTable.shortCode,
          valor: pixExtracoesTable.valor,
          vencimento: pixExtracoesTable.vencimento,
        })
        .from(pixExtracoesTable)
        .where(and(
          isNull(pixExtracoesTable.faturaId),
          isNotNull(pixExtracoesTable.clienteId),
          isNotNull(pixExtracoesTable.shortCode),
          inArray(pixExtracoesTable.clienteId, clienteIds),
        ))
      : Promise.resolve([]),
  ]);

  const pixLinkMap = new Map<number, string>();
  // Vínculo explícito tem prioridade
  for (const p of pixPorFaturaId) {
    if (p.faturaId && p.shortCode && !pixLinkMap.has(p.faturaId)) {
      pixLinkMap.set(p.faturaId, `${getBaseUrl()}/api/px/${p.shortCode}`);
    }
  }
  // Auto-match: agrupa candidatos por clienteId
  const autoByCliente = new Map<number, Array<{ shortCode: string; valor: string | null; vencimento: string | null }>>();
  for (const p of pixAutoMatch) {
    if (!p.clienteId || !p.shortCode) continue;
    const list = autoByCliente.get(p.clienteId) ?? [];
    list.push({ shortCode: p.shortCode, valor: p.valor, vencimento: p.vencimento });
    autoByCliente.set(p.clienteId, list);
  }
  for (const row of rows) {
    if (pixLinkMap.has(row.id)) continue;
    const candidates = autoByCliente.get(row.clienteId);
    if (!candidates || candidates.length === 0) continue;

    const faturaValor = parseFloat(row.valor);
    const faturaVenc = String(row.vencimento ?? "").substring(0, 10);

    // Pontuação: valor match = 2pts, vencimento match = 1pt
    const scored = candidates.map((c) => {
      const valorOk = c.valor != null && Math.abs(parseFloat(c.valor) - faturaValor) < 0.01;
      const vencOk = c.vencimento != null && String(c.vencimento).substring(0, 10) === faturaVenc;
      return { ...c, score: (valorOk ? 2 : 0) + (vencOk ? 1 : 0) };
    });
    scored.sort((a, b) => b.score - a.score);

    const best = scored[0];
    // Usa se algum critério bateu, ou se é a única extração do cliente (fallback)
    if (best.score > 0 || candidates.length === 1) {
      pixLinkMap.set(row.id, `${getBaseUrl()}/api/px/${best.shortCode}`);
    }
  }

  return Promise.all(rows.map(async (r) => {
    const base = await enrichFatura(r, ultimaAcaoMap, clienteMap);
    return { ...base, pixExtracaoLink: pixLinkMap.get(r.id) ?? null };
  }));
}

router.get("/faturas", async (req, res): Promise<void> => {
  const query = ListFaturasQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  // Filtros no SQL (evita trazer registros desnecessários do banco)
  const conditions = [];
  if (query.data.clienteId) conditions.push(eq(faturasTable.clienteId, query.data.clienteId));
  if (query.data.dataInicio)  conditions.push(gte(faturasTable.vencimento, query.data.dataInicio));
  if (query.data.dataFim)     conditions.push(lte(faturasTable.vencimento, query.data.dataFim));

  const rows = await db
    .select()
    .from(faturasTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(faturasTable.vencimento);

  let enriched = await enrichFaturas(rows);

  // Filtro de status aplicado após enriquecimento (status é calculado dinamicamente)
  if (query.data.status && query.data.status !== "todos") {
    enriched = enriched.filter((f) => f.status === query.data.status);
  }

  if (query.data.search) {
    const search = query.data.search.toLowerCase();
    enriched = enriched.filter(
      (f) =>
        f.clienteNome.toLowerCase().includes(search) ||
        (f.descricao && f.descricao.toLowerCase().includes(search)) ||
        (f.numeroNfe && f.numeroNfe.includes(search))
    );
  }

  res.json(enriched);
});

router.post("/faturas", async (req, res): Promise<void> => {
  const parsed = CreateFaturaBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [fatura] = await db.insert(faturasTable).values({
    ...parsed.data,
    valor: String(parsed.data.valor),
    multaR: parsed.data.multaR != null ? String(parsed.data.multaR) : undefined,
    jurosR: parsed.data.jurosR != null ? String(parsed.data.jurosR) : undefined,
  }).returning();

  // Auto-emissão Cora (assíncrona, sem bloquear a resposta)
  if (isCoraConfigured()) {
    try {
      const [config] = await db.select().from(configuracoesTable).limit(1);
      if (config?.coraAutoEmitir) {
        const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
        const resultado = await emitirBoleto({
          faturaId: fatura.id,
          valor: parseFloat(fatura.valor),
          vencimento: fatura.vencimento,
          clienteNome: cliente?.nome ?? "Desconhecido",
          clienteDocumento: cliente?.documento ?? cliente?.cnpj,
          clienteEmail: cliente?.email,
          descricao: fatura.descricao,
        });
        // Criar link PIX público (sem OTP) a partir do QR code da Cora
        let linkPagamentoFinal: string | null = resultado.boletoUrl ?? fatura.linkPagamento;
        if (resultado.pixQrCode) {
          try {
            linkPagamentoFinal = await criarOuAtualizarPixCoraLink({
              pixQrCode: resultado.pixQrCode,
              clienteNome: cliente?.nome ?? "Desconhecido",
              clienteId: cliente?.id ?? null,
              valor: parseFloat(fatura.valor),
              vencimento: fatura.vencimento,
              faturaId: fatura.id,
            });
          } catch (pixErr) {
            req.log.warn({ err: pixErr, faturaId: fatura.id }, "Falha ao criar link PIX Cora — usando boletoUrl");
          }
        }
        await db.update(faturasTable).set({
          coraInvoiceId: resultado.id,
          coraStatus: resultado.status,
          coraBoletoUrl: resultado.boletoUrl ?? null,
          coraBarcode: resultado.barcode ?? null,
          coraPixQrCode: resultado.pixQrCode ?? null,
          linkPagamento: linkPagamentoFinal,
        }).where(eq(faturasTable.id, fatura.id));
        req.log.info({ faturaId: fatura.id, coraId: resultado.id }, "Boleto Cora emitido automaticamente");
      }
    } catch (err) {
      req.log.warn({ err, faturaId: fatura.id }, "Erro na auto-emissão Cora (não bloqueia criação)");
    }
  }

  // Auto-emissão InfinitePay (assíncrona, sem bloquear a resposta)
  try {
    const [cfgCheck] = await db.select().from(configuracoesTable).limit(1);
    const handleEnv = process.env["INFINITEPAY_HANDLE"] ?? cfgCheck?.infinitepayHandle;
    if (handleEnv && cfgCheck?.infinitepayAutoEmitir) {
      void emitirLinkInfinitepayParaFatura(fatura.id).catch((err) =>
        req.log.warn({ err, faturaId: fatura.id }, "Erro na auto-emissão InfinitePay (não bloqueia criação)")
      );
    }
  } catch (_e) { /* não bloqueia */ }

  res.status(201).json(await enrichFatura(fatura));
});

router.get("/faturas/:id", async (req, res): Promise<void> => {
  const params = GetFaturaParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, params.data.id));
  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  res.json(await enrichFatura(fatura));
});

router.patch("/faturas/:id", async (req, res): Promise<void> => {
  const params = UpdateFaturaParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateFaturaBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const {
    valor: valorNum,
    descontoR: descontoRNum,
    abatimentoR: abatimentoRNum,
    multaPercent: multaPercentNum,
    multaR: multaRNum,
    jurosMensalPercent: jurosMensalPercentNum,
    jurosR: jurosRNum,
    acrescimoR: acrescimoRNum,
    pagoR: pagoRNum,
    dataPagamento: dataPagamentoStr,
    ...rest
  } = parsed.data;
  const updateData: Partial<typeof faturasTable.$inferInsert> = { ...rest };
  if (valorNum != null) updateData.valor = String(valorNum);
  if (descontoRNum != null) updateData.descontoR = String(descontoRNum);
  if (abatimentoRNum != null) updateData.abatimentoR = String(abatimentoRNum);
  if (multaPercentNum != null) updateData.multaPercent = String(multaPercentNum);
  if (multaRNum != null) updateData.multaR = String(multaRNum);
  if (jurosMensalPercentNum != null) updateData.jurosMensalPercent = String(jurosMensalPercentNum);
  if (jurosRNum != null) updateData.jurosR = String(jurosRNum);
  if (acrescimoRNum != null) updateData.acrescimoR = String(acrescimoRNum);
  if (pagoRNum !== undefined) {
    updateData.pagoR = pagoRNum != null ? String(pagoRNum) : null;
  }
  if (dataPagamentoStr !== undefined) {
    updateData.dataPagamento = dataPagamentoStr ? new Date(dataPagamentoStr) : null;
  }
  if (parsed.data.parcelaAtual != null) updateData.parcelaAtual = parsed.data.parcelaAtual;
  if (parsed.data.parcelaTotal != null) updateData.parcelaTotal = parsed.data.parcelaTotal;
  if (parsed.data.caixaConta != null) updateData.caixaConta = parsed.data.caixaConta;
  if (parsed.data.detalhePagamento != null) updateData.detalhePagamento = parsed.data.detalhePagamento;
  if (parsed.data.carteiraCnab != null) updateData.carteiraCnab = parsed.data.carteiraCnab;
  if (parsed.data.nossoNumero != null) updateData.nossoNumero = parsed.data.nossoNumero;
  if (parsed.data.numeroRemessa != null) updateData.numeroRemessa = parsed.data.numeroRemessa;
  if (parsed.data.dataRemessaCnab != null) updateData.dataRemessaCnab = parsed.data.dataRemessaCnab;
  if (parsed.data.descontoPagoAte != null) updateData.descontoPagoAte = parsed.data.descontoPagoAte;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (parsed.data.pixColaLink !== undefined) (updateData as any).pixColaLink = parsed.data.pixColaLink ?? null;

  const [fatura] = await db
    .update(faturasTable)
    .set(updateData)
    .where(eq(faturasTable.id, params.data.id))
    .returning();

  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  res.json(await enrichFatura(fatura));
});

router.delete("/faturas/:id", requireDeletePermission, async (req, res): Promise<void> => {
  const params = DeleteFaturaParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [fatura] = await db
    .delete(faturasTable)
    .where(eq(faturasTable.id, params.data.id))
    .returning();

  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  // Cancela boleto Cora associado (silencioso)
  if (fatura.coraInvoiceId && fatura.coraStatus !== "CANCELLED" && fatura.coraStatus !== "PAID") {
    cancelarBoleto(fatura.coraInvoiceId).catch((err) =>
      req.log.warn({ err, coraId: fatura.coraInvoiceId }, "Erro ao cancelar boleto Cora na exclusão")
    );
  }

  res.sendStatus(204);
});

router.post("/faturas/marcar-pago-lote", async (req, res): Promise<void> => {
  const body = MarcarPagoLoteBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const { ids } = body.data;
  if (ids.length === 0) {
    res.json({ atualizados: 0 });
    return;
  }

  const updated = await db
    .update(faturasTable)
    .set({ status: "pago", dataPagamento: new Date() })
    .where(inArray(faturasTable.id, ids))
    .returning();

  res.json({ atualizados: updated.length });
});

router.patch("/faturas/:id/pagar", async (req, res): Promise<void> => {
  const params = PagarFaturaParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [fatura] = await db
    .update(faturasTable)
    .set({ status: "pago", dataPagamento: new Date() })
    .where(eq(faturasTable.id, params.data.id))
    .returning();

  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  res.json(await enrichFatura(fatura));
});

export default router;
