import { Router } from "express";
import { eq, inArray, or, sql } from "drizzle-orm";
import { db, faturasTable, clientesTable, configuracoesTable } from "@workspace/db";
import { requireAuth } from "../middleware";
import {
  isInfinitepayConfigured,
  getInfinitepayHandle,
  emitirLinkInfinitepay,
  emitirLinkAgrupadoInfinitepay,
  calcularDetalhesEfetivos,
  obterHashEnderecoInfinitepay,
  InfinitepayValidationError,
  consultarPagamentoInfinitepay,
} from "../services/infinitepay";

// Cache em memória para links dinâmicos (evita chamada à API InfinitePay a cada clique)
// Chave: faturaId — expira após 30 minutos
const linkCache = new Map<number, { link: string; orderNsu: string; slug?: string; valorCentavos: number; expiresAt: number }>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min
// A InfinitePay pode invalidar um checkout em aproximadamente 72 horas.
// Renovamos antes desse limite para que o link curto continue funcionando.
export const CHECKOUT_RENEWAL_AGE_MS = 48 * 60 * 60 * 1000;
const MAX_CHECKOUT_HISTORY = 50;
const renovacoesEmAndamento = new Map<string, Promise<unknown>>();

const router = Router();

function responderErroEmissaoInfinitepay(
  req: { log: { error: (context: unknown, message: string) => void } },
  res: { status: (code: number) => { json: (body: unknown) => void } },
  err: unknown,
  contexto: Record<string, unknown>,
): void {
  req.log.error({ err, ...contexto }, "Erro ao gerar link InfinitePay");
  if (err instanceof InfinitepayValidationError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }

  const msg = err instanceof Error ? err.message : "Erro ao gerar link InfinitePay";
  res.status(502).json({ error: msg });
}

type CheckoutHistorico = {
  link: string;
  orderNsu: string;
  slug?: string | null;
  createdAt: string;
};

type InfinitepayWebhookBody = {
  order_nsu?: string;
  invoice_slug?: string;
  transaction_nsu?: string;
  paid_amount?: number;
  capture_method?: string;
};

/**
 * A documentação oficial do Checkout Integrado não define assinatura HMAC ou
 * outro header secreto para o webhook. Ela orienta confirmar o pagamento com
 * POST /payment_check antes de baixar o pedido. O transaction_nsu é enviado
 * para checkouts atuais; omitimos apenas para manter compatibilidade com
 * eventos de checkouts criados antes desse campo ser usado.
 */
async function confirmarPagamentoWebhook(
  handle: string,
  body: InfinitepayWebhookBody,
  req: { log: { warn: (context: unknown, message: string) => void } },
): Promise<{ paid: boolean; captureMethod?: string; paidAmount?: number }> {
  const orderNsu = body.order_nsu;
  if (!orderNsu) {
    throw new Error("order_nsu ausente para confirmação no payment_check");
  }

  try {
    const pagamento = await consultarPagamentoInfinitepay(
      handle,
      orderNsu,
      body.invoice_slug,
      body.transaction_nsu,
    );
    return pagamento;
  } catch (err) {
    req.log.warn({ err, orderNsu }, "Não foi possível confirmar webhook na InfinitePay");
    throw err;
  }
}

export function lerHistoricoCheckouts(valor: string | null): CheckoutHistorico[] {
  if (!valor) return [];
  try {
    const parsed: unknown = JSON.parse(valor);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CheckoutHistorico =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as CheckoutHistorico).link === "string" &&
      typeof (item as CheckoutHistorico).orderNsu === "string" &&
      typeof (item as CheckoutHistorico).createdAt === "string"
    );
  } catch {
    return [];
  }
}

export function checkoutPrecisaRenovacao(createdAt: Date | null): boolean {
  if (!createdAt || isNaN(createdAt.getTime())) return true;
  return Date.now() - createdAt.getTime() >= CHECKOUT_RENEWAL_AGE_MS;
}

