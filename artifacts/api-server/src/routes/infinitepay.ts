import { Router } from "express";
import { eq, inArray } from "drizzle-orm";
import { db, faturasTable, clientesTable, configuracoesTable } from "@workspace/db";
import { requireAuth } from "../middleware";
import {
  isInfinitepayConfigured,
  getInfinitepayHandle,
  emitirLinkInfinitepay,
  emitirLinkAgrupadoInfinitepay,
  calcularDetalhesEfetivos,
  obterHashEnderecoInfinitepay,
} from "../services/infinitepay";

// Cache em memória para links dinâmicos (evita chamada à API InfinitePay a cada clique)
// Chave: faturaId — expira após 30 minutos
const linkCache = new Map<number, { link: string; orderNsu: string; slug?: string; valorCentavos: number; expiresAt: number }>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

const router = Router();

router.get("/infinitepay/status", requireAuth, (_req, res): void => {
  const configurado = isInfinitepayConfigured();
  const handle = getInfinitepayHandle();
  res.json({ configurado, handle: handle ?? null });
});

router.post("/infinitepay/webhook", async (req, res): Promise<void> => {
  const body = req.body as {
    order_nsu?: string;
    invoice_slug?: string;
    paid_amount?: number;
    capture_method?: string;
  };

  req.log.info({ body }, "Webhook InfinitePay recebido");

  const orderNsu = body.order_nsu;
  const invoiceSlug = body.invoice_slug;

  if (!orderNsu && !invoiceSlug) {
    res.status(400).json({ error: "order_nsu ou invoice_slug obrigatório" });
    return;
  }

  // NSU agrupado: "grupo-id1_id2_...-timestamp"
  if (orderNsu && orderNsu.startsWith("grupo-")) {
    const withoutPrefix = orderNsu.slice("grupo-".length);
    const lastDash = withoutPrefix.lastIndexOf("-");
    const idsPart = lastDash > -1 ? withoutPrefix.slice(0, lastDash) : withoutPrefix;
    const ids = idsPart.split("_").map(Number).filter((n) => !isNaN(n) && n > 0);

    if (ids.length === 0) {
      req.log.warn({ orderNsu }, "InfinitePay webhook agrupado: nenhum ID parseado");
      res.json({ ok: true, aviso: "ids_invalidos" });
      return;
    }

    const faturas = await db
      .select()
      .from(faturasTable)
      .where(inArray(faturasTable.id, ids));

    const naopagas = faturas.filter((f) => f.status !== "pago");
    if (naopagas.length === 0) {
      res.json({ ok: true, aviso: "ja_pago" });
      return;
    }

    const dataPagamento = new Date();
    const statusVal = body.capture_method ?? "pago";
    const paidAmount = body.paid_amount ? String(body.paid_amount / 100) : null;
    const totalNaoPago = naopagas.reduce((s, f) => s + parseFloat(f.valor), 0);

    for (const f of naopagas) {
      const pagoR = paidAmount
        ? String((parseFloat(f.valor) / totalNaoPago) * (body.paid_amount! / 100))
        : f.valor;
      await db
        .update(faturasTable)
        .set({ status: "pago", dataPagamento, infinitepayStatus: statusVal, pagoR })
        .where(eq(faturasTable.id, f.id));
    }

    req.log.info({ faturaIds: naopagas.map((f) => f.id), orderNsu }, "InfinitePay baixa automática agrupada");
    res.json({ ok: true, baixadas: naopagas.length });
    return;
  }

  let fatura = null;

  if (orderNsu) {
    const rows = await db
      .select()
      .from(faturasTable)
      .where(eq(faturasTable.infinitepayOrderNsu, orderNsu))
      .limit(1);
    fatura = rows[0] ?? null;
  }

  if (!fatura && invoiceSlug) {
    const rows = await db
      .select()
      .from(faturasTable)
      .where(eq(faturasTable.infinitepaySlug, invoiceSlug))
      .limit(1);
    fatura = rows[0] ?? null;
  }

  if (!fatura) {
    req.log.warn({ orderNsu, invoiceSlug }, "InfinitePay webhook: fatura não encontrada");
    res.json({ ok: true, aviso: "fatura_nao_encontrada" });
    return;
  }

  if (fatura.status === "pago") {
    res.json({ ok: true, aviso: "ja_pago" });
    return;
  }

  await db
    .update(faturasTable)
    .set({
      status: "pago",
      dataPagamento: new Date(),
      infinitepayStatus: body.capture_method ?? "pago",
      pagoR: body.paid_amount ? String(body.paid_amount / 100) : fatura.valor,
    })
    .where(eq(faturasTable.id, fatura.id));

  req.log.info({ faturaId: fatura.id, orderNsu }, "InfinitePay baixa automática realizada");
  res.json({ ok: true });
});

