import { Router } from "express";
import { eq, isNotNull, count, sql, isNull, inArray, and, ne } from "drizzle-orm";
import { db, clientesTable, faturasTable, configuracoesTable, enviosTable, historicoMensagensTable } from "@workspace/db";
import { requireAdmin } from "../middleware";
import {
  isPedidookConfigured,
  fetchClientes,
  fetchPedidos,
  fetchCobrancas,
  fetchPedidoById,
  fetchRaw,
  httpsRequest,
  testarConexao,
  calcularValorPedido,
  mapPedidookStatus,
  normalizarCnpjCpf,
  gerarSenhaAleatoria,
  PEDIDOOK_BASE,
  type PedidookCliente,
  type PedidookPedido,
  type PedidookCobranca,
} from "../services/pedidook";
import { logger } from "../lib/logger";

const router = Router();

// Converte string de data do PedidoOk para "YYYY-MM-DD" no fuso de São Paulo.
// O PedidoOk retorna datetimes em UTC (ex: "2026-04-29T21:00:00Z" = meia-noite BRT 30/04),
// portanto `.slice(0, 10)` gravaria um dia a menos. Usamos Intl para corrigir.
const BR_TZ = "America/Sao_Paulo";
const brDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BR_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function toDateBR(dateStr: string | undefined | null): string | null {
  if (!dateStr) return null;
  // Se já é só "YYYY-MM-DD" (sem componente de hora), usa direto
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr.slice(0, 10); // fallback seguro
  return brDateFormatter.format(d); // retorna "YYYY-MM-DD" no fuso BR
}

// Retorna a data base do pedido conforme base_vencimento ("emissao" | "faturamento" | "entrega")
function getBaseDatePedido(p: PedidookPedido): string {
  const baseRef = (p.base_vencimento ?? "emissao").toLowerCase();
  let d: string | null = null;
  if (baseRef === "faturamento") d = toDateBR(p.faturamento);
  else if (baseRef === "entrega") d = toDateBR(p.previsao_entrega);
  else d = toDateBR(p.emissao);
  return d ?? toDateBR(p.faturamento) ?? toDateBR(p.previsao_entrega) ?? brDateFormatter.format(new Date());
}

