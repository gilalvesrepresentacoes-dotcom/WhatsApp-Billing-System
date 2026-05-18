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
  let clientesImportados = 0;
  let clientesAtualizados = 0;
  let faturasImportadas = 0;
  let faturasAtualizadas = 0;

  try {
    const [clientes, pedidos] = await Promise.all([
      fetchClientes().catch((e: Error) => { erros.push(`Clientes: ${e.message}`); return [] as PedidookCliente[]; }),
      fetchPedidos().catch((e: Error) => { erros.push(`Pedidos: ${e.message}`); return [] as PedidookPedido[]; }),
    ]);

    const pedidookIdParaClienteId = new Map<number, number>();

    for (const c of clientes) {
      try {
        const nome = c.razao_social || c.fantasia || "Sem nome";
        const telefone = c.telefone?.replace(/\D/g, "") || "00000000000";
        const { cnpj, documento } = normalizarCnpjCpf(c.cnpj_cpf);
        const pedidookId = String(c.id);

        const dadosCliente = {
          codigoExterno: c.codigo ?? null,
          nome,
          fantasia: c.fantasia ?? null,
          cnpj,
          documento,
          ieRg: c.ie_rg ?? null,
          telefone,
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

        const existing = await db
          .select({ id: clientesTable.id })
          .from(clientesTable)
          .where(eq(clientesTable.pedidookClienteId, pedidookId))
          .limit(1);

        if (existing.length > 0) {
          await db.update(clientesTable).set(dadosCliente).where(eq(clientesTable.id, existing[0]!.id));
          pedidookIdParaClienteId.set(c.id, existing[0]!.id);
          clientesAtualizados++;
        } else {
          const [inserted] = await db
            .insert(clientesTable)
            .values({ ...dadosCliente, pedidookClienteId: pedidookId, consentimento: true })
            .returning({ id: clientesTable.id });
          if (inserted) {
            pedidookIdParaClienteId.set(c.id, inserted.id);
            clientesImportados++;
          }
        }
      } catch (e: unknown) {
        erros.push(`Cliente ${c.id}: ${(e as Error).message}`);
      }
    }

    for (const p of pedidos) {
      try {
        if (!p.id_cliente) continue;

        let clienteId = pedidookIdParaClienteId.get(p.id_cliente);
        if (!clienteId) {
          const [found] = await db
            .select({ id: clientesTable.id })
            .from(clientesTable)
            .where(eq(clientesTable.pedidookClienteId, String(p.id_cliente)))
            .limit(1);
          if (!found) continue;
          clienteId = found.id;
        }

        const valorCalculado = calcularValorPedido(p.itens);
        const valor = String(valorCalculado.toFixed(2));
        const vencimento = p.faturamento ?? p.previsao_entrega ?? p.emissao ?? new Date().toISOString().slice(0, 10);
        const status = mapPedidookStatus(p.situacao);
        const pedidookId = String(p.id);

        const dadosFatura = {
          valor,
          vencimento: vencimento.slice(0, 10),
          status,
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
        };

        const existing = await db
          .select({ id: faturasTable.id })
          .from(faturasTable)
          .where(eq(faturasTable.pedidookPedidoId, pedidookId))
          .limit(1);

        if (existing.length > 0) {
          await db.update(faturasTable).set(dadosFatura).where(eq(faturasTable.id, existing[0]!.id));
          faturasAtualizadas++;
        } else {
          await db.insert(faturasTable).values({ ...dadosFatura, pedidookPedidoId: pedidookId, clienteId });
          faturasImportadas++;
        }
      } catch (e: unknown) {
        erros.push(`Pedido ${p.id}: ${(e as Error).message}`);
      }
    }

    const agora = new Date();
    await db.update(configuracoesTable).set({ pedidookUltimaSincronizacao: agora }).catch(() => {});

    req.log.info({ clientesImportados, clientesAtualizados, faturasImportadas, faturasAtualizadas, erros: erros.length }, "pedidook sync concluído");

    res.json({
      clientesImportados,
      clientesAtualizados,
      faturasImportadas,
      faturasAtualizadas,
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