// Redirecionador público: /api/infinitepay/pay/:id → link real do checkout
// Opção B: recalcula multa/juros em tempo real se a fatura estiver vencida,
// garantindo que o cliente sempre pague o valor correto independente de quando acessa.
router.get("/infinitepay/pay/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) {
    res.status(400).send("Link inválido");
    return;
  }

  const [fatura] = await db
    .select()
    .from(faturasTable)
    .where(eq(faturasTable.id, id));

  if (!fatura?.infinitepayLink) {
    res.status(404).send("Link de pagamento não encontrado para esta fatura");
    return;
  }

  // Um link curto agrupado aponta para a primeira fatura do grupo, mas o
  // checkout salvo é único e contém todos os itens selecionados. Reemite o
  // grupo quando o endereço mudou, mas nunca passa pelo fluxo individual.
  if (fatura.infinitepayOrderNsu?.startsWith("grupo-")) {
    if (fatura.status === "pago") {
      res.redirect(302, fatura.infinitepayLink);
      return;
    }

    const [clienteGrupo] = await db
      .select()
      .from(clientesTable)
      .where(eq(clientesTable.id, fatura.clienteId));
    let hashEnderecoGrupo: string | null = null;
    try {
      hashEnderecoGrupo = clienteGrupo ? obterHashEnderecoInfinitepay(clienteGrupo) : null;
    } catch (err) {
      const mensagem = err instanceof Error ? err.message : "Endereço do cliente inválido";
      req.log.warn({ faturaId: id, err }, "Checkout agrupado bloqueado por endereço incompleto");
      res.status(422).send(mensagem);
      return;
    }

    const grupo = await db
      .select()
      .from(faturasTable)
      .where(eq(faturasTable.infinitepayOrderNsu, fatura.infinitepayOrderNsu));
    const grupoPodeSerReemitido =
      grupo.length > 0 &&
      grupo.every((item) => item.status !== "pago");
    const enderecoGrupoFoiAtualizado =
      hashEnderecoGrupo !== null &&
      grupo.some((item) => item.infinitepayAddressHash !== hashEnderecoGrupo);

    if (!grupoPodeSerReemitido || !enderecoGrupoFoiAtualizado || !clienteGrupo) {
      res.redirect(302, fatura.infinitepayLink);
      return;
    }

    try {
      const [configRow] = await db.select().from(configuracoesTable).limit(1);
      const handle = process.env["INFINITEPAY_HANDLE"] ?? configRow?.infinitepayHandle ?? null;
      if (!handle) {
        res.redirect(302, fatura.infinitepayLink);
        return;
      }

      const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
      const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
      const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;
      const result = await emitirLinkAgrupadoInfinitepay(
        grupo.map((item) => ({
          id: item.id,
          descricao: item.descricao,
          valor: item.valor,
          vencimento: item.vencimento,
          descontoR: item.descontoR,
          abatimentoR: item.abatimentoR,
          multaR: item.multaR,
          multaPercent: item.multaPercent,
          jurosR: item.jurosR,
          jurosMensalPercent: item.jurosMensalPercent,
          acrescimoR: item.acrescimoR,
        })),
        clienteGrupo,
        handle,
        webhookUrl,
      );

      for (const item of grupo) {
        await db
          .update(faturasTable)
          .set({
            infinitepayLink: result.link,
            infinitepayOrderNsu: result.orderNsu,
            infinitepaySlug: result.slug ?? null,
            infinitepayStatus: "emitido",
            infinitepayAddressHash: result.addressHash,
          })
          .where(eq(faturasTable.id, item.id));
      }

      req.log.info(
        { faturaIds: grupo.map((item) => item.id), total: result.total },
        "Checkout InfinitePay agrupado atualizado com endereço",
      );
      res.redirect(302, result.link);
    } catch (err) {
      req.log.error({ err, faturaId: id }, "Erro ao atualizar checkout agrupado — usando link armazenado");
      res.redirect(302, fatura.infinitepayLink);
    }
    return;
  }

  // Fatura já paga — redireciona direto sem gerar novo link
  if (fatura.status === "pago") {
    res.redirect(302, fatura.infinitepayLink);
    return;
  }

  const [clienteAtual] = await db
    .select()
    .from(clientesTable)
    .where(eq(clientesTable.id, fatura.clienteId));
  let addressHashAtual: string | null = null;
  try {
    addressHashAtual = clienteAtual ? obterHashEnderecoInfinitepay(clienteAtual) : null;
  } catch (err) {
    const mensagem = err instanceof Error ? err.message : "Endereço do cliente inválido";
    req.log.warn({ faturaId: id, err }, "Checkout InfinitePay bloqueado por endereço incompleto");
    res.status(422).send(mensagem);
    return;
  }
  const enderecoFoiAtualizado =
    addressHashAtual !== null && addressHashAtual !== fatura.infinitepayAddressHash;

  // Verifica se está vencida e tem multa/juros configurados
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = fatura.vencimento ? new Date(fatura.vencimento + "T00:00:00") : null;
  const estaVencida = venc !== null && venc < hoje;
  const temEncargos =
    parseFloat(fatura.multaPercent ?? "0") > 0 ||
    parseFloat(fatura.multaR      ?? "0") > 0 ||
    parseFloat(fatura.jurosMensalPercent ?? "0") > 0 ||
    parseFloat(fatura.jurosR      ?? "0") > 0;

  // Sem encargos ou dentro do prazo: redireciona ao link armazenado, salvo
  // se o endereço mudou desde que o checkout foi emitido.
  if ((!estaVencida || !temEncargos) && !enderecoFoiAtualizado) {
    res.redirect(302, fatura.infinitepayLink);
    return;
  }

  // Fatura vencida com encargos — verifica cache antes de chamar a API
  const cached = linkCache.get(id);
  if (!enderecoFoiAtualizado && cached && cached.expiresAt > Date.now()) {
    res.redirect(302, cached.link);
    return;
  }

  // Calcula valor atual com multa/juros do atraso
  const det = calcularDetalhesEfetivos(fatura);
  const valorCentavosAtual = Math.round(det.efetivo * 100);

  // Se o valor calculado for o mesmo do cache anterior (mesmo que expirado), reutiliza
  if (!enderecoFoiAtualizado && cached && cached.valorCentavos === valorCentavosAtual) {
    linkCache.set(id, { ...cached, expiresAt: Date.now() + CACHE_TTL_MS });
    res.redirect(302, cached.link);
    return;
  }

  // Gera novo link com valor atualizado
  try {
    const [configRow] = await db.select().from(configuracoesTable).limit(1);
    const handle = process.env["INFINITEPAY_HANDLE"] ?? configRow?.infinitepayHandle ?? null;
    if (!handle) {
      // Sem handle configurado — usa link armazenado como fallback
      res.redirect(302, fatura.infinitepayLink);
      return;
    }

    if (!clienteAtual) {
      res.redirect(302, fatura.infinitepayLink);
      return;
    }

    const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
    const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
    const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;

    const result = await emitirLinkInfinitepay(fatura, clienteAtual, handle, webhookUrl);

    // Persiste novo link e NSU no banco
    await db
      .update(faturasTable)
      .set({
        infinitepayLink: result.link,
        infinitepayOrderNsu: result.orderNsu,
        infinitepaySlug: result.slug ?? null,
        infinitepayStatus: "emitido",
        infinitepayAddressHash: result.addressHash,
      })
      .where(eq(faturasTable.id, id));

    // Armazena no cache por 30 min
    linkCache.set(id, {
      link: result.link,
      orderNsu: result.orderNsu,
      slug: result.slug,
      valorCentavos: valorCentavosAtual,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    req.log.info(
      { faturaId: id, diasAtraso: det.diasAtraso, valorCentavos: valorCentavosAtual },
      "Link InfinitePay atualizado com multa/juros do atraso"
    );
    res.redirect(302, result.link);
  } catch (err) {
    // Em caso de falha, redireciona ao link original (não bloqueia o cliente)
    req.log.error({ err, faturaId: id }, "Erro ao atualizar link InfinitePay — usando link armazenado");
    res.redirect(302, fatura.infinitepayLink);
  }
});