// Adiciona N dias a uma data "YYYY-MM-DD" no fuso BR
function addDaysBR(baseDate: string, days: number): string {
  if (days === 0) return baseDate;
  const d = new Date(`${baseDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return brDateFormatter.format(d);
}

// Extrai as parcelas ordenadas de condicao_pagamento (array de dias)
function extrairParcelas(p: PedidookPedido): number[] {
  const raw = Array.isArray(p.condicao_pagamento)
    ? (p.condicao_pagamento as unknown as number[]).filter((v) => typeof v === "number")
    : [];
  return [...raw].sort((a, b) => a - b); // ascendente: [30, 60, 90]
}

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

// ── Mutex global: impede execuções simultâneas de qualquer sync ─────────────
let syncEmAndamento = false;

router.post("/pedidook/sync", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) {
    res.status(400).json({ error: "Integração PedidoOk não configurada. Adicione PEDIDOOK_API_TOKEN e PEDIDOOK_TOKEN_PARCEIRO." });
    return;
  }
  if (syncEmAndamento) {
    res.status(409).json({ error: "Sincronização já em andamento. Aguarde o término antes de iniciar outra." });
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
  if (syncEmAndamento) {
    logger.warn("executarSync ignorado: sync já em andamento");
    return { clientesSincronizados: 0, faturasSincronizadas: 0, erros: ["Sync já em andamento — tente novamente em alguns minutos."], duracaoMs: 0 };
  }
  syncEmAndamento = true;
  const inicio = Date.now();
  const erros: string[] = [];
  let clientesSincronizados = 0;
  let faturasSincronizadas = 0;

  // ── Limpeza prévia (sync completo) ──────────────────────────────────────────
  // Em um sync completo (sem filtro de data), apaga TODAS as faturas originadas
  // do PedidoOk antes de reimportar. Isso elimina registros obsoletos causados
  // por mudanças de formato (ex.: parcelado → único) entre versões do sync.
  // Além das faturas com pedidookPedidoId preenchido, apaga também registros
  // legados criados por versões antigas do código que não gravavam esse campo.
  // Salva campos definidos localmente (Cora ou usuário) antes do DELETE completo.
  // O sync completo apaga e recria todas as faturas PedidoOk; campos como
  // nosso_numero (Cora), status=pago, caixa_conta, categoria e carteira_cnab
  // são perdidos porque o PedidoOk não os conhece. Salvamos aqui e restauramos
  // após o upsert para qualquer row que não trouxe esses valores do PedidoOk.
  // Formato: pedidookPedidoId → campos a preservar
  type DadosLocaisSalvos = {
    oldId: number;
    status: string;
    pagoR: string | null;
    dataPagamento: Date | null;
    formaPagamento: string | null;
    nossoNumero: string | null;
    caixaConta: string | null;
    categoria: string | null;
    carteiraCnab: string | null;
    linkPagamento: string | null;
    infinitepayLink: string | null;
    infinitepayOrderNsu: string | null;
    infinitepaySlug: string | null;
    infinitepayStatus: string | null;
  };
  const dadosLocais = new Map<string, DadosLocaisSalvos>();

  // Envios e historico_mensagens serão perdidos pelo cascade/set-null durante a
  // deleção das faturas. Salvamos aqui para restaurar com os novos IDs após o upsert.
  type SavedEnvio = Omit<typeof enviosTable.$inferSelect, "id">;
  const savedEnvios: (SavedEnvio & { oldFaturaId: number })[] = [];
  const savedHistoricoLinks: { historicoId: number; oldFaturaId: number }[] = [];

  if (!alteradoApos) {
    try {
      const rows = await db
        .select({
          id: faturasTable.id,
          pedidookPedidoId: faturasTable.pedidookPedidoId,
          status: faturasTable.status,
          pagoR: faturasTable.pagoR,
          dataPagamento: faturasTable.dataPagamento,
          formaPagamento: faturasTable.formaPagamento,
          nossoNumero: faturasTable.nossoNumero,
          caixaConta: faturasTable.caixaConta,
          categoria: faturasTable.categoria,
          carteiraCnab: faturasTable.carteiraCnab,
          linkPagamento: faturasTable.linkPagamento,
          infinitepayLink: faturasTable.infinitepayLink,
          infinitepayOrderNsu: faturasTable.infinitepayOrderNsu,
          infinitepaySlug: faturasTable.infinitepaySlug,
          infinitepayStatus: faturasTable.infinitepayStatus,
        })
        .from(faturasTable)
        .where(isNotNull(faturasTable.pedidookPedidoId));
      for (const r of rows) {
        if (r.pedidookPedidoId) dadosLocais.set(r.pedidookPedidoId, { ...r, oldId: r.id });
      }
      logger.info({ count: dadosLocais.size }, "dados locais salvos antes do resync");
    } catch (e) {
      logger.warn({ err: e }, "Falha ao salvar dados locais antes do sync");
    }

    // Salva envios (cascade delete) e links de historico_mensagens (set null)
    if (dadosLocais.size > 0) {
      const oldIds = [...dadosLocais.values()].map((d) => d.oldId);
      const SAVE_BATCH = 200; // BATCH ainda não foi declarado aqui (está abaixo)
      try {
        for (let i = 0; i < oldIds.length; i += SAVE_BATCH) {
          const lote = oldIds.slice(i, i + SAVE_BATCH);
          const envioRows = await db.select().from(enviosTable).where(inArray(enviosTable.faturaId, lote));
          for (const e of envioRows) {
            if (e.faturaId != null) savedEnvios.push({ ...e, oldFaturaId: e.faturaId });
          }
          const histRows = await db
            .select({ id: historicoMensagensTable.id, faturaId: historicoMensagensTable.faturaId })
            .from(historicoMensagensTable)
            .where(and(isNotNull(historicoMensagensTable.faturaId), inArray(historicoMensagensTable.faturaId, lote)));
          for (const h of histRows) {
            if (h.faturaId) savedHistoricoLinks.push({ historicoId: h.id, oldFaturaId: h.faturaId });
          }
        }
        logger.info({ envios: savedEnvios.length, historicoLinks: savedHistoricoLinks.length }, "envios e historico salvos antes do resync");
      } catch (e) {
        logger.warn({ err: e }, "Falha ao salvar envios/historico antes do sync");
      }
    }
  }

  // ── Busca dados do PedidoOk ANTES de qualquer DELETE ────────────────────────
  // O DELETE só acontece depois de confirmar que a API retornou dados válidos.
  // Se a API estiver fora do ar ou retornar vazio em um sync completo, abortamos
  // sem tocar no banco — evita apagar milhares de registros por falha temporária.
  const [clientes, pedidos, cobrancas] = await Promise.all([
    fetchClientes(alteradoApos).catch((e: Error) => { erros.push(`Clientes: ${e.message}`); return [] as PedidookCliente[]; }),
    fetchPedidos(alteradoApos).catch((e: Error) => { erros.push(`Pedidos: ${e.message}`); return [] as PedidookPedido[]; }),
    fetchCobrancas(alteradoApos).catch((e: Error) => {
      logger.warn({ err: e }, "Falha ao buscar cobranças PedidoOk — módulo financeiro pode não estar ativo na conta");
      erros.push(`Cobranças: ${e.message}`);
      return [] as PedidookCobranca[];
    }),
  ]);

  // Guard de segurança: sync completo com 0 clientes E 0 pedidos = API fora do ar
  // ou credenciais inválidas. Não apagamos nada — retorna erro imediatamente.
  if (!alteradoApos && clientes.length === 0 && pedidos.length === 0) {
    const motivo = erros.length > 0
      ? erros.join("; ")
      : "PedidoOk retornou 0 clientes e 0 pedidos — possível falha temporária da API";
    logger.warn({ erros }, "Sync completo abortado: API retornou vazio, banco preservado");
    syncEmAndamento = false;
    return { clientesSincronizados: 0, faturasSincronizadas: 0, erros: [motivo], duracaoMs: Date.now() - inicio };
  }

  // ── Limpeza prévia (sync completo) — só executa se API retornou dados ────────
  // NOTA: o DELETE-all de faturas PedidoOk foi removido propositalmente.
  // O UPSERT abaixo (ON CONFLICT pedidook_pedido_id DO UPDATE) atualiza os registros
  // in-place, preservando os IDs de banco existentes. Isso evita que um formulário
  // aberto pelo operador receba 404 ao salvar porque o ID mudou durante o sync.
  // Pedidos removidos do PedidoOk são limpos num passo separado APÓS o UPSERT.
  if (!alteradoApos) {
    try {
      // Legados: pedidookPedidoId nulo mas descrição no padrão PedidoOk (formato antigo)
      const r2 = await db.execute(sql`
        DELETE FROM faturas
        WHERE pedidook_pedido_id IS NULL
          AND numero_pedido IS NOT NULL
          AND (
            descricao LIKE 'Parcela %'
            OR descricao LIKE 'Pedido #%'
            OR descricao LIKE 'Pedido PedidoOk%'
            OR descricao LIKE 'Saldo em%'
            OR descricao LIKE 'Parcelas Vencidas%'
          )
      `);
      const legadosRemovidos = typeof r2.rowCount === "number" ? r2.rowCount : 0;
      if (legadosRemovidos > 0) {
        logger.info({ legadosRemovidos }, "Faturas legado PedidoOk removidas");
      }
    } catch (e) {
      logger.warn({ err: e }, "Falha ao limpar faturas legado PedidoOk");
    }

    // NOTA: A limpeza prévia de clientes PedidoOk foi removida intencionalmente.
    // O passo anterior apaga TODAS as faturas PedidoOk, o que tornava a condição
    // "sem faturas" verdadeira para quase todos os clientes — fazendo o DELETE
    // apagar registros que o upsert seguinte precisaria recriar, gerando duplicatas
    // quando o pre-link por telefone/CNPJ falhava.
    // O upsert com ON CONFLICT (pedidook_cliente_id) DO UPDATE atualiza os registros
    // existentes in-place; não há necessidade de apagar e recriar.
  }

  // Indexa cobranças por id_pedido (apenas não excluídas, com id_pedido preenchido)
  const cobrancasByPedidoId = new Map<number, PedidookCobranca[]>();
  for (const c of cobrancas) {
    if (!c.id_pedido || c.excluido) continue;
    const arr = cobrancasByPedidoId.get(c.id_pedido) ?? [];
    arr.push(c);
    cobrancasByPedidoId.set(c.id_pedido, arr);
  }
  logger.info({ totalCobrancas: cobrancas.length, pedidosComCobranca: cobrancasByPedidoId.size }, "cobranças PedidoOk carregadas");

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
      telefone: (() => {
        const primary = c.telefone?.replace(/\D/g, "");
        if (primary && primary.length >= 10) return primary;
        // Fallback: celular ou telefone de contatos
        const celular = c.contatos?.find(ct => ct.celular)?.celular?.replace(/\D/g, "");
        if (celular && celular.length >= 10) return celular;
        const telContato = c.contatos?.find(ct => ct.telefone)?.telefone?.replace(/\D/g, "");
        if (telContato && telContato.length >= 10) return telContato;
        return "00000000000";
      })(),
      email: c.email_copia_pedido || c.contatos?.find(ct => !!ct.email)?.email || null,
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

  // Batch size para INSERT/UPSERT — 200 registros por round-trip ao banco
  const BATCH = 200;
  const pedidookIdParaClienteId = new Map<number, number>();

  // ── Passo 0a: Corrigir sequence de clientes (pode ficar atrás do max id) ───
  await db.execute(sql`SELECT setval('clientes_id_seq', COALESCE((SELECT MAX(id) FROM clientes), 1))`).catch(() => {});

  // ── Passo 0b: Vincular clientes existentes sem pedidook_cliente_id ─────────
  // Clientes criados manualmente antes da integração (ex: Iolanda) são identificados
  // por telefone, CNPJ ou documento e recebem o pedidook_cliente_id correspondente.
  // Assim o upsert seguinte atualiza o registro existente em vez de criar um duplicado.
  for (let i = 0; i < clienteRows.length; i += BATCH) {
    const lote = clienteRows.slice(i, i + BATCH);
    const linkaveis = lote.filter(
      (r) => r.cnpj || r.documento || (r.telefone && r.telefone !== "00000000000"),
    );
    if (linkaveis.length === 0) continue;

    const values = linkaveis.map(
      (r) => sql`(${r.pedidookClienteId}, ${r.cnpj ?? null}, ${r.documento ?? null}, ${r.telefone ?? null})`,
    );

    // DISTINCT ON (v.pid) garante que cada pedidook_cliente_id seja atribuído
    // a no máximo um cliente existente, evitando violação do UNIQUE constraint.
    await db.execute(sql`
      UPDATE clientes AS c
      SET pedidook_cliente_id = best.pid
      FROM (
        SELECT DISTINCT ON (v.pid)
          c2.id  AS client_id,
          v.pid
        FROM (VALUES ${sql.join(values, sql`, `)}) AS v(pid, cnpj, documento, telefone)
        JOIN clientes c2 ON c2.pedidook_cliente_id IS NULL
          AND (
            (c2.cnpj      = v.cnpj      AND v.cnpj      IS NOT NULL AND v.cnpj      != '')
            OR (c2.documento = v.documento AND v.documento IS NOT NULL AND v.documento != '')
            OR (c2.telefone  = v.telefone  AND v.telefone  IS NOT NULL AND v.telefone  NOT IN ('00000000000', ''))
            -- PedidoOk sem prefixo '55'; CobraWhats com '55'
            OR ('55' || v.telefone = c2.telefone AND v.telefone IS NOT NULL AND LENGTH(v.telefone) >= 10 AND v.telefone NOT IN ('00000000000', ''))
          )
        ORDER BY v.pid, c2.id
      ) AS best
      WHERE c.id = best.client_id
    `).catch((e) => {
      logger.warn({ err: e, loteInicio: i }, "Falha no pre-link de clientes PedidoOk");
    });
  }

  for (let i = 0; i < clienteRows.length; i += BATCH) {
    const lote = clienteRows.slice(i, i + BATCH);
    try {
      const upserted = await db
        .insert(clientesTable)
        .values(lote)
        .onConflictDoUpdate({
          target: clientesTable.pedidookClienteId,
          // Usa sql`excluded.coluna` para referenciar o valor da linha sendo inserida,
          // garantindo que cada registro existente seja atualizado com seus próprios dados novos
          set: {
            codigoExterno: sql`excluded.codigo_externo`,
            nome: sql`excluded.nome`,
            fantasia: sql`excluded.fantasia`,
            cnpj: sql`excluded.cnpj`,
            documento: sql`excluded.documento`,
            ieRg: sql`excluded.ie_rg`,
            telefone: sql`excluded.telefone`,
            email: sql`excluded.email`,
            emailXmlNfe: sql`excluded.email_xml_nfe`,
            observacao: sql`excluded.observacao`,
            atendimento: sql`excluded.atendimento`,
            segmento: sql`excluded.segmento`,
            limiteCredito: sql`excluded.limite_credito`,
            latitude: sql`excluded.latitude`,
            longitude: sql`excluded.longitude`,
            pontoReferencia: sql`excluded.ponto_referencia`,
            pedidookExcluido: sql`excluded.pedidook_excluido`,
            pedidookUltimaAlteracao: sql`excluded.pedidook_ultima_alteracao`,
            contatosJson: sql`excluded.contatos_json`,
            referenciasBancariasJson: sql`excluded.referencias_bancarias_json`,
            referenciasComerciais: sql`excluded.referencias_comerciais`,
            logradouro: sql`excluded.logradouro`,
            numero: sql`excluded.numero`,
            complemento: sql`excluded.complemento`,
            bairro: sql`excluded.bairro`,
            cidade: sql`excluded.cidade`,
            estado: sql`excluded.estado`,
            cep: sql`excluded.cep`,
            logradouroCobranca: sql`excluded.logradouro_cobranca`,
            numeroCobranca: sql`excluded.numero_cobranca`,
            complementoCobranca: sql`excluded.complemento_cobranca`,
            bairroCobranca: sql`excluded.bairro_cobranca`,
            cidadeCobranca: sql`excluded.cidade_cobranca`,
            estadoCobranca: sql`excluded.estado_cobranca`,
            cepCobranca: sql`excluded.cep_cobranca`,
            logradouroEntrega: sql`excluded.logradouro_entrega`,
            numeroEntrega: sql`excluded.numero_entrega`,
            complementoEntrega: sql`excluded.complemento_entrega`,
            bairroEntrega: sql`excluded.bairro_entrega`,
            cidadeEntrega: sql`excluded.cidade_entrega`,
            estadoEntrega: sql`excluded.estado_entrega`,
            cepEntrega: sql`excluded.cep_entrega`,
            updatedAt: sql`now()`,
          },
        })
        .returning({ id: clientesTable.id, pedidookClienteId: clientesTable.pedidookClienteId });

      for (const row of upserted) {
        if (row.pedidookClienteId) pedidookIdParaClienteId.set(Number(row.pedidookClienteId), row.id);
      }
      clientesSincronizados += upserted.length;
    } catch (e: unknown) {
      const err = e as Error & { cause?: unknown };
      const causeMsg = err.cause ? ` | causa: ${JSON.stringify(err.cause)}` : "";
      erros.push(`Lote clientes [${i}–${i + lote.length}]: ${err.message}${causeMsg}`);
      logger.error({ err, loteInicio: i, loteFim: i + lote.length }, "Falha no lote de clientes PedidoOk");
    }
  }

  // ── Passo 0d: Mesclar clientes duplicados (mesmo nome, manual + PedidoOk) ─────
  // Quando o pre-link não consegue vincular por telefone/CNPJ (ex.: prefixo 55
  // divergente entre CobraWhats e PedidoOk), o upsert cria um segundo registro.
  // Este passo detecta pares pelo nome exato, reassocia todas as referências ao
  // registro manual original e exclui o duplicado do PedidoOk.
  await db.execute(sql`
    WITH pairs AS (
      -- DISTINCT ON (c2.pedidook_cliente_id) garante que cada pid aparece
      -- no máximo uma vez → sem violação de unique constraint em link_manual
      SELECT DISTINCT ON (c2.pedidook_cliente_id)
        c1.id                       AS manual_id,
        c2.id                       AS dup_id,
        c2.pedidook_cliente_id      AS pid
      FROM clientes c1
      JOIN clientes c2
        ON  LOWER(TRIM(c1.nome)) = LOWER(TRIM(c2.nome))
        AND c1.id != c2.id
      WHERE c1.pedidook_cliente_id IS NULL
        AND c2.pedidook_cliente_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM clientes cx
          WHERE cx.pedidook_cliente_id = c2.pedidook_cliente_id
            AND cx.id != c2.id
            AND cx.id != c1.id
        )
      ORDER BY c2.pedidook_cliente_id, c1.id
    ),
    upd_faturas AS (
      UPDATE faturas
      SET cliente_id = pairs.manual_id
      FROM pairs
      WHERE faturas.cliente_id = pairs.dup_id
      RETURNING 1
    ),
    upd_hist AS (
      UPDATE historico_mensagens
      SET cliente_id = pairs.manual_id
      FROM pairs
      WHERE historico_mensagens.cliente_id = pairs.dup_id
      RETURNING 1
    ),
    upd_pix AS (
      UPDATE pix_extracoes
      SET cliente_id = pairs.manual_id
      FROM pairs
      WHERE pix_extracoes.cliente_id = pairs.dup_id
      RETURNING 1
    ),
    clear_dup AS (
      UPDATE clientes
      SET pedidook_cliente_id = NULL
      FROM pairs
      WHERE clientes.id = pairs.dup_id
      RETURNING 1
    ),
    link_manual AS (
      UPDATE clientes
      SET pedidook_cliente_id = pairs.pid
      FROM pairs
      WHERE clientes.id = pairs.manual_id
      RETURNING 1
    )
    DELETE FROM clientes
    WHERE id IN (SELECT dup_id FROM pairs)
  `).catch((e) => {
    logger.warn({ err: e }, "Falha no merge de clientes duplicados PedidoOk");
  });

  type FaturaRow = typeof faturasTable.$inferInsert;
  const faturaRows: FaturaRow[] = [];
  const pedidookIdsExcluidos: string[] = [];
  // Pedidos recebidos do PedidoOk que NÃO têm faturamento — se já existirem
  // como faturas no CobraWhats (de um sync anterior sem filtro), devem ser removidos.
  const pedidookIdsSemFaturamento: string[] = [];

  // Log diagnóstico: mostra campos reais do primeiro pedido para validar nosso_numero
  if (pedidos.length > 0) {
    const amostra = pedidos[0];
    const camposRaw = Object.entries(amostra as unknown as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => `${k}=${typeof v === "object" ? "[obj]" : String(v).slice(0, 40)}`);
    logger.info({ pedidoId: amostra.id, nosso_numero: (amostra as unknown as Record<string, unknown>)["nosso_numero"], campos: camposRaw }, "pedidook campos amostra (1º pedido)");
  }

  for (const p of pedidos) {
    if (!p.id_cliente) continue;

    // Pedido excluído no PedidoOk → apagar a fatura correspondente no CobraWhats
    if (p.excluido === true) {
      pedidookIdsExcluidos.push(String(p.id));
      continue;
    }

    // ── Importar apenas pedidos CONCLUÍDOS / ENTREGUES / BAIXADOS ───────────────
    // Somente pedidos revisados e confirmados no PedidoOk devem gerar faturas.
    // Pedidos "Faturado", "Pendente", "Aprovado" etc. ainda estão em aberto e
    // NÃO devem ser importados. Se já existirem no banco (sync antigo), são removidos.
    const situacaoNorm = (p.situacao ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const pedidoConcluido =
      situacaoNorm.includes("faturado") ||   // NF-e emitida → cobrança válida
      situacaoNorm.includes("concluido") ||
      situacaoNorm.includes("entregue") ||
      situacaoNorm.includes("baixado") ||
      situacaoNorm.includes("liquidado") ||
      situacaoNorm.includes("quitado") ||
      situacaoNorm.includes("recebido") ||
      situacaoNorm.includes("pago");
    if (!pedidoConcluido) {
      pedidookIdsSemFaturamento.push(String(p.id));
      continue;
    }

    let clienteId = pedidookIdParaClienteId.get(p.id_cliente);
    if (!clienteId) {
      const [found] = await db.select({ id: clientesTable.id }).from(clientesTable).where(eq(clientesTable.pedidookClienteId, String(p.id_cliente))).limit(1);
      if (!found) continue;
      clienteId = found.id;
      pedidookIdParaClienteId.set(p.id_cliente, clienteId);
    }

    const valorCalculado = calcularValorPedido(p.itens);

    // Pedidos com valor zero não geram cobrança — pular para não poluir o relatório
    if (valorCalculado === 0) {
      pedidookIdsSemFaturamento.push(String(p.id));
      continue;
    }

    const statusPedido = mapPedidookStatus(p.situacao);

    // Formas de pagamento imediato (dinheiro/troca/voucher/outros) são liquidadas
    // na entrega — não geram duplicata financeira no PedidoOk.
    // Quando não há cobranças vinculadas, trata como pago para evitar gerar dívida falsa.
    const FORMAS_PAG_IMEDIATO = ["outros", "voucher", "dinheiro", "troca", "permuta"];
    const formaPagNorm = (p.forma_pagamento ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const isPagamentoImediato = FORMAS_PAG_IMEDIATO.some(f => formaPagNorm === f);

    const baseDate = getBaseDatePedido(p);
    const parcelas = extrairParcelas(p);
    const numParcelas = parcelas.length;

    // Campos comuns a todas as parcelas do mesmo pedido
    const camposBase = {
      clienteId,
      emissao: toDateBR(p.emissao),
      numeroPedido: p.numero != null ? String(p.numero) : null,
      pedidookPedidoNumero: p.numero != null ? String(p.numero) : null,
      formaPagamento: p.forma_pagamento ?? null,
      observacao: p.observacao_cliente ?? null,
      pedidookSituacao: p.situacao ?? null,
      pedidookStatus: p.status ?? null,
      pedidookOrdemCompra: p.ordem_compra ?? null,
      pedidookFaturamento: toDateBR(p.faturamento),
      pedidookPrevisaoEntrega: toDateBR(p.previsao_entrega),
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
    } satisfies Partial<typeof faturasTable.$inferInsert>;

    // ── Cobranças do pedido (módulo financeiro PedidoOk) ─────────────────────
    // As cobranças têm vencimento real, valor_pago e data de pagamento.
    // São mais confiáveis que condicao_pagamento para status e vencimento.
    // Ordena por id ascending: menor id = cobrança original criada primeiro.
    // Isso garante que o saldo gerado por pagamento parcial (id maior, mesmo que
    // com vencimento anterior) apareça como parcela 2/2 e não como 1/2.
    const cobrancasDoPedido = (cobrancasByPedidoId.get(p.id) ?? [])
      .sort((a, b) => a.id - b.id);
    const numCobrancas = cobrancasDoPedido.length;

    if (numCobrancas > 0) {
      // ── Com cobranças: usa dados financeiros reais ────────────────────────────
      if (numCobrancas === 1) {
        const c = cobrancasDoPedido[0]!;
        // Considera pago se há data de pagamento (inclui pagamento parcial com
        // renegociação do saldo em nova cobrança) OU se valor_pago >= valor.
        const isPago = c.pagamento != null || ((c.valor_pago ?? 0) >= c.valor && c.valor > 0);
        const dataPagamentoCobranca = isPago
          ? c.pagamento
            ? new Date(c.pagamento)
            : new Date((toDateBR(c.vencimento) ?? baseDate) + "T12:00:00")
          : null;
        const descricao = p.numero != null ? `Pedido #${p.numero}` : "Pedido PedidoOk";
        faturaRows.push({
          ...camposBase,
          pedidookPedidoId: String(p.id),
          valor: c.valor.toFixed(2),
          vencimento: toDateBR(c.vencimento) ?? baseDate,
          status: isPago ? "pago" : statusPedido,
          pagoR: isPago ? (c.valor_pago ?? c.valor).toFixed(2) : null,
          dataPagamento: dataPagamentoCobranca,
          formaPagamento: c.forma_pagamento || p.forma_pagamento || null,
          detalhePagamento: c.detalhe_forma_pagamento || null,
          observacao: c.observacao ?? p.observacao_cliente ?? null,
          multaPercent: c.percentual_multa != null && c.percentual_multa > 0 ? String(c.percentual_multa) : null,
          multaR: c.valor_multa != null && c.valor_multa > 0 ? String(c.valor_multa) : null,
          jurosMensalPercent: c.percentual_juros_mensal != null && c.percentual_juros_mensal > 0 ? String(c.percentual_juros_mensal) : null,
          jurosR: c.valor_juros != null && c.valor_juros > 0 ? String(c.valor_juros) : null,
          parcelaAtual: 1,
          parcelaTotal: 1,
          descricao,
        });
      } else {
        // Múltiplas cobranças → uma fatura por cobrança
        pedidookIdsSemFaturamento.push(String(p.id)); // marca {pedido_id} sem sufixo p/ exclusão
        for (let idx = 0; idx < numCobrancas; idx++) {
          const c = cobrancasDoPedido[idx]!;
          const parcelaNum = idx + 1;
          // Considera pago se há data de pagamento (inclui pagamento parcial com
          // renegociação do saldo em nova cobrança) OU se valor_pago >= valor.
          const isPago = c.pagamento != null || ((c.valor_pago ?? 0) >= c.valor && c.valor > 0);
          const dataPagamentoParc = isPago
            ? c.pagamento
              ? new Date(c.pagamento)
              : new Date((toDateBR(c.vencimento) ?? baseDate) + "T12:00:00")
            : null;
          const descricao = p.numero != null
            ? `Pedido #${p.numero} - Parcela ${parcelaNum}/${numCobrancas}`
            : `Pedido PedidoOk - Parcela ${parcelaNum}/${numCobrancas}`;
          faturaRows.push({
            ...camposBase,
            pedidookPedidoId: `${p.id}-p${parcelaNum}`,
            valor: c.valor.toFixed(2),
            vencimento: toDateBR(c.vencimento) ?? baseDate,
            status: isPago ? "pago" : statusPedido,
            pagoR: isPago ? (c.valor_pago ?? c.valor).toFixed(2) : null,
            dataPagamento: dataPagamentoParc,
            formaPagamento: c.forma_pagamento || p.forma_pagamento || null,
            detalhePagamento: c.detalhe_forma_pagamento || null,
            observacao: c.observacao ?? p.observacao_cliente ?? null,
            multaPercent: c.percentual_multa != null && c.percentual_multa > 0 ? String(c.percentual_multa) : null,
            multaR: c.valor_multa != null && c.valor_multa > 0 ? String(c.valor_multa) : null,
            jurosMensalPercent: c.percentual_juros_mensal != null && c.percentual_juros_mensal > 0 ? String(c.percentual_juros_mensal) : null,
            jurosR: c.valor_juros != null && c.valor_juros > 0 ? String(c.valor_juros) : null,
            parcelaAtual: parcelaNum,
            parcelaTotal: numCobrancas,
            descricao,
          });
        }
      }
    } else if (numParcelas <= 1) {
      // ── Sem cobranças, pagamento único ──────────────────────────────────────
      const vencimento = numParcelas === 1 && parcelas[0]! > 0
        ? addDaysBR(baseDate, parcelas[0]!)
        : baseDate;
      const descricao = p.numero != null ? `Pedido #${p.numero}` : "Pedido PedidoOk";
      const statusFinal = isPagamentoImediato ? "pago" : statusPedido;
      faturaRows.push({
        ...camposBase,
        pedidookPedidoId: String(p.id),
        valor: valorCalculado.toFixed(2),
        vencimento,
        status: statusFinal,
        pagoR: statusFinal === "pago" ? valorCalculado.toFixed(2) : null,
        parcelaAtual: 1,
        parcelaTotal: 1,
        descricao,
      });
    } else {
      // ── Sem cobranças, pedido parcelado por condicao_pagamento ──────────────
      pedidookIdsSemFaturamento.push(String(p.id));
      const statusFinalParc = isPagamentoImediato ? "pago" : statusPedido;
      const valorParcela = Math.floor((valorCalculado / numParcelas) * 100) / 100;
      const valorUltima = Math.round((valorCalculado - valorParcela * (numParcelas - 1)) * 100) / 100;
      for (let idx = 0; idx < numParcelas; idx++) {
        const dias = parcelas[idx]!;
        const parcelaNum = idx + 1;
        const valorParcN = idx === numParcelas - 1 ? valorUltima : valorParcela;
        const vencimento = addDaysBR(baseDate, dias);
        const descricao = p.numero != null
          ? `Pedido #${p.numero} - Parcela ${parcelaNum}/${numParcelas} (${dias} dias)`
          : `Pedido PedidoOk - Parcela ${parcelaNum}/${numParcelas}`;
        faturaRows.push({
          ...camposBase,
          pedidookPedidoId: `${p.id}-p${parcelaNum}`,
          valor: valorParcN.toFixed(2),
          vencimento,
          status: statusFinalParc,
          pagoR: statusFinalParc === "pago" ? valorParcN.toFixed(2) : null,
          parcelaAtual: parcelaNum,
          parcelaTotal: numParcelas,
          descricao,
        });
      }
    }
  }

  // ── Apagar faturas cujos pedidos foram excluídos no PedidoOk ─────────────
  let faturasExcluidas = 0;
  const idsParaExcluir = [...pedidookIdsExcluidos, ...pedidookIdsSemFaturamento];
  if (idsParaExcluir.length > 0) {
    for (let i = 0; i < idsParaExcluir.length; i += BATCH) {
      const lote = idsParaExcluir.slice(i, i + BATCH);
      try {
        const deleted = await db
          .delete(faturasTable)
          .where(inArray(faturasTable.pedidookPedidoId, lote))
          .returning({ id: faturasTable.id });
        faturasExcluidas += deleted.length;
      } catch (e: unknown) {
        erros.push(`Exclusão de faturas PedidoOk: ${(e as Error).message}`);
      }
    }
    if (faturasExcluidas > 0) {
      logger.info(
        { faturasExcluidas, porExclusao: pedidookIdsExcluidos.length, semFaturamento: pedidookIdsSemFaturamento.length },
        "Faturas removidas: pedidos apagados ou sem NF-e emitida no PedidoOk",
      );
    }
  }

  // Deduplicar por pedidookPedidoId — o PedidoOk pode retornar o mesmo pedido
  // em duas páginas consecutivas, causando conflito no INSERT em lote.
  const faturaRowsDedup = Array.from(
    faturaRows.reduce((map, row) => {
      map.set(row.pedidookPedidoId!, row); // última ocorrência ganha
      return map;
    }, new Map<string, (typeof faturaRows)[number]>()).values(),
  );
  if (faturaRowsDedup.length < faturaRows.length) {
    logger.info({ total: faturaRows.length, dedup: faturaRowsDedup.length }, "faturas duplicadas removidas antes do upsert");
  }

  // Corrigir sequence de faturas antes de inserir (pode estar atrás do max id
  // quando registros foram inseridos com IDs explícitos via seed/migração)
  await db.execute(sql`SELECT setval('faturas_id_seq', COALESCE((SELECT MAX(id) FROM faturas), 1))`).catch(() => {});

  for (let i = 0; i < faturaRowsDedup.length; i += BATCH) {
    const lote = faturaRowsDedup.slice(i, i + BATCH);
    try {
      await db
        .insert(faturasTable)
        .values(lote)
        .onConflictDoUpdate({
          target: faturasTable.pedidookPedidoId,
          set: {
            clienteId: sql`excluded.cliente_id`,
            valor: sql`excluded.valor`,
            vencimento: sql`excluded.vencimento`,
            emissao: sql`excluded.emissao`,
            numeroPedido: sql`excluded.numero_pedido`,
            pedidookPedidoNumero: sql`excluded.pedidook_pedido_numero`,
            descricao: sql`excluded.descricao`,
            formaPagamento: sql`excluded.forma_pagamento`,
            observacao: sql`excluded.observacao`,
            pedidookSituacao: sql`excluded.pedidook_situacao`,
            pedidookStatus: sql`excluded.pedidook_status`,
            pedidookOrdemCompra: sql`excluded.pedidook_ordem_compra`,
            pedidookFaturamento: sql`excluded.pedidook_faturamento`,
            pedidookPrevisaoEntrega: sql`excluded.pedidook_previsao_entrega`,
            pedidookIdVendedor: sql`excluded.pedidook_id_vendedor`,
            pedidookValorFrete: sql`excluded.pedidook_valor_frete`,
            pedidookTipoDesconto: sql`excluded.pedidook_tipo_desconto`,
            // Preserva valor editado manualmente pelo usuário; PedidoOk só preenche se ainda for NULL no banco
            descontoR: sql`COALESCE(faturas.desconto_r, excluded.desconto_r)`,
            acrescimoR: sql`COALESCE(faturas.acrescimo_r, excluded.acrescimo_r)`,
            pedidookCondicaoPagamento: sql`excluded.pedidook_condicao_pagamento`,
            pedidookBaseVencimento: sql`excluded.pedidook_base_vencimento`,
            pedidookTransportadora: sql`excluded.pedidook_transportadora`,
            pedidookTransportadoraContato: sql`excluded.pedidook_transportadora_contato`,
            pedidookTipoFrete: sql`excluded.pedidook_tipo_frete`,
            pedidookObservacaoRepresentada: sql`excluded.pedidook_observacao_representada`,
            pedidookItensJson: sql`excluded.pedidook_itens_json`,
            pedidookUltimaAlteracao: sql`excluded.pedidook_ultima_alteracao`,
            // nossoNumero vem do pedido (p.nosso_numero via camposBase); se vier nulo, preserva valor manual existente
            nossoNumero: sql`COALESCE(excluded.nosso_numero, faturas.nosso_numero)`,
            parcelaAtual: sql`excluded.parcela_atual`,
            parcelaTotal: sql`excluded.parcela_total`,
            // caixaConta/categoria/carteiraCnab/nossoNumero/remessa/retorno não chegam do PedidoOk
            // → COALESCE para preservar qualquer valor inserido manualmente no CobraWhats
            caixaConta: sql`COALESCE(excluded.caixa_conta, faturas.caixa_conta)`,
            categoria: sql`COALESCE(excluded.categoria, faturas.categoria)`,
            detalhePagamento: sql`excluded.detalhe_pagamento`,
            carteiraCnab: sql`COALESCE(excluded.carteira_cnab, faturas.carteira_cnab)`,
            numeroRemessa: sql`COALESCE(excluded.numero_remessa, faturas.numero_remessa)`,
            dataRemessaCnab: sql`COALESCE(excluded.data_remessa_cnab, faturas.data_remessa_cnab)`,
            dataRetornoCnab: sql`COALESCE(excluded.data_retorno_cnab, faturas.data_retorno_cnab)`,
            statusRegistroBancario: sql`COALESCE(excluded.status_registro_bancario, faturas.status_registro_bancario)`,
            descontoPagoAte: sql`COALESCE(excluded.desconto_pago_ate, faturas.desconto_pago_ate)`,
            // Campos financeiros: COALESCE preserva edição manual do operador.
            // Se o operador zerou ou ajustou multa/juros no CobraWhats, o valor local
            // vence o valor PedidoOk. Se nunca editado (NULL), usa o valor PedidoOk.
            multaPercent: sql`COALESCE(faturas.multa_percent, excluded.multa_percent)`,
            multaR: sql`COALESCE(faturas.multa_r, excluded.multa_r)`,
            jurosMensalPercent: sql`COALESCE(faturas.juros_mensal_percent, excluded.juros_mensal_percent)`,
            jurosR: sql`COALESCE(faturas.juros_r, excluded.juros_r)`,
            // Preserva status 'pago' definido manualmente no CobraWhats mesmo que o
            // PedidoOk ainda não tenha baixado o pagamento (ex.: pagamento em trânsito).
            // Quando o PedidoOk também baixar (excluded.status = 'pago'), usa os dados dele.
            // Quando já estava 'pago' localmente mas PedidoOk diz outra coisa, mantém local.
            status: sql`CASE WHEN faturas.status = 'pago' THEN 'pago' ELSE excluded.status END`,
            dataPagamento: sql`CASE
              WHEN faturas.status = 'pago' THEN COALESCE(faturas.data_pagamento, excluded.data_pagamento, excluded.vencimento::date)
              WHEN excluded.status = 'pago' THEN COALESCE(excluded.data_pagamento, faturas.data_pagamento, excluded.vencimento::date)
              ELSE faturas.data_pagamento
            END`,
            pagoR: sql`CASE
              WHEN faturas.status = 'pago' THEN faturas.pago_r
              WHEN excluded.status = 'pago' THEN COALESCE(faturas.pago_r, excluded.valor)
              ELSE NULL
            END`,
            updatedAt: sql`now()`,
          },
        });
      faturasSincronizadas += lote.length;
    } catch (e: unknown) {
      const err = e as Error & { cause?: unknown };
      const causeMsg = err.cause ? ` | causa: ${JSON.stringify(err.cause)}` : "";
      erros.push(`Lote faturas [${i}–${i + lote.length}]: ${err.message}${causeMsg}`);
      logger.error({ err, loteInicio: i, loteFim: i + lote.length }, "Falha no lote de faturas PedidoOk");
    }
  }

  // ── Limpeza seletiva: remove apenas faturas cujo pedido saiu do PedidoOk ─────
  // Com UPSERT-only não há DELETE-all, então pedidos excluídos no PedidoOk
  // precisam ser removidos explicitamente. Compara pedidookPedidoId em memória
  // para evitar NOT IN com milhares de valores no SQL.
  if (!alteradoApos) {
    try {
      const syncedIds = new Set(faturaRowsDedup.map(r => r.pedidookPedidoId).filter(Boolean));
      // Busca todos os pedidookPedidoIds que estão no banco
      const existentes = await db
        .select({ id: faturasTable.id, pedidookPedidoId: faturasTable.pedidookPedidoId })
        .from(faturasTable)
        .where(isNotNull(faturasTable.pedidookPedidoId));
      const obsoletos = existentes
        .filter(r => r.pedidookPedidoId && !syncedIds.has(r.pedidookPedidoId))
        .map(r => r.id);
      let totalRemovidos = 0;
      for (let i = 0; i < obsoletos.length; i += BATCH) {
        const lote = obsoletos.slice(i, i + BATCH);
        const { rowCount } = await db.delete(faturasTable).where(inArray(faturasTable.id, lote));
        totalRemovidos += rowCount ?? 0;
      }
      if (totalRemovidos > 0) {
        logger.info({ totalRemovidos }, "Faturas PedidoOk obsoletas removidas (pedidos excluídos no PedidoOk)");
      }
    } catch (e) {
      logger.warn({ err: e }, "Falha ao limpar faturas PedidoOk obsoletas");
    }
  }

  // ── Restaurar dados locais após sync completo ────────────────────────────────
  // Com o UPSERT in-place (sem DELETE-all) a maioria dos campos é preservada pelo
  // COALESCE no SET. O restore abaixo é mantido como camada de segurança para
  // campos não cobertos pelo UPSERT (linkPagamento, infinitepay*, nossoNumero).
  // O save-before-delete capturou campos que o PedidoOk não conhece. Aqui:
  // - nosso_numero: sempre preserva (PedidoOk não fornece esse campo)
  // - status pago: restaura se PedidoOk reimportou como não-pago
  // - campos financeiros (pagoR, dataPagamento): restaura junto ao status pago
  // - caixaConta/categoria/carteiraCnab: restaura se PedidoOk veio com NULL
  if (dadosLocais.size > 0) {
    let restaurados = 0;
    try {
      // Busca estado atual de TODAS as faturas reimportadas em batches (elimina N+1 de SELECTs)
      const pedidookIdsList = [...dadosLocais.keys()];
      const currentStates: Array<{
        id: number;
        pedidookPedidoId: string | null;
        status: string;
        dataPagamento: Date | null;
        nossoNumero: string | null;
        caixaConta: string | null;
        categoria: string | null;
        carteiraCnab: string | null;
      }> = [];
      for (let i = 0; i < pedidookIdsList.length; i += BATCH * 4) {
        const lote = pedidookIdsList.slice(i, i + BATCH * 4);
        const rows = await db
          .select({
            id: faturasTable.id,
            pedidookPedidoId: faturasTable.pedidookPedidoId,
            status: faturasTable.status,
            dataPagamento: faturasTable.dataPagamento,
            nossoNumero: faturasTable.nossoNumero,
            caixaConta: faturasTable.caixaConta,
            categoria: faturasTable.categoria,
            carteiraCnab: faturasTable.carteiraCnab,
          })
          .from(faturasTable)
          .where(inArray(faturasTable.pedidookPedidoId, lote));
        currentStates.push(...rows);
      }

      // Determina patches em memória (zero queries extras)
      const patches: Array<{ id: number; patch: Record<string, unknown> }> = [];
      for (const atual of currentStates) {
        if (!atual.pedidookPedidoId) continue;
        const salvo = dadosLocais.get(atual.pedidookPedidoId);
        if (!salvo) continue;

        const patch: Record<string, unknown> = {};
        if (salvo.nossoNumero && !atual.nossoNumero) patch.nossoNumero = salvo.nossoNumero;
        if (salvo.status === "pago" && atual.status !== "pago") {
          patch.status = "pago" as const;
          patch.pagoR = salvo.pagoR;
          patch.dataPagamento = salvo.dataPagamento;
          if (salvo.formaPagamento) patch.formaPagamento = salvo.formaPagamento;
        }
        if (atual.status === "pago" && !atual.dataPagamento && salvo.dataPagamento) {
          patch.dataPagamento = salvo.dataPagamento;
        }
        if (salvo.caixaConta && !atual.caixaConta) patch.caixaConta = salvo.caixaConta;
        if (salvo.categoria && !atual.categoria) patch.categoria = salvo.categoria;
        if (salvo.carteiraCnab && !atual.carteiraCnab) patch.carteiraCnab = salvo.carteiraCnab;
        if (salvo.linkPagamento) patch.linkPagamento = salvo.linkPagamento;
        if (salvo.infinitepayLink) patch.infinitepayLink = salvo.infinitepayLink;
        if (salvo.infinitepayOrderNsu) patch.infinitepayOrderNsu = salvo.infinitepayOrderNsu;
        if (salvo.infinitepaySlug) patch.infinitepaySlug = salvo.infinitepaySlug;
        if (salvo.infinitepayStatus) patch.infinitepayStatus = salvo.infinitepayStatus;

        if (Object.keys(patch).length > 0) patches.push({ id: atual.id, patch });
      }

      // Apenas os registros que realmente precisam de atualização
      for (const { id, patch } of patches) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await db.update(faturasTable).set(patch as any).where(eq(faturasTable.id, id));
        restaurados++;
      }
    } catch (e) {
      logger.warn({ err: e }, "Falha ao restaurar dados locais");
    }
    if (restaurados > 0) {
      logger.info({ restaurados }, "dados locais restaurados após resync");
    }
  }

  // ── Restaurar envios e re-linkar historico_mensagens ────────────────────────
  // Após o resync completo, as faturas PedidoOk têm novos IDs. Aqui:
  // 1) Reconstrói o mapa oldId → newId usando pedidookPedidoId como chave
  // 2) Re-insere envios (que foram cascade-deleted) com os novos faturaId
  // 3) Atualiza historico_mensagens.fatura_id de NULL para o novo ID
  if ((savedEnvios.length > 0 || savedHistoricoLinks.length > 0) && dadosLocais.size > 0) {
    try {
      // Busca novos IDs das faturas reimportadas
      const pedidookIds = [...dadosLocais.keys()];
      const oldToNew = new Map<number, number>();
      for (let i = 0; i < pedidookIds.length; i += BATCH * 4) {
        const lote = pedidookIds.slice(i, i + BATCH * 4);
        const newRows = await db
          .select({ id: faturasTable.id, pedidookPedidoId: faturasTable.pedidookPedidoId })
          .from(faturasTable)
          .where(inArray(faturasTable.pedidookPedidoId, lote));
        for (const row of newRows) {
          const salvo = dadosLocais.get(row.pedidookPedidoId!);
          if (salvo) oldToNew.set(salvo.oldId, row.id);
        }
      }

      // Re-inserir envios com novos faturaId
      if (savedEnvios.length > 0) {
        const paraReinserir = savedEnvios
          .filter((e) => oldToNew.has(e.oldFaturaId))
          .map((e) => ({
            faturaId: oldToNew.get(e.oldFaturaId)!,
            clienteNome: e.clienteNome,
            telefone: e.telefone,
            tipoMensagem: e.tipoMensagem,
            mensagem: e.mensagem,
            status: e.status,
            criadoEm: e.criadoEm,
          }));
        for (let i = 0; i < paraReinserir.length; i += BATCH) {
          const lote = paraReinserir.slice(i, i + BATCH);
          await db.insert(enviosTable).values(lote).catch((e) =>
            logger.warn({ err: e, lote: i }, "Falha ao restaurar lote de envios"),
          );
        }
        logger.info({ restaurados: paraReinserir.length, semMapeamento: savedEnvios.length - paraReinserir.length }, "envios restaurados após resync");
      }

      // Re-linkar historico_mensagens.fatura_id com novos IDs
      // Agrupa por newFaturaId → usa inArray por grupo (elimina N+1 de UPDATEs individuais)
      if (savedHistoricoLinks.length > 0) {
        let histRelinks = 0;
        const byNewId = new Map<number, number[]>();
        for (const { historicoId, oldFaturaId } of savedHistoricoLinks) {
          const newId = oldToNew.get(oldFaturaId);
          if (!newId) continue;
          const arr = byNewId.get(newId) ?? [];
          arr.push(historicoId);
          byNewId.set(newId, arr);
        }
        for (const [newId, historicoIds] of byNewId) {
          for (let i = 0; i < historicoIds.length; i += BATCH) {
            const lote = historicoIds.slice(i, i + BATCH);
            await db
              .update(historicoMensagensTable)
              .set({ faturaId: newId })
              .where(inArray(historicoMensagensTable.id, lote))
              .catch((e) => logger.warn({ err: e, newId }, "Falha ao re-linkar lote de historico_mensagens"));
            histRelinks += lote.length;
          }
        }
        logger.info({ histRelinks }, "historico_mensagens re-linkados após resync");
      }
    } catch (e) {
      logger.warn({ err: e }, "Falha no restore de envios/historico pós-resync");
    }
  }

  try {
    const propagResult = await propagarStatusFaturasManuals();
    logger.info({ propagResult }, "propagação de status concluída");

    const agora = new Date();
    await db.update(configuracoesTable).set({ pedidookUltimaSincronizacao: agora }).catch(() => {});

    return { clientesSincronizados, faturasSincronizadas, erros, duracaoMs: Date.now() - inicio };
  } finally {
    syncEmAndamento = false;
  }
}

