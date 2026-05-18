import { Router } from "express";
import { eq, isNotNull, count } from "drizzle-orm";
import { db, clientesTable, faturasTable, configuracoesTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import {
  isPedidookConfigured,
  fetchClientes,
  fetchPedidos,
  fetchRaw,
  testarConexao,
  calcularValorPedido,
  mapPedidookStatus,
  normalizarCnpjCpf,
  type PedidookCliente,
  type PedidookPedido,
} from "../services/pedidook";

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

  const inicio = Date.now();
  const erros: string[] = [];
  let clientesSincronizados = 0;
  let faturasSincronizadas = 0;

  try {
    const [clientes, pedidos] = await Promise.all([
      fetchClientes().catch((e: Error) => { erros.push(`Clientes: ${e.message}`); return [] as PedidookCliente[]; }),
      fetchPedidos().catch((e: Error) => { erros.push(`Pedidos: ${e.message}`); return [] as PedidookPedido[]; }),
    ]);

    // ── Clientes: preparar todos os rows e fazer batch upserts em lotes de 500 ──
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
          .onConflictDoUpdate({
            target: clientesTable.pedidookClienteId,
            set: updateCols as Partial<ClienteRow>,
          })
          .returning({ id: clientesTable.id, pedidookClienteId: clientesTable.pedidookClienteId });

        for (const row of upserted) {
          if (row.pedidookClienteId) {
            pedidookIdParaClienteId.set(Number(row.pedidookClienteId), row.id);
          }
        }
        clientesSincronizados += upserted.length;
      } catch (e: unknown) {
        erros.push(`Lote clientes [${i}–${i + lote.length}]: ${(e as Error).message}`);
      }
    }

    // ── Pedidos: mapear para faturas e fazer batch upserts ──
    type FaturaRow = typeof faturasTable.$inferInsert;
    const faturaRows: FaturaRow[] = [];

    for (const p of pedidos) {
      if (!p.id_cliente) continue;
      const clienteId = pedidookIdParaClienteId.get(p.id_cliente);
      if (!clienteId) continue;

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
      });
    }

    for (let i = 0; i < faturaRows.length; i += BATCH) {
      const lote = faturaRows.slice(i, i + BATCH);
      try {
        const { id: _id, createdAt: _ca, updatedAt: _ua, pedidookPedidoId: _pk, ...updateCols } = lote[0]!;
        void _id; void _ca; void _ua; void _pk;
        await db
          .insert(faturasTable)
          .values(lote)
          .onConflictDoUpdate({
            target: faturasTable.pedidookPedidoId,
            set: updateCols as Partial<FaturaRow>,
          });
        faturasSincronizadas += lote.length;
      } catch (e: unknown) {
        erros.push(`Lote faturas [${i}–${i + lote.length}]: ${(e as Error).message}`);
      }
    }

    const agora = new Date();
    await db.update(configuracoesTable).set({ pedidookUltimaSincronizacao: agora }).catch(() => {});

    req.log.info({ clientesSincronizados, faturasSincronizadas, erros: erros.length }, "pedidook sync concluído");

    res.json({
      clientesSincronizados,
      faturasSincronizadas,
      erros,
      duracaoMs: Date.now() - inicio,
    });
  } catch (e: unknown) {
    req.log.error({ err: e }, "pedidook sync falhou");
    res.status(503).json({ error: "Falha na sincronização com PedidoOk", detalhes: (e as Error).message });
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

export default router;
