import { Router } from "express";
import { eq, isNotNull, count } from "drizzle-orm";
import { db, clientesTable, faturasTable, configuracoesTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import {
  isPedidookConfigured,
  fetchClientes,
  fetchPedidos,
  fetchPedidoById,
  fetchRaw,
  testarConexao,
  calcularValorPedido,
  mapPedidookStatus,
  normalizarCnpjCpf,
  type PedidookCliente,
  type PedidookPedido,
} from "../services/pedidook";
import { logger } from "../lib/logger";

const router = Router();

router.get("/pedidook/status", async (req, res): Promise<void> => {
  const configurado = isPedidookConfigured();

  if (!configurado) {
    res.json({ configurado, ultimaSincronizacao: null, totalClientesSincronizados: 0, totalFaturasSincronizadas: 0 });
    return;
  }

  const [config, diagnostico, totalClientesResult, totalFaturasResult] = await Promise.all([
    db.select({ ultimaSync: configuracoesTable.pedidookUltimaSincronizacao }).from(configuracoesTable).limit(1).catch(() => [{ ultimaSync: null }]),
    testarConexao(),
    db.select({ total: count() }).from(clientesTable).where(isNotNull(clientesTable.pedidookClienteId)),
    db.select({ total: count() }).from(faturasTable).where(isNotNull(faturasTable.pedidookPedidoId)),
  ]);

  const ultimaSincronizacao = config[0]?.ultimaSync?.toISOString() ?? null;

  res.json({
    configurado,
    ultimaSincronizacao,
    totalClientesSincronizados: Number(totalClientesResult[0]?.total ?? 0),
    totalFaturasSincronizadas: Number(totalFaturasResult[0]?.total ?? 0),
    diagnostico,
  });
});

router.post("/pedidook/sync", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) {
    res.status(400).json({ error: "Integração PedidoOk não configurada. Adicione PEDIDOOK_API_TOKEN e PEDIDOOK_TOKEN_PARCEIRO." });
    return;
  }
  try {
    const resultado = await executarSync();
    req.log.info(resultado, "pedidook sync completo concluído");
    res.json(resultado);
  } catch (e: unknown) {
    req.log.error({ err: e }, "pedidook sync falhou");
    res.status(503).json({ error: "Falha na sincronização com PedidoOk", detalhes: (e as Error).message });
  }
});

