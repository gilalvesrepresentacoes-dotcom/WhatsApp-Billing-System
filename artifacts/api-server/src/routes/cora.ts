import { Router } from "express";
import { eq, or, and } from "drizzle-orm";
import { db, faturasTable, clientesTable, configuracoesTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import {
  emitirBoleto,
  cancelarBoleto,
  consultarBoleto,
  isCoraConfigured,
  isStatusCancelado,
  getAmbiente,
  getCoraDiagnostico,
  registrarWebhook,
  listarWebhooks,
  listarCoraInvoicesComDetalhes,
} from "../services/cora";
import { logger } from "../lib/logger";
import { criarOuAtualizarPixCoraLink } from "../lib/pix-cora-helper";
import { calcularValorEfetivo, calcularDetalhesEfetivos } from "../services/infinitepay";

const router = Router();

router.get("/cora/status", async (req, res): Promise<void> => {
  const configurado = isCoraConfigured();
  const diag = configurado ? getCoraDiagnostico() : null;
  res.json({
    configurado,
    ambiente: getAmbiente(),
    clienteId: process.env["CORA_CLIENT_ID"]
      ? process.env["CORA_CLIENT_ID"].slice(0, 8) + "..."
      : null,
    diagnostico: diag,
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

  // Aceita ambas as grafias: "CANCELLED" (padrão interno) e "CANCELED" (retornado pela Cora em alguns casos)
  const isCancelado = isStatusCancelado(fatura.coraStatus);
  const isReemissao = !!(fatura.coraInvoiceId && isCancelado);

  if (fatura.coraInvoiceId && !isReemissao) {
    res.status(400).json({ error: "Boleto Cora já emitido para esta fatura", coraInvoiceId: fatura.coraInvoiceId });
    return;
  }

  // Para reemissão: reivindicar atomicamente o slot antes de chamar a Cora.
  // UPDATE condicional garante que apenas uma requisição simultânea avance;
  // a segunda vê 0 linhas afetadas (status já é "REEMITINDO") e recebe 409.
  if (isReemissao) {
    const claimed = await db
      .update(faturasTable)
      .set({ coraStatus: "REEMITINDO" })
      .where(and(
        eq(faturasTable.id, id),
        or(eq(faturasTable.coraStatus, "CANCELLED"), eq(faturasTable.coraStatus, "CANCELED")),
      ))
      .returning({ id: faturasTable.id });

    if (claimed.length === 0) {
      res.status(409).json({ error: "Reemissão já em andamento para esta fatura. Aguarde ou recarregue." });
      return;
    }
  }

  // resultado é declarado fora do try para que o catch possa inspecioná-lo:
  // - Se resultado !== null: a Cora criou o invoice, mas algo depois falhou
  //   → persistir o novo ID para evitar boleto órfão em caso de retry.
  // - Se resultado === null: a falha ocorreu antes da chamada à Cora
  //   → seguro restaurar CANCELLED.
  let resultado: Awaited<ReturnType<typeof emitirBoleto>> | null = null;

  try {
    // Buscar dados do cliente dentro do try para que falhas aqui
    // sejam capturadas e o slot REEMITINDO seja desfeito corretamente.
    const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, fatura.clienteId));

    const detalhesEfetivos = calcularDetalhesEfetivos(fatura);
    const valorEfetivo = detalhesEfetivos.efetivo;

    // Quando há reemissão após cancelamento, consultar o valor do boleto anterior
    // para calcular o delta e alertar o operador sobre a diferença.
    let valorAnterior: number | null = null;
    if (isReemissao && fatura.coraInvoiceId) {
      try {
        const detalhesAntigos = await consultarBoleto(fatura.coraInvoiceId);
        valorAnterior = detalhesAntigos.totalAmount ?? null;
      } catch (err) {
        req.log.warn({ err, faturaId: id, coraIdAnterior: fatura.coraInvoiceId }, "Reemissão: não foi possível consultar valor anterior na Cora");
      }
    }

    // Se multa ou juros foram embutidos no valor efetivo, desabilitar encargos
    // automáticos da Cora para evitar dupla cobrança ao pagador.
    const multaOuJurosEmbutidos = detalhesEfetivos.multa > 0 || detalhesEfetivos.juros > 0;

    resultado = await emitirBoleto({
      faturaId: fatura.id,
      valor: valorEfetivo,
      vencimento: fatura.vencimento,
      clienteNome: cliente?.nome ?? "Desconhecido",
      clienteDocumento: cliente?.documento ?? cliente?.cnpj,
      clienteEmail: cliente?.email,
      descricao: fatura.descricao,
      desabilitarEncargosAutomaticos: multaOuJurosEmbutidos,
    });

    // Criar link PIX público (sem OTP) a partir do QR code da Cora
    let linkPagamentoFinal: string | null = resultado.boletoUrl ?? fatura.linkPagamento;
    if (resultado.pixQrCode) {
      try {
        linkPagamentoFinal = await criarOuAtualizarPixCoraLink({
          pixQrCode: resultado.pixQrCode,
          clienteNome: cliente?.nome ?? "Desconhecido",
          clienteId: cliente?.id ?? null,
          valor: valorEfetivo,
          vencimento: fatura.vencimento,
          faturaId: id,
        });
      } catch (pixErr) {
        req.log.warn({ err: pixErr, faturaId: id }, "Falha ao criar link PIX Cora — usando boletoUrl");
      }
    }

    const [atualizada] = await db
      .update(faturasTable)
      .set({
        coraInvoiceId: resultado.id,
        coraStatus: resultado.status,
        coraBoletoUrl: resultado.boletoUrl ?? null,
        coraBarcode: resultado.barcode ?? null,
        coraPixQrCode: resultado.pixQrCode ?? null,
        linkPagamento: linkPagamentoFinal,
        ...(resultado.ourNumber ? { nossoNumero: resultado.ourNumber } : {}),
      })
      .where(eq(faturasTable.id, id))
      .returning();

    // Log e resposta com delta de valor quando há reemissão
    const deltaValor = valorAnterior != null ? Math.round((valorEfetivo - valorAnterior) * 100) / 100 : null;
    if (isReemissao) {
      req.log.info(
        {
          faturaId: id,
          coraId: resultado.id,
          valorAnterior,
          valorNovo: valorEfetivo,
          deltaValor,
          diasAtraso: detalhesEfetivos.diasAtraso,
        },
        "Boleto Cora reemitido após cancelamento"
      );
    } else {
      req.log.info({ faturaId: id, coraId: resultado.id }, "Boleto Cora emitido");
    }

    res.json({
      ok: true,
      fatura: atualizada,
      cora: resultado,
      ...(isReemissao
        ? { reemissao: { valorAnterior, valorNovo: valorEfetivo, deltaValor } }
        : {}),
    });
  } catch (err) {
    if (isReemissao) {
      if (resultado !== null) {
        // A Cora criou o invoice com sucesso mas a persistência no banco falhou.
        // Persiste o novo ID para evitar boleto órfão em retries (não restaurar CANCELLED,
        // pois isso permitiria criar um segundo boleto ativo na Cora).
        req.log.error(
          { err, faturaId: id, novoCoraId: resultado.id },
          "Reemissão: Cora invoice criada mas persistência falhou — salvando ID para evitar duplicidade"
        );
        try {
          await db.update(faturasTable).set({
            coraInvoiceId: resultado.id,
            coraStatus: resultado.status,
            coraBoletoUrl: resultado.boletoUrl ?? null,
            coraBarcode: resultado.barcode ?? null,
            coraPixQrCode: resultado.pixQrCode ?? null,
          }).where(eq(faturasTable.id, id));
        } catch (persistErr) {
          req.log.error(
            { err: persistErr, faturaId: id, novoCoraId: resultado.id },
            "Reemissão: falha ao persistir novo coraInvoiceId — invoice ativa sem rastreamento no banco"
          );
        }
      } else {
        // Falha antes de chamar a Cora (ex: cliente não encontrado, cálculo de encargos).
        // Seguro restaurar CANCELLED pois nenhum invoice foi criado.
        try {
          await db.update(faturasTable).set({ coraStatus: "CANCELLED" }).where(eq(faturasTable.id, id));
        } catch (restoreErr) {
          req.log.error({ err: restoreErr, faturaId: id }, "Falha ao restaurar coraStatus após erro pré-Cora na reemissão");
        }
      }
    }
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

    // Verificar que a Cora confirma o status CANCELLED antes de persistir,
    // para evitar que falhas silenciosas permitam reemissão de boleto ainda ativo.
    const detalhes = await consultarBoleto(fatura.coraInvoiceId);
    const statusCora = (detalhes.status ?? "").toUpperCase();
    if (statusCora !== "CANCELLED" && statusCora !== "CANCELED") {
      req.log.error(
        { faturaId: id, coraId: fatura.coraInvoiceId, statusCora },
        "Cancelamento enviado mas Cora não confirma status CANCELLED"
      );
      res.status(502).json({
        error: `Cancelamento não confirmado pela Cora (status atual: ${statusCora}). Tente novamente ou verifique o painel Cora.`,
      });
      return;
    }

    const [atualizada] = await db
      .update(faturasTable)
      .set({ coraStatus: "CANCELLED" })
      .where(eq(faturasTable.id, id))
      .returning();

    req.log.info({ faturaId: id, coraId: fatura.coraInvoiceId, statusCora }, "Boleto Cora cancelado e confirmado");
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
    // Validação de segredo compartilhado — obrigatória; falha fechado quando não configurado
    const webhookSecret = process.env["CORA_WEBHOOK_SECRET"];
    if (!webhookSecret) {
      logger.warn({ ip: req.ip }, "Webhook Cora rejeitado: CORA_WEBHOOK_SECRET não configurado");
      res.status(401).json({ error: "Webhook não autorizado: segredo não configurado" });
      return;
    }
    const providedSecret = req.headers["x-cora-webhook-secret"] as string | undefined;
    if (!providedSecret || providedSecret !== webhookSecret) {
      logger.warn({ ip: req.ip }, "Webhook Cora rejeitado: segredo ausente ou inválido");
      res.status(401).json({ error: "Não autorizado" });
      return;
    }

    // Cora envia dados nos headers HTTP (body tem content-length: 0)
    // Headers: webhook-event-type, webhook-resource-id, webhook-event-id
    const eventType = (req.headers["webhook-event-type"] as string | undefined)?.toLowerCase();
    const invoiceId = req.headers["webhook-resource-id"] as string | undefined;

    logger.info({ eventType, invoiceId }, "Cora webhook recebido");

    if (eventType === "invoice.paid" || eventType === "invoice.compensated") {
      if (!invoiceId) {
        res.status(400).json({ error: "webhook-resource-id ausente no webhook" });
        return;
      }

      const [fatura] = await db
        .select()
        .from(faturasTable)
        .where(eq(faturasTable.coraInvoiceId, invoiceId));

      if (fatura && fatura.status !== "pago") {
        // Consultar status real na Cora antes de qualquer atualização
        let detalhes: { status?: string; pagoR?: number; multaR?: number; jurosR?: number; dataPagamento?: Date; formaPagamento?: string } = {};
        try {
          const d = await consultarBoleto(invoiceId);
          detalhes = {
            status: d.status,
            pagoR: d.pagoR,
            multaR: d.multaR,
            jurosR: d.jurosR,
            dataPagamento: d.dataPagamento,
            formaPagamento: d.formaPagamento,
          };
        } catch (e) {
          logger.warn({ err: e, coraInvoiceId: invoiceId }, "Webhook: não foi possível consultar detalhes do pagamento na Cora");
          // Falha ao consultar a Cora — não marca como pago sem confirmação
          res.json({ ok: true });
          return;
        }

        // Verificar que a Cora confirma o status de pagamento antes de atualizar
        const statusCora = (detalhes.status ?? "").toUpperCase();
        const statusConfirmado = statusCora === "PAID" || statusCora === "COMPENSATED" || statusCora === "SETTLED";
        if (!statusConfirmado) {
          logger.warn(
            { faturaId: fatura.id, coraId: invoiceId, statusCora },
            "Webhook invoice.paid ignorado: status na Cora não confirma pagamento"
          );
          res.json({ ok: true });
          return;
        }

        await db
          .update(faturasTable)
          .set({
            status: "pago",
            coraStatus: "PAID",
            dataPagamento: detalhes.dataPagamento ?? new Date(),
            pagoR: detalhes.pagoR != null ? String(detalhes.pagoR) : undefined,
            multaR: detalhes.multaR != null ? String(detalhes.multaR) : undefined,
            jurosR: detalhes.jurosR != null ? String(detalhes.jurosR) : undefined,
            formaPagamento: detalhes.formaPagamento,
          })
          .where(eq(faturasTable.id, fatura.id));

        logger.info(
          { faturaId: fatura.id, coraId: invoiceId, statusCora },
          "Fatura baixada automaticamente via webhook Cora"
        );
      }
    }

    if (eventType === "invoice.cancelled") {
      if (invoiceId) {
        // Verificar cancelamento diretamente na Cora antes de atualizar
        try {
          const d = await consultarBoleto(invoiceId);
          const statusCora = (d.status ?? "").toUpperCase();
          if (statusCora === "CANCELLED" || statusCora === "CANCELED") {
            await db
              .update(faturasTable)
              .set({ coraStatus: "CANCELLED" })
              .where(eq(faturasTable.coraInvoiceId, invoiceId));
            logger.info({ coraId: invoiceId, statusCora }, "Webhook: fatura marcada como CANCELLED após confirmação na Cora");
          } else {
            logger.warn({ coraId: invoiceId, statusCora }, "Webhook invoice.cancelled ignorado: status na Cora não confirma cancelamento");
          }
        } catch (e) {
          logger.warn({ err: e, coraInvoiceId: invoiceId }, "Webhook: não foi possível confirmar cancelamento na Cora");
        }
      }
    }

    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Erro ao processar webhook Cora");
    res.status(500).json({ error: "Erro interno" });
  }
});

router.get("/cora/webhooks", requireAdmin, async (req, res): Promise<void> => {
  if (!isCoraConfigured()) {
    res.status(400).json({ error: "Integração Cora não configurada." });
    return;
  }

  try {
    const endpoints = await listarWebhooks();
    res.json(endpoints);
  } catch (err) {
    logger.error({ err }, "Erro ao listar webhooks Cora");
    res.status(502).json({ error: "Erro ao consultar webhooks na Cora" });
  }
});


router.post("/cora/sync-nosso-numero", requireAdmin, async (req, res): Promise<void> => {
  if (!isCoraConfigured()) {
    res.status(400).json({ error: "Integração Cora não configurada." });
    return;
  }

  try {
    const invoices = await listarCoraInvoicesComDetalhes();

    let atualizados = 0;
    const erros: string[] = [];

    for (const inv of invoices) {
      if (!inv.ourNumber) continue;

      try {
        let faturas: Array<{
          id: number;
          nossoNumero: string | null;
          valor: string;
          vencimento: string;
          clienteId: number;
        }> = [];

        // Estratégia 1: match direto por ID (quando boleto foi emitido pelo CobraWhats,
        //   inv.code = faturaId enviado no campo "code" da emissão)
        const codeId = inv.code ? parseInt(inv.code, 10) : NaN;
        if (!isNaN(codeId) && codeId > 0) {
          faturas = await db
            .select({
              id: faturasTable.id,
              nossoNumero: faturasTable.nossoNumero,
              valor: faturasTable.valor,
              vencimento: faturasTable.vencimento,
              clienteId: faturasTable.clienteId,
            })
            .from(faturasTable)
            .where(eq(faturasTable.id, codeId));
        }

        // Estratégia 2: match pelo número do pedido (pedidookPedidoNumero OU numeroPedido)
        if (faturas.length === 0) {
          const pedidoMatch = inv.serviceName?.match(/Pedido\s+(\d+)/i);
          if (pedidoMatch) {
            const pedidoNumero = pedidoMatch[1]!;
            faturas = await db
              .select({
                id: faturasTable.id,
                nossoNumero: faturasTable.nossoNumero,
                valor: faturasTable.valor,
                vencimento: faturasTable.vencimento,
                clienteId: faturasTable.clienteId,
              })
              .from(faturasTable)
              .where(
                or(
                  eq(faturasTable.pedidookPedidoNumero, pedidoNumero),
                  eq(faturasTable.numeroPedido, pedidoNumero),
                ),
              );
          }
        }

        if (faturas.length === 0) continue;

        let matched = faturas;

        // Passo 1: tentar disambiguar por valor EXATO + vencimento exato
        if (matched.length > 1 && inv.totalAmount && inv.dueDate) {
          const byAmountDate = matched.filter(
            (f) =>
              Math.abs(Math.round(parseFloat(f.valor) * 100) - inv.totalAmount) <= 2 &&
              f.vencimento === inv.dueDate,
          );
          if (byAmountDate.length > 0) matched = byAmountDate;
        }

        // Passo 2: se ainda ambíguo, usar vencimento mais próximo (multi-parcela)
        if (matched.length > 1 && inv.dueDate) {
          const invTime = new Date(inv.dueDate).getTime();
          const sorted = [...matched].sort((a, b) => {
            const da = a.vencimento ? Math.abs(new Date(a.vencimento).getTime() - invTime) : Infinity;
            const db_ = b.vencimento ? Math.abs(new Date(b.vencimento).getTime() - invTime) : Infinity;
            return da - db_;
          });
          matched = [sorted[0]!];
        }

        for (const fatura of matched) {
          if (fatura.nossoNumero !== inv.ourNumber) {
            await db
              .update(faturasTable)
              .set({ nossoNumero: inv.ourNumber })
              .where(eq(faturasTable.id, fatura.id));
            atualizados++;
          }
        }
      } catch (e: unknown) {
        erros.push(`Invoice ${inv.coraId}: ${(e as Error).message}`);
      }
    }

    req.log.info({ total: invoices.length, atualizados }, "sync-nosso-numero concluído");
    res.json({ total: invoices.length, atualizados, erros });
  } catch (err) {
    logger.error({ err }, "Erro ao sincronizar nosso número via Cora");
    res.status(502).json({ error: `Erro ao buscar invoices na Cora: ${(err as Error).message}` });
  }
});

router.post("/cora/registrar-webhook", requireAdmin, async (req, res): Promise<void> => {
  if (!isCoraConfigured()) {
    res.status(400).json({ error: "Integração Cora não configurada." });
    return;
  }

  try {
    const domains = process.env["REPLIT_DOMAINS"] ?? "";
    const primaryDomain = domains.split(",")[0]?.trim();
    const defaultUrl = primaryDomain
      ? `https://${primaryDomain}/api/cora/webhook`
      : null;

    const webhookUrl = (req.body as { url?: string })?.url || defaultUrl;

    if (!webhookUrl) {
      res.status(400).json({ error: "URL do webhook não determinada. Passe o campo 'url' no body." });
      return;
    }

    const result = await registrarWebhook(webhookUrl);

    logger.info({ endpointId: result.endpointId, webhookUrl }, "Webhook Cora registrado");
    res.json({ ok: true, endpointId: result.endpointId, webhookUrl, notifications: result.notifications });
  } catch (err) {
    logger.error({ err }, "Erro ao registrar webhook Cora");
    res.status(502).json({ error: `Erro ao registrar webhook na Cora: ${(err as Error).message}` });
  }
});

export default router;