router.post("/infinitepay/faturas/:id/emitir", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [configRow] = await db.select().from(configuracoesTable).limit(1);

  const handle =
    process.env["INFINITEPAY_HANDLE"] ??
    configRow?.infinitepayHandle ??
    null;

  if (!handle) {
    res.status(400).json({ error: "InfinitePay não configurado: handle (InfiniteTag) ausente" });
    return;
  }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, id));
  if (!fatura) {
    res.status(404).json({ error: "Fatura não encontrada" });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
  const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
  const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;
  const shortLink = `${baseUrl}/api/infinitepay/pay/${id}`;

  try {
    const result = await emitirLinkInfinitepay(fatura, cliente, handle, webhookUrl);

    await db
      .update(faturasTable)
      .set({
        infinitepayLink: result.link,
        infinitepayOrderNsu: result.orderNsu,
        infinitepaySlug: result.slug ?? null,
        infinitepayStatus: "emitido",
        infinitepayAddressHash: result.addressHash,
        linkPagamento: shortLink,
      })
      .where(eq(faturasTable.id, id));

    req.log.info({ faturaId: id, link: result.link, shortLink }, "Link InfinitePay gerado");
    res.json({ ok: true, link: shortLink, orderNsu: result.orderNsu, slug: result.slug ?? null });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err, faturaId: id }, "Erro ao gerar link InfinitePay");
    res.status(502).json({ error: msg });
  }
});