// ── Função interna compartilhada de sync (completo ou incremental) ──────────
export async function executarSync(alteradoApos?: string): Promise<{
  clientesSincronizados: number;
  faturasSincronizadas: number;
  erros: string[];
  duracaoMs: number;
}> {
  const inicio = Date.now();
  const erros: string[] = [];
  let clientesSincronizados = 0;
  let faturasSincronizadas = 0;

  const [clientes, pedidos] = await Promise.all([
    fetchClientes(alteradoApos).catch((e: Error) => { erros.push(`Clientes: ${e.message}`); return [] as PedidookCliente[]; }),
    fetchPedidos(alteradoApos).catch((e: Error) => { erros.push(`Pedidos: ${e.message}`); return [] as PedidookPedido[]; }),
  ]);

  type ClienteRow = typeof clientesTable.$inferInsert;
  const clienteRows: ClienteRow[] = clientes.map((c) => {
    const { cnpj, documento } = normalizarCnpjCpf(c.cnpj_cpf);
    return {
      pedidookClienteId: String(c.id),
      consentimento: true,
      codigoExterno: c.codigo ?? null,
      nome: c.razao_social || c.fantasia || "Sem nome",
      fantasia: c.fantasia ?? null,
      cnpj,
      documento,
      ieRg: c.ie_rg ?? null,
      telefone: c.telefone?.replace(/\D/g, "") || "00000000000",
      email: c.email_copia_pedido ?? null,
      emailXmlNfe: c.email_xml_nfe ?? null,
      observacao: c.observacao ?? null,
      atendimento: c.atendimento ?? null,
      segmento: c.segmento ?? null,
      limiteCredito: c.limite_credito != null ? String(c.limite_credito) : null,
      latitude: c.latitude != null && c.latitude !== 0 ? String(c.latitude) : null,
      longitude: c.longitude != null && c.longitude !== 0 ? String(c.longitude) : null,
      pontoReferencia: c.ponto_de_referencia ?? null,
      pedidookExcluido: c.excluido ?? false,
      pedidookUltimaAlteracao: c.ultima_alteracao ? new Date(c.ultima_alteracao) : null,
      contatosJson: c.contatos && c.contatos.length > 0 ? JSON.stringify(c.contatos) : null,
      referenciasBancariasJson: c.referencias_bancarias && c.referencias_bancarias.length > 0 ? JSON.stringify(c.referencias_bancarias) : null,
      referenciasComerciais: c.referencias_comerciais && c.referencias_comerciais.length > 0 ? JSON.stringify(c.referencias_comerciais) : null,
      logradouro: c.endereco?.logradouro ?? null,
      numero: c.endereco?.numero ?? null,
      complemento: c.endereco?.complemento ?? null,
      bairro: c.endereco?.bairro ?? null,
      cidade: c.endereco?.cidade ?? null,
      estado: c.endereco?.uf ?? null,
      cep: c.endereco?.cep ?? null,
      logradouroCobranca: c.endereco_cobranca?.logradouro ?? null,
      numeroCobranca: c.endereco_cobranca?.numero ?? null,
      complementoCobranca: c.endereco_cobranca?.complemento ?? null,
      bairroCobranca: c.endereco_cobranca?.bairro ?? null,
      cidadeCobranca: c.endereco_cobranca?.cidade ?? null,
      estadoCobranca: c.endereco_cobranca?.uf ?? null,
      cepCobranca: c.endereco_cobranca?.cep ?? null,
      logradouroEntrega: c.endereco_entrega?.logradouro ?? null,
      numeroEntrega: c.endereco_entrega?.numero ?? null,
      complementoEntrega: c.endereco_entrega?.complemento ?? null,
      bairroEntrega: c.endereco_entrega?.bairro ?? null,
      cidadeEntrega: c.endereco_entrega?.cidade ?? null,
      estadoEntrega: c.endereco_entrega?.uf ?? null,
      cepEntrega: c.endereco_entrega?.cep ?? null,
    };
  });

  const BATCH = 500;
  const pedidookIdParaClienteId = new Map<number, number>();

  for (let i = 0; i < clienteRows.length; i += BATCH) {
    const lote = clienteRows.slice(i, i + BATCH);
    try {
      const { id: _id, createdAt: _ca, updatedAt: _ua, pedidookClienteId: _pk, consentimento: _con, ...updateCols } = lote[0]!;
      void _id; void _ca; void _ua; void _pk; void _con;
      const upserted = await db
        .insert(clientesTable)
        .values(lote)
        .onConflictDoUpdate({ target: clientesTable.pedidookClienteId, set: updateCols as Partial<ClienteRow> })
        .returning({ id: clientesTable.id, pedidookClienteId: clientesTable.pedidookClienteId });

      for (const row of upserted) {
        if (row.pedidookClienteId) pedidookIdParaClienteId.set(Number(row.pedidookClienteId), row.id);
      }
      clientesSincronizados += upserted.length;
    } catch (e: unknown) {
      erros.push(`Lote clientes [${i}–${i + lote.length}]: ${(e as Error).message}`);
    }
  }

  type FaturaRow = typeof faturasTable.$inferInsert;
  const faturaRows: FaturaRow[] = [];

  for (const p of pedidos) {
    if (!p.id_cliente) continue;
    let clienteId = pedidookIdParaClienteId.get(p.id_cliente);
    if (!clienteId) {
      const [found] = await db.select({ id: clientesTable.id }).from(clientesTable).where(eq(clientesTable.pedidookClienteId, String(p.id_cliente))).limit(1);
      if (!found) continue;
      clienteId = found.id;
      pedidookIdParaClienteId.set(p.id_cliente, clienteId);
    }

    const valorCalculado = calcularValorPedido(p.itens);
    const vencimento = p.faturamento ?? p.previsao_entrega ?? p.emissao ?? new Date().toISOString().slice(0, 10);

    faturaRows.push({
      pedidookPedidoId: String(p.id),
      clienteId,
      valor: valorCalculado.toFixed(2),
      vencimento: vencimento.slice(0, 10),
      status: mapPedidookStatus(p.situacao),
      emissao: p.emissao ? p.emissao.slice(0, 10) : null,
      numeroPedido: p.numero != null ? String(p.numero) : null,
      pedidookPedidoNumero: p.numero != null ? String(p.numero) : null,
      descricao: p.numero != null ? `Pedido #${p.numero}` : "Pedido PedidoOk",
      formaPagamento: p.forma_pagamento ?? null,
      observacao: p.observacao_cliente ?? null,
      pedidookSituacao: p.situacao ?? null,
      pedidookStatus: p.status ?? null,
      pedidookOrdemCompra: p.ordem_compra ?? null,
      pedidookFaturamento: p.faturamento ? p.faturamento.slice(0, 10) : null,
      pedidookPrevisaoEntrega: p.previsao_entrega ? p.previsao_entrega.slice(0, 10) : null,
      pedidookIdVendedor: p.id_vendedor != null ? String(p.id_vendedor) : null,
      pedidookValorFrete: p.valor_frete != null ? String(p.valor_frete) : null,
      pedidookTipoDesconto: p.tipo_desconto_acrescimo ?? null,
      descontoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo !== "acrescimo" ? String(p.valor_desconto_acrescimo) : null,
      acrescimoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo === "acrescimo" ? String(p.valor_desconto_acrescimo) : null,
      pedidookCondicaoPagamento: p.condicao_pagamento ? JSON.stringify(p.condicao_pagamento) : null,
      pedidookBaseVencimento: p.base_vencimento ?? null,
      pedidookTransportadora: p.transportadora ?? null,
      pedidookTransportadoraContato: p.transportadora_contato ?? null,
      pedidookTipoFrete: p.tipo_frete ?? null,
      pedidookObservacaoRepresentada: p.observacao_representada ?? null,
      pedidookItensJson: p.itens && p.itens.length > 0 ? JSON.stringify(p.itens) : null,
      pedidookUltimaAlteracao: p.ultima_alteracao ? new Date(p.ultima_alteracao) : null,
      nossoNumero: p.nosso_numero ?? null,
    });
  }

  for (let i = 0; i < faturaRows.length; i += BATCH) {
    const lote = faturaRows.slice(i, i + BATCH);
    try {
      const { id: _id, createdAt: _ca, updatedAt: _ua, pedidookPedidoId: _pk, ...updateCols } = lote[0]!;
      void _id; void _ca; void _ua; void _pk;
      await db.insert(faturasTable).values(lote).onConflictDoUpdate({ target: faturasTable.pedidookPedidoId, set: updateCols as Partial<FaturaRow> });
      faturasSincronizadas += lote.length;
    } catch (e: unknown) {
      erros.push(`Lote faturas [${i}–${i + lote.length}]: ${(e as Error).message}`);
    }
  }

  const agora = new Date();
  await db.update(configuracoesTable).set({ pedidookUltimaSincronizacao: agora }).catch(() => {});

  return { clientesSincronizados, faturasSincronizadas, erros, duracaoMs: Date.now() - inicio };
}

