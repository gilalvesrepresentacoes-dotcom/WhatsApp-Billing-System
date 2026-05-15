import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, faturasTable, clientesTable, configuracoesTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import {
  emitirBoleto,
  cancelarBoleto,
  consultarBoleto,
  isCoraConfigured,
} from "../services/cora";
import { logger } from "../lib/logger";

const router = Router();

router.get("/cora/status", async (req, res): Promise<void> => {
  res.json({
    configurado: isCoraConfigured(),
    ambiente: process.env["CORA_AMBIENTE"] ?? "producao",
    clienteId: process.env["CORA_CLIENT_ID"]
      ? process.env["CORA_CLIENT_ID"].slice(0, 8) + "..."
      : null,
  });
});

router.post("/cora/faturas/:id/emitir", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }

  if (!isCoraConfigured()) {
    res.status(400).json({ error: "Integração Cora não configurada. Adicione CORA_CLIENT_ID, CORA_CERTIFICATE e CORA_PRIVATE_KEY nas variáveis de ambiente." });
    return;
  }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, id));
  if (!fatura) { res.status(404).json({ error: "Fatura não encontrada" }); return; }

  if (fatura.coraInvoiceId) {
    res.status(400).json({ error: "Boleto Cora já emitido para esta fatura", coraInvoiceId: fatura.coraInvoiceId });
    return;
  }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));

  try {
    const resultado = await emitirBoleto({
      faturaId: fatura.id,
      valor: parseFloat(fatura.valor),
      vencimento: fatura.vencimento,
      clienteNome: cliente?.nome ?? "Desconhecido",
      clienteDocumento: cliente?.documento ?? cliente?.cnpj,
      clienteEmail: cliente?.email,
    });

    const [atualizada] = await db
      .update(faturasTable)
      .set({
        coraInvoiceId: resultado.id,
        coraStatus: resultado.status,
        coraBoletoUrl: resultado.boletoUrl ?? null,
        coraBarcode: resultado.barcode ?? null,
        coraPixQrCode: resultado.pixQrCode ?? null,
        linkPagamento: resultado.boletoUrl ?? fatura.linkPagamento,
      })
      .where(eq(faturasTable.id, id))
      .returning();

    req.log.info({ faturaId: id, coraId: resultado.id }, "Boleto Cora emitido");
    res.json({ ok: true, fatura: atualizada, cora: resultado });
  } catch (err) {
    req.log.error({ err, faturaId: id }, "Erro ao emitir boleto Cora");
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

router.post("/cora/faturas/:id/cancelar", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, id));
  if (!fatura) { res.status(404).json({ error: "Fatura não encontrada" }); return; }

  if (!fatura.coraInvoiceId) {
    res.status(400).json({ error: "Esta fatura não possui boleto Cora associado" });
    return;
  }

  try {
    await cancelarBoleto(fatura.coraInvoiceId);

    const [atualizada] = await db
      .update(faturasTable)
      .set({ coraStatus: "CANCELLED" })
      .where(eq(faturasTable.id, id))
      .returning();

    req.log.info({ faturaId: id, coraId: fatura.coraInvoiceId }, "Boleto Cora cancelado");
    res.json({ ok: true, fatura: atualizada });
  } catch (err) {
    req.log.error({ err, faturaId: id }, "Erro ao cancelar boleto Cora");
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

router.post("/cora/faturas/:id/consultar", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, id));
  if (!fatura) { res.status(404).json({ error: "Fatura não encontrada" }); return; }

  if (!fatura.coraInvoiceId) {
    res.status(400).json({ error: "Esta fatura não possui boleto Cora associado" });
    return;
  }

  try {
    const resultado = await consultarBoleto(fatura.coraInvoiceId);

    const [atualizada] = await db
      .update(faturasTable)
      .set({ coraStatus: resultado.status })
      .where(eq(faturasTable.id, id))
      .returning();

    res.json({ ok: true, status: resultado.status, fatura: atualizada });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

router.post("/cora/webhook", async (req, res): Promise<void> => {
  try {
    const event = req.body as Record<string, unknown>;
    const eventType = event["type"] as string | undefined;
    const data = event["data"] as Record<string, unknown> | undefined;

    logger.info({ eventType, data }, "Cora webhook recebido");

    if (eventType === "invoice.paid" || eventType === "invoice.compensated") {
      const invoiceId = (data?.["id"] ?? data?.["invoice_id"]) as string | undefined;
      if (!invoiceId) {
        res.status(400).json({ error: "invoice id ausente no webhook" });
        return;
      }

      const [fatura] = await db
        .select()
        .from(faturasTable)
        .where(eq(faturasTable.coraInvoiceId, invoiceId));

      if (fatura && fatura.status !== "pago") {
        await db
          .update(faturasTable)
          .set({ status: "pago", dataPagamento: new Date(), coraStatus: "PAID" })
          .where(eq(faturasTable.id, fatura.id));

        logger.info({ faturaId: fatura.id, coraId: invoiceId }, "Fatura baixada automaticamente via webhook Cora");
      }
    }

    if (eventType === "invoice.cancelled") {
      const invoiceId = (data?.["id"] ?? data?.["invoice_id"]) as string | undefined;
      if (invoiceId) {
        await db
          .update(faturasTable)
          .set({ coraStatus: "CANCELLED" })
          .where(eq(faturasTable.coraInvoiceId, invoiceId));
      }
    }

    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Erro ao processar webhook Cora");
    res.status(500).json({ error: "Erro interno" });
  }
});

export default router;