// ── Propagação de status de faturas manuais ──────────────────────────────────
// Pode ser chamada durante o sync ou como ação independente.
// Percorre todas as faturas PedidoOk-sincronizadas e atualiza faturas manuais
// com mesmo numero_pedido + mesmo nome de cliente que tenham status diferente.
async function propagarStatusFaturasManuals(): Promise<{ linhasAtualizadas: number; erro?: string }> {
  try {
    // Busca pares (fatura_manual, fatura_pk) desincronizados
    const pares = await db.execute<{
      manual_id: number;
      novo_status: string;
      nosso_numero: string | null;
      valor_manual: string | null;
      pago_r_manual: string | null;
      nosso_numero_manual: string | null;
    }>(sql`
      SELECT
        f_manual.id                                                        AS manual_id,
        f_pk.status                                                        AS novo_status,
        f_pk.nosso_numero                                                  AS nosso_numero,
        f_manual.valor                                                     AS valor_manual,
        f_manual.pago_r                                                    AS pago_r_manual,
        f_manual.nosso_numero                                              AS nosso_numero_manual
      FROM faturas f_manual
      JOIN faturas f_pk
           ON f_pk.numero_pedido        = f_manual.numero_pedido
          AND f_pk.pedidook_pedido_id   IS NOT NULL
      JOIN clientes c_pk     ON c_pk.id    = f_pk.cliente_id
      JOIN clientes c_manual ON c_manual.id = f_manual.cliente_id
           AND LOWER(TRIM(c_manual.nome)) = LOWER(TRIM(c_pk.nome))
      WHERE f_manual.pedidook_pedido_id IS NULL
        AND f_pk.numero_pedido          IS NOT NULL
        AND (
          f_manual.status != f_pk.status
          OR (f_pk.status = 'pago' AND (f_manual.pago_r IS NULL OR f_manual.pago_r::numeric = 0))
          OR (f_pk.nosso_numero IS NOT NULL AND f_manual.nosso_numero IS NULL)
        )
    `);

    const rows = pares.rows;
    logger.info({ count: rows.length }, "pares de faturas desincronizadas encontrados");

    if (rows.length === 0) return { linhasAtualizadas: 0 };

    // Atualiza cada fatura manual individualmente para garantir atomicidade
    let atualizadas = 0;
    for (const row of rows) {
      const virouPago = row.novo_status === "pago";
      const pagoRVazio = !row.pago_r_manual || Number(row.pago_r_manual) === 0;
      const nossoNumeroVazio = !row.nosso_numero_manual;

      await db
        .update(faturasTable)
        .set({
          status: row.novo_status as "pendente" | "atrasado" | "pago",
          dataPagamento: virouPago
            ? sql`COALESCE(data_pagamento, NOW())`
            : sql`data_pagamento`,
          // Preenche pago_r com o valor da fatura quando status é pago e campo está vazio/zero
          pagoR: virouPago && pagoRVazio && row.valor_manual
            ? row.valor_manual
            : sql`pago_r`,
          // Copia nosso_numero da fatura PedidoOk somente se a manual ainda não tem
          nossoNumero: row.nosso_numero && nossoNumeroVazio
            ? row.nosso_numero
            : sql`nosso_numero`,
          updatedAt: sql`NOW()`,
        })
        .where(eq(faturasTable.id, row.manual_id));
      logger.info(
        { manual_id: row.manual_id, novo_status: row.novo_status, pagoR: row.valor_manual, nossoNumero: row.nosso_numero },
        "fatura manual propagada",
      );
      atualizadas++;
    }

    return { linhasAtualizadas: atualizadas };
  } catch (e: unknown) {
    const err = e as Error;
    logger.error({ err }, "Falha na propagação de status para faturas manuais");
    return { linhasAtualizadas: 0, erro: err.message };
  }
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
    // Para parcelas, pedidookPedidoId é "68634902-p1" — extrair só o ID base antes do "-p"
    const basePedidoId = Number(fatura.pedidookPedidoId.replace(/-p\d+$/, ""));
    if (isNaN(basePedidoId)) {
      res.status(400).json({ error: `ID do pedido PedidoOk inválido: ${fatura.pedidookPedidoId}` });
      return;
    }
    const p = await fetchPedidoById(basePedidoId);
    if (!p) {
      res.status(404).json({ error: `Pedido ${fatura.pedidookPedidoId} não encontrado no PedidoOk` });
      return;
    }

    // Faturas parceladas (sufixo -pN) mantêm seu valor e descrição originais
    const eParcela = /-p\d+$/.test(fatura.pedidookPedidoId);
    const valorCalculado = calcularValorPedido(p.itens);
    const vencimento = toDateBR(p.faturamento) ?? toDateBR(p.previsao_entrega) ?? toDateBR(p.emissao) ?? fatura.vencimento;

    // Determina status consultando cobranças do pedido (mais preciso que situação)
    let novoStatus = mapPedidookStatus(p.situacao);
    try {
      const cobrancasData = await fetchRaw(`/cobrancas/?id_pedido=${basePedidoId}`) as { cobrancas?: PedidookCobranca[] };
      const cobrancasDoPedido = (cobrancasData.cobrancas ?? []).filter(
        (c) => !c.excluido && c.id_pedido === basePedidoId
      );
      if (cobrancasDoPedido.length > 0) {
        const isPago = cobrancasDoPedido.some(
          (c) => c.pagamento != null || ((c.valor_pago ?? 0) >= c.valor && c.valor > 0)
        );
        if (isPago) novoStatus = "pago";
      }
    } catch {
      // Cobranças não disponíveis — usa status da situação do pedido (já definido acima)
    }

    // Para parcelas, NÃO recalcular o valor com base nos itens do pedido completo
    const novoValor = eParcela ? fatura.valor : (valorCalculado > 0 ? valorCalculado.toFixed(2) : fatura.valor);
    const virouPago = novoStatus === "pago";

    await db.update(faturasTable).set({
      valor: novoValor,
      vencimento,
      status: novoStatus,
      dataPagamento: virouPago
        ? sql`COALESCE(data_pagamento, NOW())`
        : sql`data_pagamento`,
      pagoR: virouPago
        ? sql`COALESCE(pago_r, ${novoValor})`
        : sql`pago_r`,
      emissao: toDateBR(p.emissao) ?? fatura.emissao,
      numeroPedido: p.numero != null ? String(p.numero) : fatura.numeroPedido,
      pedidookPedidoNumero: p.numero != null ? String(p.numero) : fatura.pedidookPedidoNumero,
      // Para parcelas, manter a descrição original (ex: "Pedido #2107 - Parcela 1/4")
      descricao: eParcela ? fatura.descricao : (p.numero != null ? `Pedido #${p.numero}` : fatura.descricao),
      formaPagamento: p.forma_pagamento ?? fatura.formaPagamento,
      observacao: p.observacao_cliente ?? fatura.observacao,
      pedidookSituacao: p.situacao ?? null,
      pedidookStatus: p.status ?? null,
      pedidookOrdemCompra: p.ordem_compra ?? null,
      pedidookFaturamento: toDateBR(p.faturamento),
      pedidookPrevisaoEntrega: toDateBR(p.previsao_entrega),
      pedidookIdVendedor: p.id_vendedor != null ? String(p.id_vendedor) : null,
      pedidookValorFrete: p.valor_frete != null ? String(p.valor_frete) : null,
      pedidookTipoDesconto: p.tipo_desconto_acrescimo ?? null,
      // Só atualiza se o usuário não tiver editado manualmente (valor atual é null no banco)
      ...(fatura.descontoR == null ? { descontoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo !== "acrescimo" ? String(p.valor_desconto_acrescimo) : null } : {}),
      ...(fatura.acrescimoR == null ? { acrescimoR: p.valor_desconto_acrescimo != null && p.tipo_desconto_acrescimo === "acrescimo" ? String(p.valor_desconto_acrescimo) : null } : {}),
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

// ── Endpoint dedicado: propagar status de faturas manuais ────────────────────
router.post("/pedidook/propagar-status", requireAdmin, async (req, res): Promise<void> => {
  try {
    const resultado = await propagarStatusFaturasManuals();
    req.log.info(resultado, "propagação de status manual concluída");
    res.json(resultado);
  } catch (e: unknown) {
    req.log.error({ err: e }, "propagação de status falhou");
    res.status(503).json({ error: "Falha na propagação", detalhes: (e as Error).message });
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

// ── Habilitar acesso à loja B2B PedidoOk ─────────────────────────────────────
router.post("/pedidook/clientes/:id/habilitar-loja", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) {
    res.status(400).json({ error: "Integração PedidoOk não configurada" });
    return;
  }

  const idParam = Array.isArray(req.params["id"]) ? req.params["id"][0] : req.params["id"];
  const clienteId = parseInt(idParam ?? "", 10);
  if (isNaN(clienteId)) { res.status(400).json({ error: "ID inválido" }); return; }

  const [cliente] = await db.select().from(clientesTable).where(eq(clientesTable.id, clienteId));
  if (!cliente) { res.status(404).json({ error: "Cliente não encontrado" }); return; }
  if (!cliente.pedidookClienteId) {
    res.status(400).json({ error: "Este cliente não está vinculado ao PedidoOk" });
    return;
  }

  const { senha: senhaInput } = req.body as { senha?: string };
  const senha = senhaInput?.trim() || gerarSenhaAleatoria();

  const patchUrl = `${PEDIDOOK_BASE}/clientes/${cliente.pedidookClienteId}/`;
  const headers = {
    "token_pedidook": process.env["PEDIDOOK_API_TOKEN"] ?? "",
    "token_parceiro": process.env["PEDIDOOK_TOKEN_PARCEIRO"] ?? "",
  };

  let patchStatus = 0;
  try {
    const resp = await httpsRequest("PATCH", patchUrl, headers, {
      acesso_loja: "S",
      senha_loja: senha,
    });
    patchStatus = resp.status;
  } catch (e) {
    req.log.error({ err: e }, "Erro ao habilitar loja no PedidoOk");
    res.status(502).json({ error: "Falha na comunicação com o PedidoOk: " + (e as Error).message });
    return;
  }

  if (patchStatus !== 200 && patchStatus !== 201) {
    res.status(502).json({ error: `PedidoOk retornou status ${patchStatus}` });
    return;
  }

  // Busca URL da loja nas configurações
  const [config] = await db.select({ pedidookLojaUrl: configuracoesTable.pedidookLojaUrl }).from(configuracoesTable);
  const lojaUrl = config?.pedidookLojaUrl ?? null;

  // Atualiza cliente no banco
  await db.update(clientesTable)
    .set({
      lojaAcessoHabilitado: true,
      lojaSenha: senha,
      lojaAcessoHabilitadoEm: new Date(),
    })
    .where(eq(clientesTable.id, clienteId));

  res.json({
    ok: true,
    mensagem: "Acesso à loja habilitado com sucesso",
    senha,
    lojaUrl,
    clienteId,
    clienteNome: cliente.nome,
  });
});

// ── Diagnóstico: testar acesso à loja B2B ─────────────────────────────────────
// Busca o cliente no PedidoOk (GET) e tenta habilitar acesso à loja (PATCH).
// Retorna as respostas brutas para diagnosticar quais campos são aceitos.
router.post("/pedidook/test-loja-acesso/:pedidookClienteId", requireAdmin, async (req, res): Promise<void> => {
  if (!isPedidookConfigured()) { res.status(400).json({ error: "PedidoOk não configurado" }); return; }

  const pedidookId = req.params["pedidookClienteId"];
  const { senha_teste = "Acesso@2025" } = req.body as { senha_teste?: string };

  const headers = {
    "token_pedidook": process.env["PEDIDOOK_API_TOKEN"] ?? "",
    "token_parceiro": process.env["PEDIDOOK_TOKEN_PARCEIRO"] ?? "",
  };

  try {
    // 1. GET — ver campos atuais do cliente
    const getResp = await fetchRaw(`/clientes/${pedidookId}/`).catch((e: Error) => ({ getError: e.message }));

    // 2. PATCH — tentar habilitar acesso à loja
    const patchUrl = `${PEDIDOOK_BASE}/clientes/${pedidookId}/`;
    const patchResp = await httpsRequest("PATCH", patchUrl, headers, {
      acesso_loja: "S",
      senha_loja: senha_teste,
    }).catch((e: Error) => ({ patchError: e.message }));

    // 3. PUT com campo alternativo (alguns sistemas usam "acesso_loja_online")
    const patchResp2 = await httpsRequest("PATCH", patchUrl, headers, {
      acesso_loja_online: "S",
    }).catch((e: Error) => ({ patchError2: e.message }));

    res.json({
      pedidookClienteId: pedidookId,
      get_response: getResp,
      patch_acesso_loja: patchResp,
      patch_acesso_loja_online: patchResp2,
      instrucoes: "Verifique 'patch_acesso_loja.status' — 200/201 = campo aceito, 400/422 = campo inválido",
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

export default router;