// ── Sync incremental (somente alterados desde a última sync) ─────────────────
router.post("/pedidook/sync-incremental", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) {
    res.status(400).json({ error: "Integração PedidoOk não configurada." });
    return;
  }
  try {
    const [config] = await db.select({ ultimaSync: configuracoesTable.pedidookUltimaSincronizacao }).from(configuracoesTable).limit(1);
    const alteradoApos = config?.ultimaSync?.toISOString();
    const resultado = await executarSync(alteradoApos);
    req.log.info(resultado, "pedidook sync incremental concluído");
    res.json(resultado);
  } catch (e: unknown) {
    req.log.error({ err: e }, "pedidook sync incremental falhou");
    res.status(503).json({ error: "Falha na sincronização incremental", detalhes: (e as Error).message });
  }
});

// ── Sync individual de uma fatura específica ─────────────────────────────────
router.post("/pedidook/faturas/:id/sync", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) {
    res.status(400).json({ error: "Integração PedidoOk não configurada." });
    return;
  }

  const faturaId = Number(req.params["id"]);
  if (isNaN(faturaId)) { res.status(400).json({ error: "ID inválido" }); return; }

  const [fatura] = await db.select().from(faturasTable).where(eq(faturasTable.id, faturaId)).limit(1);
  if (!fatura) { res.status(404).json({ error: "Fatura não encontrada" }); return; }
  if (!fatura.pedidookPedidoId) {
    res.status(400).json({ error: "Esta fatura não está vinculada ao PedidoOk" });
    return;
  }

  try {
    const p = await fetchPedidoById(Number(fatura.pedidookPedidoId));
    if (!p) {
      res.status(404).json({ error: `Pedido ${fatura.pedidookPedidoId} não encontrado no PedidoOk` });
      return;
    }

    const valorCalculado = calcularValorPedido(p.itens);
    const vencimento = p.faturamento ?? p.previsao_entrega ?? p.emissao ?? fatura.vencimento;

    await db.update(faturasTable).set({
      valor: valorCalculado > 0 ? valorCalculado.toFixed(2) : fatura.valor,
      vencimento: vencimento.slice(0, 10),
      status: mapPedidookStatus(p.situacao),
      emissao: p.emissao ? p.emissao.slice(0, 10) : fatura.emissao,
      numeroPedido: p.numero != null ? String(p.numero) : fatura.numeroPedido,
      pedidookPedidoNumero: p.numero != null ? String(p.numero) : fatura.pedidookPedidoNumero,
      descricao: p.numero != null ? `Pedido #${p.numero}` : fatura.descricao,
      formaPagamento: p.forma_pagamento ?? fatura.formaPagamento,
      observacao: p.observacao_cliente ?? fatura.observacao,
      pedidookSituacao: p.situacao ?? null,
      pedidookStatus: p.status ?? null,
      pedidookOrdemCompra: p.ordem_compra ?? null,
      pedidookFaturamento: p.faturamento ? p.faturamento.slice(0, 10) : null,
      pedidookPrevisaoEntrega: p.previsao_entrega ? p.previsao_entrega.slice(0, 10) : null,
      pedidookIdVendedor: p.id_vendedor != null ? String(p.id_vendedor) : null,
      pedidookValorFrete: p.valor_frete != null ? String(p.valor_frete) : null,
      pedidookTipoDesconto: p.tipo_desconto_acrescimo ?? null,
      descontoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo !== "acrescimo" ? String(p.valor_desconto_acrescimo) : null,
      acrescimoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo === "acrescimo" ? String(p.valor_desconto_acrescimo) : null,
      pedidookCondicaoPagamento: p.condicao_pagamento ? JSON.stringify(p.condicao_pagamento) : null,
      pedidookBaseVencimento: p.base_vencimento ?? null,
      pedidookTransportadora: p.transportadora ?? null,
      pedidookTransportadoraContato: p.transportadora_contato ?? null,
      pedidookTipoFrete: p.tipo_frete ?? null,
      pedidookObservacaoRepresentada: p.observacao_representada ?? null,
      pedidookItensJson: p.itens && p.itens.length > 0 ? JSON.stringify(p.itens) : null,
      pedidookUltimaAlteracao: p.ultima_alteracao ? new Date(p.ultima_alteracao) : null,
      nossoNumero: p.nosso_numero ?? fatura.nossoNumero,
    }).where(eq(faturasTable.id, faturaId));

    req.log.info({ faturaId, pedidookPedidoId: fatura.pedidookPedidoId }, "fatura sincronizada individualmente");
    res.json({ ok: true, mensagem: `Fatura #${faturaId} sincronizada com sucesso (Pedido ${fatura.pedidookPedidoId})` });
  } catch (e: unknown) {
    req.log.error({ err: e, faturaId }, "sync individual falhou");
    res.status(503).json({ error: "Falha ao sincronizar fatura", detalhes: (e as Error).message });
  }
});

router.get("/pedidook/debug-sample", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) { res.status(400).json({ error: "não configurado" }); return; }
  const [clientes, pedidos] = await Promise.all([
    fetchRaw("/clientes/").catch((e: Error) => ({ error: e.message })),
    fetchRaw("/pedidos/").catch((e: Error) => ({ error: e.message })),
  ]);
  res.json({ clientes, pedidos });
});

router.get("/pedidook/debug-pedido/:id", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) { res.status(400).json({ error: "não configurado" }); return; }
  const id = req.params["id"];
  const [byPath, byQuery] = await Promise.all([
    fetchRaw(`/pedidos/${id}/`).catch((e: Error) => ({ errorPath: e.message })),
    fetchRaw(`/pedidos/?numero=${id}`).catch((e: Error) => ({ errorQuery: e.message })),
  ]);
  res.json({ byPath, byQuery });
});

export default router;