export function preservarCheckoutAtual(fatura: {
  infinitepayLink: string | null;
  infinitepayOrderNsu: string | null;
  infinitepaySlug: string | null;
  infinitepayCheckoutCreatedAt: Date | null;
  infinitepayLinksHistorico: string | null;
}): string | null {
  if (!fatura.infinitepayLink || !fatura.infinitepayOrderNsu) {
    return fatura.infinitepayLinksHistorico;
  }

  const historico = lerHistoricoCheckouts(fatura.infinitepayLinksHistorico);
  if (historico.some((item) => item.orderNsu === fatura.infinitepayOrderNsu)) {
    return fatura.infinitepayLinksHistorico;
  }

  historico.push({
    link: fatura.infinitepayLink,
    orderNsu: fatura.infinitepayOrderNsu,
    slug: fatura.infinitepaySlug,
    createdAt: (fatura.infinitepayCheckoutCreatedAt ?? new Date()).toISOString(),
  });
  return JSON.stringify(historico.slice(-MAX_CHECKOUT_HISTORY));
}

function dadosNovoCheckout(
  fatura: {
    infinitepayLink: string | null;
    infinitepayOrderNsu: string | null;
    infinitepaySlug: string | null;
    infinitepayCheckoutCreatedAt: Date | null;
    infinitepayLinksHistorico: string | null;
  },
  result: { link: string; orderNsu: string; slug?: string; addressHash: string | null },
) {
  return {
    infinitepayLink: result.link,
    infinitepayOrderNsu: result.orderNsu,
    infinitepaySlug: result.slug ?? null,
    infinitepayStatus: "emitido",
    infinitepayAddressHash: result.addressHash,
    infinitepayCheckoutCreatedAt: new Date(),
    infinitepayLinksHistorico: preservarCheckoutAtual(fatura),
  };
}

export async function executarRenovacaoUnica<T>(
  chave: string,
  renovar: () => Promise<T>,
): Promise<T> {
  const existente = renovacoesEmAndamento.get(chave) as Promise<T> | undefined;
  if (existente) return existente;

  const promise = renovar().finally(() => {
    if (renovacoesEmAndamento.get(chave) === promise) {
      renovacoesEmAndamento.delete(chave);
    }
  });
  renovacoesEmAndamento.set(chave, promise);
  return promise;
}

router.get("/infinitepay/status", requireAuth, (_req, res): void => {
  const configurado = isInfinitepayConfigured();
  const handle = getInfinitepayHandle();
  res.json({ configurado, handle: handle ?? null });
});

