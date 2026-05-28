import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, faturasTable, clientesTable, configuracoesTable } from "@workspace/db";
import { requireAuth } from "../middleware";
import {
  isInfinitepayConfigured,
  getInfinitepayHandle,
  emitirLinkInfinitepay,
} from "../services/infinitepay";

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
router.get("/infinitepay/pay/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) {
    res.status(400).send("Link inválido");
    return;
  }
  const [fatura] = await db
    .select({ link: faturasTable.infinitepayLink })
    .from(faturasTable)
    .where(eq(faturasTable.id, id));

  if (!fatura?.link) {
    res.status(404).send("Link de pagamento não encontrado para esta fatura");
    return;
  }
  res.redirect(302, fatura.link);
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
