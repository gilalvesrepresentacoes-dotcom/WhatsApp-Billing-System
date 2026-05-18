import { Router } from "express";
import { eq, isNotNull, count } from "drizzle-orm";
import { db, clientesTable, faturasTable, configuracoesTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import { isPedidookConfigured, fetchClientes, fetchPedidos, testarConexao, type PedidookCliente, type PedidookPedido } from "../services/pedidook";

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

    const pedidookIdParaClienteId = new Map<string, number>();

    for (const c of clientes) {
      try {
        const nome = c.nome_fantasia || c.razao_social || "Sem nome";
        const telefone = c.celular || c.telefone || "00000000000";
        const documento = c.cpf_cnpj ?? null;

        const existing = await db
          .select({ id: clientesTable.id })
          .from(clientesTable)
          .where(eq(clientesTable.pedidookClienteId, c.id))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(clientesTable)
            .set({
              nome,
              telefone,
              cnpj: documento?.length === 18 ? documento : null,
              documento: documento?.length !== 18 ? documento : null,
              email: c.email ?? null,
              logradouro: c.logradouro ?? null,
              numero: c.numero ?? null,
              complemento: c.complemento ?? null,
              bairro: c.bairro ?? null,
              cidade: c.cidade ?? null,
              estado: c.estado ?? null,
              cep: c.cep ?? null,
            })
            .where(eq(clientesTable.id, existing[0]!.id));
          pedidookIdParaClienteId.set(c.id, existing[0]!.id);
          clientesAtualizados++;
        } else {
          const [inserted] = await db
            .insert(clientesTable)
            .values({
              pedidookClienteId: c.id,
              nome,
              telefone,
              cnpj: documento?.length === 18 ? documento : null,
              documento: documento?.length !== 18 ? documento : null,
              email: c.email ?? null,
              logradouro: c.logradouro ?? null,
              numero: c.numero ?? null,
              complemento: c.complemento ?? null,
              bairro: c.bairro ?? null,
              cidade: c.cidade ?? null,
              estado: c.estado ?? null,
              cep: c.cep ?? null,
              consentimento: true,
            })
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
        const clientePedidookId = p.cliente?.id;
        if (!clientePedidookId) continue;

        let clienteId = pedidookIdParaClienteId.get(clientePedidookId);
        if (!clienteId) {
          const [found] = await db
            .select({ id: clientesTable.id })
            .from(clientesTable)
            .where(eq(clientesTable.pedidookClienteId, clientePedidookId))
            .limit(1);
          if (!found) continue;
          clienteId = found.id;
        }

        const valor = String(p.valor_liquido ?? p.valor_total ?? "0");
        const vencimento = p.data_faturamento ?? p.previsao_entrega ?? p.data ?? new Date().toISOString().slice(0, 10);
        const emissaoPedido = p.data ? p.data.slice(0, 10) : null;
        const status = mapPedidookStatus(p.situacao);

        const existing = await db
          .select({ id: faturasTable.id })
          .from(faturasTable)
          .where(eq(faturasTable.pedidookPedidoId, p.id))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(faturasTable)
            .set({
              valor,
              vencimento: vencimento.slice(0, 10),
              status,
              emissaoPedido: emissaoPedido ?? undefined,
              numeroPedido: p.numero ?? null,
              pedidookPedidoNumero: p.numero ?? null,
              observacao: p.observacoes ?? null,
              vendedor: p.vendedor ?? null,
              representada: p.representada ?? null,
              formaPagamento: p.forma_pagamento ?? null,
            })
            .where(eq(faturasTable.id, existing[0]!.id));
          faturasAtualizadas++;
        } else {
          await db.insert(faturasTable).values({
            pedidookPedidoId: p.id,
            pedidookPedidoNumero: p.numero ?? null,
            clienteId,
            valor,
            vencimento: vencimento.slice(0, 10),
            status,
            emissaoPedido: emissaoPedido ?? undefined,
            numeroPedido: p.numero ?? null,
            descricao: p.numero ? `Pedido #${p.numero}` : "Pedido PedidoOk",
            observacao: p.observacoes ?? null,
            vendedor: p.vendedor ?? null,
            representada: p.representada ?? null,
            formaPagamento: p.forma_pagamento ?? null,
          });
          faturasImportadas++;
        }
      } catch (e: unknown) {
        erros.push(`Pedido ${p.id}: ${(e as Error).message}`);
      }
    }

    const agora = new Date();
    await db
      .update(configuracoesTable)
      .set({ pedidookUltimaSincronizacao: agora })
      .catch(() => {});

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

function mapPedidookStatus(situacao?: string | null): "pendente" | "atrasado" | "pago" {
  if (!situacao) return "pendente";
  const s = situacao.toLowerCase();
  if (s.includes("pago") || s.includes("faturado") || s.includes("entregue")) return "pago";
  if (s.includes("cancelado") || s.includes("vencido")) return "atrasado";
  return "pendente";
}

export default router;