router.post("/infinitepay/webhook", async (req, res): Promise<void> => {
  const body = req.body as InfinitepayWebhookBody;

  req.log.info({ body }, "Webhook InfinitePay recebido");

  const orderNsu = body.order_nsu;
  const invoiceSlug = body.invoice_slug;

  if (!orderNsu && !invoiceSlug) {
    res.status(400).json({ error: "order_nsu ou invoice_slug obrigatório" });
    return;
  }

  let handle = process.env["INFINITEPAY_HANDLE"] ?? null;
  if (!handle) {
    const [configRow] = await db.select().from(configuracoesTable).limit(1);
    handle = configRow?.infinitepayHandle ?? null;
  }
  if (!handle) {
    req.log.error({}, "Webhook InfinitePay rejeitado: handle não configurado");
    res.status(503).json({ error: "InfinitePay não configurado" });
    return;
  }

  // Webhooks atuais sempre trazem order_nsu. Para eventos antigos que tragam
  // somente invoice_slug, recupera o NSU salvo (inclusive no histórico) antes
  // de consultar o payment_check.
  let orderNsuConfirmacao = orderNsu;
  if (!orderNsuConfirmacao && invoiceSlug) {
    const atuais = await db
      .select()
      .from(faturasTable)
      .where(eq(faturasTable.infinitepaySlug, invoiceSlug))
      .limit(1);
    orderNsuConfirmacao = atuais[0]?.infinitepayOrderNsu ?? undefined;

    if (!orderNsuConfirmacao) {
      const historicoSlug = JSON.stringify([{ slug: invoiceSlug }]);
      const historicas = await db
        .select()
        .from(faturasTable)
        .where(sql`${faturasTable.infinitepayLinksHistorico}::jsonb @> ${historicoSlug}::jsonb`)
        .limit(1);
      const checkoutHistorico = lerHistoricoCheckouts(
        historicas[0]?.infinitepayLinksHistorico ?? null,
      ).find((checkout) => checkout.slug === invoiceSlug);
      orderNsuConfirmacao = checkoutHistorico?.orderNsu;
    }
  }

  if (!orderNsuConfirmacao) {
    req.log.warn({ invoiceSlug }, "Webhook InfinitePay rejeitado: order_nsu não identificado");
    res.status(400).json({ error: "Não foi possível identificar o checkout InfinitePay" });
    return;
  }
  const orderNsuEfetivo = orderNsuConfirmacao;

  let pagamentoConfirmado: { paid: boolean; captureMethod?: string; paidAmount?: number };
  try {
    pagamentoConfirmado = await confirmarPagamentoWebhook(
      handle,
      { ...body, order_nsu: orderNsuEfetivo },
      req,
    );
  } catch {
    res.status(502).json({ error: "Não foi possível confirmar o pagamento na InfinitePay" });
    return;
  }

  if (!pagamentoConfirmado.paid) {
    req.log.warn({ orderNsu, invoiceSlug }, "Webhook InfinitePay rejeitado: pagamento não confirmado");
    res.status(400).json({ error: "Pagamento não confirmado pela InfinitePay" });
    return;
  }

  // NSU agrupado: "grupo-id1_id2_...-timestamp"
  if (orderNsuEfetivo.startsWith("grupo-")) {
    const withoutPrefix = orderNsuEfetivo.slice("grupo-".length);
    const lastDash = withoutPrefix.lastIndexOf("-");
    const idsPart = lastDash > -1 ? withoutPrefix.slice(0, lastDash) : withoutPrefix;
    const ids = idsPart.split("_").map(Number).filter((n) => !isNaN(n) && n > 0);

    if (ids.length === 0) {
      req.log.warn({ orderNsu: orderNsuEfetivo }, "InfinitePay webhook agrupado: nenhum ID parseado");
      res.json({ ok: true, aviso: "ids_invalidos" });
      return;
    }

    const faturas = await db
      .select()
      .from(faturasTable)
      .where(inArray(faturasTable.id, ids));

    const checkoutConhecido =
      faturas.length === ids.length &&
      faturas.every((fatura) =>
         (
           fatura.infinitepayOrderNsu === orderNsuEfetivo &&
           (!invoiceSlug || fatura.infinitepaySlug === invoiceSlug)
         ) ||
        lerHistoricoCheckouts(fatura.infinitepayLinksHistorico).some(
           (checkout) =>
             checkout.orderNsu === orderNsuEfetivo &&
             (!invoiceSlug || checkout.slug === invoiceSlug),
        )
      );
    if (!checkoutConhecido) {
      req.log.warn(
        { orderNsu: orderNsuEfetivo, invoiceSlug },
        "InfinitePay webhook agrupado: checkout não reconhecido",
      );
      res.status(400).json({ error: "Checkout InfinitePay não reconhecido" });
      return;
    }

    const naopagas = faturas.filter((f) => f.status !== "pago");
    if (naopagas.length === 0) {
      res.json({ ok: true, aviso: "ja_pago" });
      return;
    }

    const dataPagamento = new Date();
    const statusVal = pagamentoConfirmado.captureMethod ?? "pago";
    const paidAmount = pagamentoConfirmado.paidAmount !== undefined
      ? String(pagamentoConfirmado.paidAmount / 100)
      : null;
    const totalNaoPago = naopagas.reduce((s, f) => s + parseFloat(f.valor), 0);

    for (const f of naopagas) {
      const pagoR = paidAmount
        ? String((parseFloat(f.valor) / totalNaoPago) * (pagamentoConfirmado.paidAmount! / 100))
        : f.valor;
      await db
        .update(faturasTable)
        .set({ status: "pago", dataPagamento, infinitepayStatus: statusVal, pagoR })
        .where(eq(faturasTable.id, f.id));
    }

    req.log.info(
      { faturaIds: naopagas.map((f) => f.id), orderNsu: orderNsuEfetivo },
      "InfinitePay baixa automática agrupada",
    );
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
    // A renovação troca o NSU/slug atual. Procura também nos checkouts
    // anteriores para que um pagamento iniciado antes da renovação seja
    // reconhecido normalmente.
    const historicoOrderNsu = orderNsu
      ? JSON.stringify([{
          orderNsu,
          ...(invoiceSlug ? { slug: invoiceSlug } : {}),
        }])
      : null;
    const historicoSlug = !orderNsu && invoiceSlug
      ? JSON.stringify([{ slug: invoiceSlug }])
      : null;
    const historicas = await db
      .select()
      .from(faturasTable)
      .where(or(
        historicoOrderNsu
          ? sql`${faturasTable.infinitepayLinksHistorico}::jsonb @> ${historicoOrderNsu}::jsonb`
          : undefined,
        historicoSlug
          ? sql`${faturasTable.infinitepayLinksHistorico}::jsonb @> ${historicoSlug}::jsonb`
          : undefined,
      ))
      .limit(1);
    fatura = historicas[0] ?? null;

    if (!fatura) {
      req.log.warn({ orderNsu, invoiceSlug }, "InfinitePay webhook: fatura não encontrada");
      res.status(400).json({ error: "Checkout InfinitePay não reconhecido" });
      return;
    }
  }

  if (orderNsu && invoiceSlug) {
    const checkoutAtualCorresponde =
      fatura.infinitepayOrderNsu === orderNsu &&
      fatura.infinitepaySlug === invoiceSlug;
    const checkoutHistoricoCorresponde = lerHistoricoCheckouts(
      fatura.infinitepayLinksHistorico,
    ).some((checkout) =>
      checkout.orderNsu === orderNsu &&
      checkout.slug === invoiceSlug
    );

    if (!checkoutAtualCorresponde && !checkoutHistoricoCorresponde) {
      req.log.warn(
        { orderNsu, invoiceSlug },
        "Webhook InfinitePay rejeitado: order_nsu e invoice_slug não pertencem ao mesmo checkout",
      );
      res.status(400).json({ error: "Identificadores do checkout InfinitePay não correspondem" });
      return;
    }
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
      infinitepayStatus: pagamentoConfirmado.captureMethod ?? "pago",
      pagoR: pagamentoConfirmado.paidAmount !== undefined
        ? String(pagamentoConfirmado.paidAmount / 100)
        : fatura.valor,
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

    const checkoutGrupoPrecisaRenovacao = grupo.some((item) =>
      checkoutPrecisaRenovacao(item.infinitepayCheckoutCreatedAt)
    );

    if (
      !grupoPodeSerReemitido ||
      (!enderecoGrupoFoiAtualizado && !checkoutGrupoPrecisaRenovacao) ||
      !clienteGrupo
    ) {
      if (checkoutGrupoPrecisaRenovacao) {
        res.status(503).send("O link de pagamento está temporariamente indisponível.");
      } else {
        res.redirect(302, fatura.infinitepayLink);
      }
      return;
    }

    try {
      const [configRow] = await db.select().from(configuracoesTable).limit(1);
      const handle = process.env["INFINITEPAY_HANDLE"] ?? configRow?.infinitepayHandle ?? null;
      if (!handle) {
        if (checkoutGrupoPrecisaRenovacao) {
          res.status(503).send("O link de pagamento está temporariamente indisponível.");
        } else {
          res.redirect(302, fatura.infinitepayLink);
        }
        return;
      }

      const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
      const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
      const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;
      const chaveRenovacao = `grupo:${fatura.infinitepayOrderNsu}`;
      const result = await executarRenovacaoUnica(
        chaveRenovacao,
        () => db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${chaveRenovacao}))`);

          const grupoAtual = await tx
            .select()
            .from(faturasTable)
            .where(eq(faturasTable.infinitepayOrderNsu, fatura.infinitepayOrderNsu!));

          // Outra instância pode ter renovado enquanto esta requisição
          // aguardava o lock. Nesse caso, usa o checkout que venceu a corrida.
          if (grupoAtual.length === 0) {
            const [ancoraAtual] = await tx
              .select()
              .from(faturasTable)
              .where(eq(faturasTable.id, id));
            if (!ancoraAtual?.infinitepayLink || !ancoraAtual.infinitepayOrderNsu) {
              throw new Error("Checkout agrupado atualizado não encontrado");
            }
            return {
              link: ancoraAtual.infinitepayLink,
              orderNsu: ancoraAtual.infinitepayOrderNsu,
              slug: ancoraAtual.infinitepaySlug ?? undefined,
              addressHash: ancoraAtual.infinitepayAddressHash,
              total: 0,
            };
          }

          if (grupoAtual.some((item) => item.status === "pago")) {
            throw new Error("Checkout agrupado não pode ser renovado após pagamento");
          }

          const novoCheckout = await emitirLinkAgrupadoInfinitepay(
            grupoAtual.map((item) => ({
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

          for (const item of grupoAtual) {
            const [atualizado] = await tx
              .update(faturasTable)
              .set(dadosNovoCheckout(item, novoCheckout))
              .where(eq(faturasTable.id, item.id))
              .returning({ id: faturasTable.id });
            if (!atualizado) {
              throw new Error(`Fatura ${item.id} não encontrada durante a renovação agrupada`);
            }
          }
          return novoCheckout;
        }),
      );

      req.log.info(
        { faturaIds: grupo.map((item) => item.id), total: result.total },
        "Checkout InfinitePay agrupado atualizado com endereço",
      );
      res.redirect(302, result.link);
    } catch (err) {
      req.log.error({ err, faturaId: id }, "Erro ao atualizar checkout agrupado");
      if (checkoutGrupoPrecisaRenovacao) {
        res.status(503).send(
          "Não foi possível atualizar o link de pagamento agora. Tente novamente em alguns minutos.",
        );
      } else {
        res.redirect(302, fatura.infinitepayLink);
      }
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
  const checkoutPrecisaSerRenovado = checkoutPrecisaRenovacao(
    fatura.infinitepayCheckoutCreatedAt
  );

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
  if ((!estaVencida || !temEncargos) && !enderecoFoiAtualizado && !checkoutPrecisaSerRenovado) {
    res.redirect(302, fatura.infinitepayLink);
    return;
  }

  // Fatura vencida com encargos — verifica cache antes de chamar a API
  const cached = linkCache.get(id);
  if (!enderecoFoiAtualizado && !checkoutPrecisaSerRenovado && cached && cached.expiresAt > Date.now()) {
    res.redirect(302, cached.link);
    return;
  }

  // Calcula valor atual com multa/juros do atraso
  const det = calcularDetalhesEfetivos(fatura);
  const valorCentavosAtual = Math.round(det.efetivo * 100);

  // Se o valor calculado for o mesmo do cache anterior (mesmo que expirado), reutiliza
  if (
    !enderecoFoiAtualizado &&
    !checkoutPrecisaSerRenovado &&
    cached &&
    cached.valorCentavos === valorCentavosAtual
  ) {
    linkCache.set(id, { ...cached, expiresAt: Date.now() + CACHE_TTL_MS });
    res.redirect(302, cached.link);
    return;
  }

  // Gera novo link com valor atualizado
  try {
    const [configRow] = await db.select().from(configuracoesTable).limit(1);
    const handle = process.env["INFINITEPAY_HANDLE"] ?? configRow?.infinitepayHandle ?? null;
    if (!handle) {
      if (checkoutPrecisaSerRenovado) {
        res.status(503).send("O link de pagamento está temporariamente indisponível.");
      } else {
        res.redirect(302, fatura.infinitepayLink);
      }
      return;
    }

    if (!clienteAtual) {
      if (checkoutPrecisaSerRenovado) {
        res.status(503).send("O link de pagamento está temporariamente indisponível.");
      } else {
        res.redirect(302, fatura.infinitepayLink);
      }
      return;
    }

    const domains = process.env["REPLIT_DOMAINS"]?.split(",")[0];
    const baseUrl = domains ? `https://${domains}` : "http://localhost:80";
    const webhookUrl = `${baseUrl}/api/infinitepay/webhook`;

    const chaveRenovacao = `fatura:${id}`;
    const result = await executarRenovacaoUnica(
      chaveRenovacao,
      () => db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${chaveRenovacao}))`);
        const [faturaAtual] = await tx
          .select()
          .from(faturasTable)
          .where(eq(faturasTable.id, id));
        if (!faturaAtual?.infinitepayLink || !faturaAtual.infinitepayOrderNsu) {
          throw new Error("Fatura não encontrada durante a renovação");
        }

        if (
          faturaAtual.status === "pago" ||
          faturaAtual.infinitepayOrderNsu !== fatura.infinitepayOrderNsu
        ) {
          return {
            link: faturaAtual.infinitepayLink,
            orderNsu: faturaAtual.infinitepayOrderNsu,
            slug: faturaAtual.infinitepaySlug ?? undefined,
            addressHash: faturaAtual.infinitepayAddressHash,
          };
        }

        const novoCheckout = await emitirLinkInfinitepay(
          faturaAtual,
          clienteAtual,
          handle,
          webhookUrl,
        );
        await tx
          .update(faturasTable)
          .set(dadosNovoCheckout(faturaAtual, novoCheckout))
          .where(eq(faturasTable.id, id));
        return novoCheckout;
      }),
    );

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
    req.log.error({ err, faturaId: id }, "Erro ao atualizar link InfinitePay");
    if (checkoutPrecisaSerRenovado) {
      res.status(503).send(
        "Não foi possível atualizar o link de pagamento agora. Tente novamente em alguns minutos.",
      );
    } else {
      res.redirect(302, fatura.infinitepayLink);
    }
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
        ...dadosNovoCheckout(fatura, result),
        linkPagamento: shortLink,
      })
      .where(eq(faturasTable.id, id));

    req.log.info({ faturaId: id, link: result.link, shortLink }, "Link InfinitePay gerado");
    res.json({ ok: true, link: shortLink, orderNsu: result.orderNsu, slug: result.slug ?? null });
  } catch (err) {
    responderErroEmissaoInfinitepay(req, res, err, { faturaId: id });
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

    // O grupo precisa ser persistido integralmente; uma falha parcial faria o
    // webhook reconhecer apenas parte das faturas.
    await db.transaction(async (tx) => {
      for (const f of faturasAll) {
        const shortLink = `${baseUrl}/api/infinitepay/pay/${f.id}`;
        await tx
          .update(faturasTable)
          .set({
            ...dadosNovoCheckout(f, result),
            linkPagamento: shortLink,
          })
          .where(eq(faturasTable.id, f.id));
      }
    });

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
    responderErroEmissaoInfinitepay(req, res, err, { faturaIds: ids });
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
        ...dadosNovoCheckout(fatura, result),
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