router.post("/infinitepay/agrupado", requireAuth, async (req, res): Promise<void> => {
  const { faturaIds } = req.body as { faturaIds?: unknown };

  if (!Array.isArray(faturaIds) || faturaIds.length < 1) {
    res.status(400).json({ error: "faturaIds deve ser um array com pelo menos 1 ID" });
    return;
  }

  const ids = faturaIds.map(Number).filter((n) => !isNaN(n) && n > 0);
  if (ids.length !== faturaIds.length) {
    res.status(400).json({ error: "Todos os IDs devem ser inteiros positivos" });
    return;
  }

  const [configRow] = await db.select().from(configuracoesTable).limit(1);
  const handle = process.env["INFINITEPAY_HANDLE"] ?? configRow?.infinitepayHandle ?? null;
  if (!handle) {
    res.status(400).json({ error: "InfinitePay não configurado: handle (InfiniteTag) ausente" });
    return;
  }

  // Busca todas as faturas selecionadas
  const faturasAll = await db
    .select()
    .from(faturasTable)
    .where(inArray(faturasTable.id, ids));

  if (faturasAll.length === 0) {
    res.status(404).json({ error: "Nenhuma fatura encontrada" });
    return;
  }

  // Valida que todas são do mesmo cliente
  const clienteIds = [...new Set(faturasAll.map((f) => f.clienteId))];
  if (clienteIds.length > 1) {
    res.status(400).json({ error: "Todas as faturas devem ser do mesmo cliente" });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, clienteIds[0]));
  if (!cliente) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
  const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
  const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;

  try {
    const result = await emitirLinkAgrupadoInfinitepay(
      faturasAll.map((f) => ({
        id: f.id,
        descricao: f.descricao,
        valor: f.valor,
        vencimento: f.vencimento,
        descontoR: f.descontoR,
        abatimentoR: f.abatimentoR,
        multaR: f.multaR,
        multaPercent: f.multaPercent,
        jurosR: f.jurosR,
        jurosMensalPercent: f.jurosMensalPercent,
        acrescimoR: f.acrescimoR,
      })),
      cliente,
      handle,
      webhookUrl
    );

    // Salva o link agrupado em todas as faturas
    for (const f of faturasAll) {
      const shortLink = `${baseUrl}/api/infinitepay/pay/${f.id}`;
      await db
        .update(faturasTable)
        .set({
          infinitepayLink: result.link,
          infinitepayOrderNsu: result.orderNsu,
          infinitepaySlug: result.slug ?? null,
          infinitepayStatus: "emitido",
          infinitepayAddressHash: result.addressHash,
          linkPagamento: shortLink,
        })
        .where(eq(faturasTable.id, f.id));
    }

    // Retorna o link curto da primeira fatura (mesmo formato dos links individuais)
    const shortLink = `${baseUrl}/api/infinitepay/pay/${faturasAll[0].id}`;
    req.log.info({ faturaIds: ids, link: result.link, shortLink, total: result.total }, "Link InfinitePay agrupado gerado");
    res.json({
      ok: true,
      link: shortLink,
      orderNsu: result.orderNsu,
      total: result.total,
      clienteNome: cliente.nome,
      faturaIds: ids,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err, faturaIds: ids }, "Erro ao gerar link InfinitePay agrupado");
    res.status(502).json({ error: msg });
  }
});

export async function emitirLinkInfinitepayParaFatura(
  faturaId: number
): Promise<void> {
  const [configRow] = await db.select().from(configuracoesTable).limit(1);

  const handle =
    process.env["INFINITEPAY_HANDLE"] ??
    configRow?.infinitepayHandle ??
    null;

  if (!handle) return;

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, faturaId));
  if (!fatura) return;

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));
  if (!cliente) return;

  const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
  const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
  const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;
  const shortLink = `${baseUrl}/api/infinitepay/pay/${faturaId}`;

  try {
    const result = await emitirLinkInfinitepay(fatura, cliente, handle, webhookUrl);
    await db
      .update(faturasTable)
      .set({
        infinitepayLink: result.link,
        infinitepayOrderNsu: result.orderNsu,
        infinitepaySlug: result.slug ?? null,
        infinitepayStatus: "emitido",
        infinitepayAddressHash: result.addressHash,
        linkPagamento: shortLink,
      })
      .where(eq(faturasTable.id, faturaId));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    import("../lib/logger").then(({ logger }) =>
      logger.warn({ err: msg, faturaId }, "Erro ao emitir link InfinitePay (auto)")
    );
  }
}

export default router;
