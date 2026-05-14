import { Router } from "express";
import * as XLSX from "xlsx";
import { db, clientesTable, faturasTable, importacoesTable } from "@workspace/db";
import { ImportarExcelBody } from "@workspace/api-zod";
import { desc, eq, sql } from "drizzle-orm";
import { logger } from "../lib/logger";

const router = Router();

function limparTelefone(telefone: string): string {
  const numeros = telefone.replace(/\D/g, "");
  if (numeros.length === 10 || numeros.length === 11) return `55${numeros}`;
  if ((numeros.length === 12 || numeros.length === 13) && numeros.startsWith("55")) return numeros;
  return numeros;
}

function converterFloat(valor: unknown): number | null {
  if (valor == null || valor === "") return null;
  if (typeof valor === "number") return valor;
  if (typeof valor === "string") {
    const clean = valor.replace(/R\$\s*/g, "").replace(/\./g, "").replace(",", ".").trim();
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? null : parsed;
  }
  return null;
}

function converterFloatStr(valor: unknown): string | null {
  const n = converterFloat(valor);
  return n == null ? null : String(n);
}

function parseData(valor: unknown): string | null {
  if (valor == null || valor === "") return null;

  // JS Date object (comes from SheetJS when cellDates:true, or as object cells)
  if (valor instanceof Date) {
    if (isNaN(valor.getTime())) return null;
    const y = valor.getUTCFullYear();
    const m = String(valor.getUTCMonth() + 1).padStart(2, "0");
    const d = String(valor.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  if (typeof valor === "string") {
    const s = valor.trim();
    if (!s) return null;

    // ISO datetime: "2026-05-15T00:00:00.000Z" or "2026-05-15T03:00:00Z"
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})T/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

    // yyyy-mm-dd
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

    // dd/mm/yyyy or d/m/yyyy
    const dmY = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmY) {
      const dd = dmY[1].padStart(2, "0");
      const mm = dmY[2].padStart(2, "0");
      return `${dmY[3]}-${mm}-${dd}`;
    }

    // dd/mm/yy (2-digit year: 00-29 → 2000-2029, 30-99 → 1930-1999)
    const dmY2 = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
    if (dmY2) {
      const yy = parseInt(dmY2[3], 10);
      const yyyy = yy <= 29 ? 2000 + yy : 1900 + yy;
      const dd = dmY2[1].padStart(2, "0");
      const mm = dmY2[2].padStart(2, "0");
      return `${yyyy}-${mm}-${dd}`;
    }

    // dd-mm-yyyy with dashes
    const dmYdash = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (dmYdash) {
      const dd = dmYdash[1].padStart(2, "0");
      const mm = dmYdash[2].padStart(2, "0");
      return `${dmYdash[3]}-${mm}-${dd}`;
    }

    return null;
  }

  // Excel date serial number
  if (typeof valor === "number") {
    // Excel serial: days since Dec 30 1899 (UTC)
    const MS_PER_DAY = 86400000;
    const EXCEL_EPOCH_DIFF = 25569; // days between 1900-01-01 and 1970-01-01 (+1 for Excel's leap year bug)
    const ms = Math.round((valor - EXCEL_EPOCH_DIFF) * MS_PER_DAY);
    const d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    const y = d.getUTCFullYear();
    const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${mo}-${day}`;
  }

  return null;
}

function str(val: unknown): string | null {
  if (val == null) return null;
  const s = String(val).trim();
  return s === "" || s === "null" || s === "undefined" ? null : s;
}

router.post("/excel/importar", async (req, res): Promise<void> => {
  const parsed = ImportarExcelBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { dados, nomeArquivo } = parsed.data;
  const erros: string[] = [];
  let importados = 0;
  const emissoes: string[] = [];

  try {
    const buffer = Buffer.from(dados, "base64");
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: null });

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const idx = i + 2;

      try {
        const codigoExterno = str(row["Código cliente"] ?? row["Codigo cliente"]);
        const nome = str(row["Nome cliente"] ?? row["Nome"]);
        const telefoneRaw = str(row["Telefone"]);
        const telefone = telefoneRaw ? limparTelefone(telefoneRaw) : "";

        if (!nome) {
          erros.push(`Linha ${idx}: Nome do cliente não informado`);
          continue;
        }

        if (!telefone || telefone.length < 10) {
          erros.push(`Linha ${idx}: Telefone inválido para ${nome}`);
          continue;
        }

        const vencimentoRaw = row["Vencimento"] ?? row["vencimento"];
        const vencimento = parseData(vencimentoRaw);
        if (!vencimento) {
          erros.push(`Linha ${idx}: Data de vencimento inválida para ${nome}`);
          continue;
        }

        const valor = converterFloat(row["Valor R$"] ?? row["Valor"]) ?? 0;

        // Build client payload with all address + geo fields
        const clientePayload = {
          nome,
          telefone,
          cnpj: str(row["CNPJ cliente"]),
          logradouro: str(row["Logradouro"]),
          numero: str(row["Número"]),
          complemento: str(row["Complemento"]),
          bairro: str(row["Bairro"]),
          cidade: str(row["Cidade"]),
          estado: str(row["Estado"]),
          cep: str(row["CEP"]),
          pontoReferencia: str(row["Ponto de referência"] ?? row["Ponto de referencia"]),
          latitude: str(row["Latitude"]),
          longitude: str(row["Longitude"]),
        };

        // Find or create/update cliente
        let clienteId: number;

        if (codigoExterno) {
          const existing = await db
            .select()
            .from(clientesTable)
            .where(eq(clientesTable.codigoExterno, codigoExterno));

          if (existing.length > 0) {
            // Update existing client with latest data from the spreadsheet
            await db
              .update(clientesTable)
              .set(clientePayload)
              .where(eq(clientesTable.codigoExterno, codigoExterno));
            clienteId = existing[0].id;
          } else {
            const [c] = await db.insert(clientesTable).values({
              codigoExterno,
              ...clientePayload,
              consentimento: true,
            }).returning();
            clienteId = c.id;
          }
        } else {
          // No external code — match by name + phone
          const existing = await db
            .select()
            .from(clientesTable)
            .where(eq(clientesTable.telefone, telefone));

          if (existing.length > 0) {
            await db
              .update(clientesTable)
              .set(clientePayload)
              .where(eq(clientesTable.id, existing[0].id));
            clienteId = existing[0].id;
          } else {
            const [c] = await db.insert(clientesTable).values({
              ...clientePayload,
              consentimento: true,
            }).returning();
            clienteId = c.id;
          }
        }

        const emissao = parseData(row["Emissão"] ?? row["Emissao"]);
        if (emissao) emissoes.push(emissao);
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const venc = new Date(vencimento + "T00:00:00");
        const dataPagamentoStr = parseData(row["Data pagamento"]);
        const status = dataPagamentoStr ? "pago" : venc.getTime() < hoje.getTime() ? "atrasado" : "pendente";

        const emissaoPedido = parseData(row["Emissão do pedido"] ?? row["Emissao do pedido"]);

        await db.insert(faturasTable).values({
          clienteId,
          descricao: str(row["Referente"]) ?? "Fatura",
          valor: String(valor),
          vencimento,
          emissao: emissao ?? undefined,
          status,
          dataPagamento: dataPagamentoStr ? new Date(dataPagamentoStr + "T00:00:00") : undefined,
          pagoR: converterFloatStr(row["Pago R$"]),
          descontoR: converterFloatStr(row["Desconto R$"]),
          abatimentoR: converterFloatStr(row["Abatimento R$"]),
          multaR: converterFloatStr(row["Multa R$"]),
          multaPercent: converterFloatStr(row["Multa%"] ?? row["Multa %"]),
          jurosR: converterFloatStr(row["Juros R$"]),
          jurosMensalPercent: converterFloatStr(row["Juros Mensal %"] ?? row["Juros Mensal%"]),
          acrescimoR: converterFloatStr(row["Acréscimo R$"] ?? row["Acrescimo R$"]),
          formaPagamento: str(row["Forma de pagamento"]),
          categoria: str(row["Categoria"]),
          linkPagamento: undefined,
          numeroPedido: str(row["Número do pedido"] ?? row["Numero do pedido"]),
          emissaoPedido: emissaoPedido ?? undefined,
          numeroNfe: str(row["Número da NF-e"] ?? row["Numero da NF-e"]),
          vendedor: str(row["Vendedor"]),
          representada: str(row["Representada"]),
          observacao: str(row["Observação"] ?? row["Observacao"]),
          carteiraCnab: str(row["Carteira CNAB"]),
        });

        importados++;
      } catch (e) {
        logger.error({ err: e }, `Erro na linha ${idx}`);
        erros.push(`Linha ${idx}: Erro ao processar - ${String(e)}`);
      }
    }

    const countClientes = await db.select({ n: sql<number>`count(*)` }).from(clientesTable);
    const countFaturas = await db.select({ n: sql<number>`count(*)` }).from(faturasTable);

    // Salva histórico da importação
    const emissoesSorted = [...emissoes].sort();
    await db.insert(importacoesTable).values({
      nomeArquivo: nomeArquivo ?? null,
      emissaoInicial: emissoesSorted[0] ?? null,
      emissaoFinal: emissoesSorted[emissoesSorted.length - 1] ?? null,
      totalFaturas: importados,
      totalErros: erros.length,
    });

    res.json({
      importados,
      erros,
      totalClientes: Number(countClientes[0]?.n ?? 0),
      totalFaturas: Number(countFaturas[0]?.n ?? 0),
      nomeArquivo: nomeArquivo ?? null,
    });
  } catch (e) {
    logger.error({ err: e }, "Erro ao importar Excel");
    res.status(500).json({ error: `Erro ao processar arquivo: ${String(e)}` });
  }
});

router.post("/excel/importar-liquidadas", async (req, res): Promise<void> => {
  const parsed = ImportarExcelBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { dados, nomeArquivo } = parsed.data;
  const erros: string[] = [];
  const naoencontradas: string[] = [];
  let liquidadas = 0;

  try {
    const buffer = Buffer.from(dados, "base64");
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: null });

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const idx = i + 2;

      try {
        // ── Identificar cliente ──────────────────────────────────────────
        const codigoExterno = str(row["Código cliente"] ?? row["Codigo cliente"]);
        const telefoneRaw = str(row["Telefone"]);
        const telefone = telefoneRaw ? limparTelefone(telefoneRaw) : null;
        const cnpj = str(row["CNPJ cliente"]);
        const nomeCliente = str(row["Nome cliente"] ?? row["Nome"]);

        // Número do pedido e parcela — chaves de identificação da fatura (opcionais mas prioritárias)
        const numeroPedidoBusca = str(row["Número do pedido"] ?? row["Numero do pedido"]);

        // Parcela atual: aceita "Parcela", "Parcela atual", "Nº parcela", "No parcela"
        const parcelaBruta = row["Parcela"] ?? row["Parcela atual"] ?? row["Nº parcela"] ?? row["No parcela"] ?? row["Numero da parcela"] ?? row["Número da parcela"];
        const parcelaAtualBusca = parcelaBruta != null && parcelaBruta !== "" ? parseInt(String(parcelaBruta), 10) : null;
        const parcelaValida = parcelaAtualBusca != null && !isNaN(parcelaAtualBusca);

        // Vencimento e Valor: obrigatórios apenas quando Número do pedido não for fornecido
        const vencimentoRaw = row["Vencimento"] ?? row["vencimento"];
        const vencimento = parseData(vencimentoRaw);

        const valorRaw = row["Valor R$"] ?? row["Valor"];
        const valor = converterFloat(valorRaw);

        if (!numeroPedidoBusca && !vencimento) {
          erros.push(`Linha ${idx}: Informe o Vencimento ou o Número do pedido para localizar a fatura`);
          continue;
        }

        if (!numeroPedidoBusca && valor == null) {
          erros.push(`Linha ${idx}: Informe o Valor R$ ou o Número do pedido para localizar a fatura`);
          continue;
        }

        // Precisa de ao menos um identificador de cliente (dispensável apenas se
        // o Número do pedido for único no sistema — tentativa global abaixo)
        // Busca o cliente (opcional quando numeroPedido puder identificar a fatura sozinho)
        let clienteId: number | null = null;

        if (codigoExterno) {
          const rows2 = await db.select().from(clientesTable).where(eq(clientesTable.codigoExterno, codigoExterno));
          if (rows2.length > 0) clienteId = rows2[0].id;
        }

        if (clienteId == null && telefone && telefone.length >= 10) {
          const rows2 = await db.select().from(clientesTable).where(eq(clientesTable.telefone, telefone));
          if (rows2.length > 0) clienteId = rows2[0].id;
        }

        if (clienteId == null && cnpj) {
          const cnpjLimpo = cnpj.replace(/\D/g, "");
          const rows2 = await db.select().from(clientesTable);
          const found = rows2.find(c => c.cnpj && c.cnpj.replace(/\D/g, "") === cnpjLimpo);
          if (found) clienteId = found.id;
        }

        // ── Localizar a fatura ────────────────────────────────────────────
        // Prioridade 1: Número do pedido + cliente (se encontrado)
        // Prioridade 2: Número do pedido globalmente (único no sistema)
        // Prioridade 3: clienteId + vencimento + valor (com tolerância ±0,05)

        let fatura: typeof faturasTable.$inferSelect | undefined;
        let metodo = "";

        // Helper: dado um conjunto de candidatas, aplica filtro de parcela se informada
        const filtrarParcela = (candidatas: (typeof faturasTable.$inferSelect)[]) => {
          if (!parcelaValida || candidatas.length <= 1) return candidatas;
          const comParcela = candidatas.filter(f => f.parcelaAtual === parcelaAtualBusca);
          return comParcela.length > 0 ? comParcela : candidatas;
        };

        if (numeroPedidoBusca) {
          if (clienteId != null) {
            const res = await db
              .select()
              .from(faturasTable)
              .where(sql`${faturasTable.clienteId} = ${clienteId} AND ${faturasTable.numeroPedido} = ${numeroPedidoBusca}`);
            if (res.length > 0) {
              const filtrado = filtrarParcela(res);
              fatura = filtrado[0];
              metodo = `pedido ${numeroPedidoBusca}${parcelaValida ? `, parcela ${parcelaAtualBusca}` : ""}`;
            }
          }

          // Se não achou pelo cliente, tenta busca global pelo número do pedido
          if (!fatura) {
            const res = await db
              .select()
              .from(faturasTable)
              .where(eq(faturasTable.numeroPedido, numeroPedidoBusca));
            const filtrado = filtrarParcela(res);
            if (filtrado.length === 1) {
              fatura = filtrado[0];
              metodo = `pedido ${numeroPedidoBusca} (global)${parcelaValida ? `, parcela ${parcelaAtualBusca}` : ""}`;
            } else if (filtrado.length > 1 && clienteId != null) {
              const match = filtrado.find(f => f.clienteId === clienteId);
              if (match) { fatura = match; metodo = `pedido ${numeroPedidoBusca}`; }
            } else if (filtrado.length > 1 && res.length === 1) {
              // sem filtro de parcela era único
              fatura = res[0];
              metodo = `pedido ${numeroPedidoBusca} (global)`;
            }
          }
        }

        // Fallback: clienteId + vencimento + valor (± parcela)
        if (!fatura) {
          if (clienteId == null) {
            const label = nomeCliente ?? telefoneRaw ?? codigoExterno ?? `linha ${idx}`;
            naoencontradas.push(`Linha ${idx}: Cliente não encontrado — ${label}`);
            continue;
          }
          if (!vencimento) {
            erros.push(`Linha ${idx}: Número do pedido não localizou fatura e Vencimento não informado`);
            continue;
          }

          const candidatas = await db
            .select()
            .from(faturasTable)
            .where(sql`${faturasTable.clienteId} = ${clienteId} AND ${faturasTable.vencimento} = ${vencimento}`);

          // Filtra por valor (tolerância ±0,05)
          let pool = valor != null
            ? candidatas.filter(f => Math.abs(parseFloat(f.valor) - valor) <= 0.05)
            : candidatas;
          if (pool.length === 0 && candidatas.length === 1) pool = candidatas;

          // Aplica filtro de parcela como desambiguação
          const filtrado = filtrarParcela(pool);
          fatura = filtrado[0];

          if (fatura) metodo = `venc. ${vencimento}${parcelaValida ? `, parcela ${parcelaAtualBusca}` : ""}`;
        }

        if (!fatura) {
          const label = nomeCliente ?? `clienteId ${clienteId}`;
          const parcelaInfo = parcelaValida ? `, parcela ${parcelaAtualBusca}` : "";
          const detalhe = numeroPedidoBusca
            ? `pedido ${numeroPedidoBusca}${parcelaInfo}, venc. ${vencimento ?? "—"}, valor ${valor ?? "—"}`
            : `venc. ${vencimento}, valor ${valor}${parcelaInfo}`;
          naoencontradas.push(`Linha ${idx}: Fatura não encontrada — ${label}, ${detalhe}`);
          continue;
        }

        logger.info({ faturaId: fatura.id, metodo }, `Fatura localizada (linha ${idx})`);

        // ── Montar payload de pagamento ──────────────────────────────────
        const dataPagamentoStr = parseData(row["Data pagamento"]);
        const dataPagamento = dataPagamentoStr
          ? new Date(dataPagamentoStr + "T00:00:00")
          : new Date();

        const updatePayload: Record<string, unknown> = {
          status: "pago" as const,
          dataPagamento,
        };

        const pagoR = converterFloatStr(row["Pago R$"]);
        if (pagoR != null) updatePayload.pagoR = pagoR;

        const descontoR = converterFloatStr(row["Desconto R$"]);
        if (descontoR != null) updatePayload.descontoR = descontoR;

        const abatimentoR = converterFloatStr(row["Abatimento R$"]);
        if (abatimentoR != null) updatePayload.abatimentoR = abatimentoR;

        const multaR = converterFloatStr(row["Multa R$"]);
        if (multaR != null) updatePayload.multaR = multaR;

        const multaPercent = converterFloatStr(row["Multa%"] ?? row["Multa %"]);
        if (multaPercent != null) updatePayload.multaPercent = multaPercent;

        const jurosR = converterFloatStr(row["Juros R$"]);
        if (jurosR != null) updatePayload.jurosR = jurosR;

        const jurosMensalPercent = converterFloatStr(row["Juros Mensal %"] ?? row["Juros Mensal%"]);
        if (jurosMensalPercent != null) updatePayload.jurosMensalPercent = jurosMensalPercent;

        const acrescimoR = converterFloatStr(row["Acréscimo R$"] ?? row["Acrescimo R$"]);
        if (acrescimoR != null) updatePayload.acrescimoR = acrescimoR;

        const formaPagamento = str(row["Forma de pagamento"]);
        if (formaPagamento != null) updatePayload.formaPagamento = formaPagamento;

        const categoria = str(row["Categoria"]);
        if (categoria != null) updatePayload.categoria = categoria;

        // numeroPedidoBusca já foi lido acima — grava no payload se preenchido
        if (numeroPedidoBusca != null) updatePayload.numeroPedido = numeroPedidoBusca;

        // Parcela — grava no payload se informada
        if (parcelaValida) updatePayload.parcelaAtual = parcelaAtualBusca;

        const emissaoPedido = parseData(row["Emissão do pedido"] ?? row["Emissao do pedido"]);
        if (emissaoPedido != null) updatePayload.emissaoPedido = emissaoPedido;

        const referente = str(row["Referente"]);
        if (referente != null) updatePayload.descricao = referente;

        await db
          .update(faturasTable)
          .set(updatePayload)
          .where(eq(faturasTable.id, fatura.id));

        liquidadas++;
      } catch (e) {
        logger.error({ err: e }, `Erro na linha ${idx} (importar-liquidadas)`);
        erros.push(`Linha ${idx}: Erro ao processar — ${String(e)}`);
      }
    }

    res.json({
      liquidadas,
      naoencontradas,
      erros,
      nomeArquivo: nomeArquivo ?? null,
    });
  } catch (e) {
    logger.error({ err: e }, "Erro ao importar liquidadas");
    res.status(500).json({ error: `Erro ao processar arquivo: ${String(e)}` });
  }
});

router.get("/excel/historico", async (req, res): Promise<void> => {
  try {
    const historico = await db
      .select()
      .from(importacoesTable)
      .orderBy(desc(importacoesTable.dataImportacao));
    res.json(historico);
  } catch (e) {
    logger.error({ err: e }, "Erro ao listar histórico de importações");
    res.status(500).json({ error: "Erro ao listar histórico" });
  }
});

export default router;
