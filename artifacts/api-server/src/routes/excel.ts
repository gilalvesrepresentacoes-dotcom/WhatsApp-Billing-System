import { Router } from "express";
import ExcelJS from "exceljs";
import { Readable } from "stream";
import { db, clientesTable, faturasTable, importacoesTable } from "@workspace/db";
import { ImportarExcelBody } from "@workspace/api-zod";
import { desc, eq, sql } from "drizzle-orm";
import { logger } from "../lib/logger";
import { requireAuth } from "../middleware";

const router = Router();
router.use(requireAuth);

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

function extractCellValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value;
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    if ("formula" in v || "sharedFormula" in v) {
      const fv = v as ExcelJS.CellFormulaValue;
      const result = fv.result;
      return result instanceof Date ? result : (result ?? null);
    }
    if ("richText" in v) {
      return (v as ExcelJS.CellRichTextValue).richText.map((r: ExcelJS.RichText) => r.text).join("");
    }
    if ("text" in v) {
      return (v as ExcelJS.CellHyperlinkValue).text;
    }
    return null;
  }
  return v;
}

async function workbookToRows(buffer: Buffer<ArrayBufferLike>, filename?: string | null): Promise<Record<string, unknown>[]> {
  const workbook = new ExcelJS.Workbook();
  const ext = filename?.toLowerCase().split(".").pop();

  if (ext === "csv") {
    const csvText = buffer.toString("utf8");
    // exceljs csv.read accepts a ReadableStream; Readable.from([string]) satisfies that contract
    const stream = Readable.from([csvText]);
    type CsvReadFn = (stream: Readable) => Promise<ExcelJS.Worksheet>;
    await (workbook.csv.read as CsvReadFn)(stream);
  } else {
    // exceljs xlsx.load types predate the Buffer<ArrayBufferLike> generic in @types/node;
    // the runtime signature accepts any Buffer-compatible value — cast is safe
    type XlsxLoadParam = Parameters<typeof workbook.xlsx.load>[0];
    await workbook.xlsx.load(buffer as unknown as XlsxLoadParam);
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  const rows: Record<string, unknown>[] = [];
  const headers: string[] = [];
  let maxCol = 0;

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) {
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const val = extractCellValue(cell);
        headers[colNumber - 1] = val != null ? String(val) : `Col${colNumber}`;
        if (colNumber > maxCol) maxCol = colNumber;
      });
    } else {
      const obj: Record<string, unknown> = {};
      const colCount = Math.max(headers.length, maxCol);
      for (let i = 0; i < colCount; i++) {
        const header = headers[i] ?? `Col${i + 1}`;
        const cell = row.getCell(i + 1);
        obj[header] = extractCellValue(cell) ?? null;
      }
      rows.push(obj);
    }
  });

  return rows;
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
    const rows = await workbookToRows(buffer, nomeArquivo);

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

// Remove parcel suffix like "-1/3", "-2/5" from a codigoCobranca
function baseCodigo(codigo: string): string {
  return codigo.replace(/-\d+\/\d+$/, "").trim();
}

// Detect "saldo DD/MM/YYYY" pattern in referente and return ISO date
function detectarSaldoNoReferente(referente: string): string | null {
  const match = referente.match(/saldo\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
  return match ? parseData(match[1]) : null;
}

router.post("/excel/importar-liquidadas", async (req, res): Promise<void> => {
  const parsed = ImportarExcelBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { dados, nomeArquivo } = parsed.data;
  const erros: string[] = [];
  const naoencontradas: string[] = [];
  const ignoradas: string[] = [];
  let liquidadas = 0;

  try {
    const buffer = Buffer.from(dados, "base64");
    const rows = await workbookToRows(buffer, nomeArquivo);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const idx = i + 2;

      try {
        // ── FASE 2: Extração de dados ────────────────────────────────────
        const nomeCliente = str(row["Nome cliente"] ?? row["Nome"]);
        const codigoExterno = str(row["Código cliente"] ?? row["Codigo cliente"]);
        const telefoneRaw = str(row["Telefone"]);
        const telefone = telefoneRaw ? limparTelefone(telefoneRaw) : null;
        const cnpj = str(row["CNPJ cliente"]);
        const codigoCobrancaRow = str(row["Código Cobrança"] ?? row["Codigo Cobranca"] ?? row["Código cobrança"] ?? row["Codigo Cobrança"]);
        const numeroPedidoBusca = str(row["Número do pedido"] ?? row["Numero do pedido"]);
        const referente = str(row["Referente"]);

        // Parcela
        const parcelaBruta = row["Parcela"] ?? row["Parcela atual"] ?? row["Nº parcela"] ?? row["No parcela"] ?? row["Numero da parcela"] ?? row["Número da parcela"];
        const parcelaAtualBusca = parcelaBruta != null && parcelaBruta !== "" ? parseInt(String(parcelaBruta), 10) : null;
        const parcelaValida = parcelaAtualBusca != null && !isNaN(parcelaAtualBusca);

        // Vencimento — com detecção de "saldo" no referente (override)
        const vencimentoRaw = row["Vencimento"] ?? row["vencimento"];
        let vencimento = parseData(vencimentoRaw);
        if (referente) {
          const novoVenc = detectarSaldoNoReferente(referente);
          if (novoVenc) vencimento = novoVenc;
        }

        const valor = converterFloat(row["Valor R$"] ?? row["Valor"]) ?? 0;
        const valorPago = converterFloat(row["Pago R$"]) ?? 0;
        const saldoRestante = Math.max(valor - valorPago, 0);

        // Status: parcial se há saldo e algum pagamento, pago caso contrário
        const statusFatura: "pago" | "parcial" = (saldoRestante > 0.005 && valorPago > 0) ? "parcial" : "pago";

        // ── FASE 3: Validação — Data pagamento é OBRIGATÓRIA ────────────
        const dataPagamentoStr = parseData(row["Data pagamento"]);
        if (!dataPagamentoStr) {
          const label = nomeCliente ?? codigoExterno ?? `linha ${idx}`;
          ignoradas.push(`Linha ${idx}: Sem data de pagamento — ${label}${numeroPedidoBusca ? `, pedido ${numeroPedidoBusca}` : ""}`);
          continue;
        }

        // ── FASE 4: Regra especial — Referente preenchido → nunca busca ──
        // Assume cobrança derivada (saldo, acréscimo). Vai para não encontradas.
        if (referente) {
          naoencontradas.push(`Linha ${idx}: Referente preenchido — não localiza existente (${nomeCliente ?? "?"}, ref: "${referente}")`);
          continue;
        }

        // ── FASE 5: Busca do cliente ─────────────────────────────────────
        let clienteId: number | null = null;

        if (codigoExterno) {
          const res = await db.select().from(clientesTable).where(eq(clientesTable.codigoExterno, codigoExterno));
          if (res.length > 0) clienteId = res[0].id;
        }
        if (clienteId == null && telefone && telefone.length >= 10) {
          const res = await db.select().from(clientesTable).where(eq(clientesTable.telefone, telefone));
          if (res.length > 0) clienteId = res[0].id;
        }
        if (clienteId == null && cnpj) {
          const cnpjLimpo = cnpj.replace(/\D/g, "");
          const todos = await db.select().from(clientesTable);
          const found = todos.find(c => c.cnpj && c.cnpj.replace(/\D/g, "") === cnpjLimpo);
          if (found) clienteId = found.id;
        }

        // Helper: filtrar por parcela se informada (desambiguação)
        const filtrarParcela = (candidatas: (typeof faturasTable.$inferSelect)[]) => {
          if (!parcelaValida || candidatas.length <= 1) return candidatas;
          const com = candidatas.filter(f => f.parcelaAtual === parcelaAtualBusca);
          return com.length > 0 ? com : candidatas;
        };

        // ── FASE 6: Matching em cascata ──────────────────────────────────
        let fatura: typeof faturasTable.$inferSelect | undefined;
        let metodo = "";

        // Critério 1: codigoCobranca exato
        if (!fatura && codigoCobrancaRow) {
          const res = await db.select().from(faturasTable).where(eq(faturasTable.codigoCobranca, codigoCobrancaRow));
          const filtrado = filtrarParcela(res);
          if (filtrado.length > 0) {
            fatura = clienteId != null
              ? (filtrado.find(f => f.clienteId === clienteId) ?? filtrado[0])
              : filtrado[0];
            metodo = `Cód. cobrança exato (${codigoCobrancaRow})`;
          }
        }

        // Critério 2: codigoCobranca base (remove -N/M) + vencimento + valor (±0,01)
        if (!fatura && codigoCobrancaRow && vencimento) {
          const baseRow = baseCodigo(codigoCobrancaRow);
          const todos = await db.select().from(faturasTable)
            .where(sql`${faturasTable.codigoCobranca} IS NOT NULL`);
          const candidatas = todos.filter(f =>
            f.codigoCobranca &&
            baseCodigo(f.codigoCobranca) === baseRow &&
            f.vencimento === vencimento &&
            Math.abs(parseFloat(f.valor) - valor) < 0.01
          );
          const filtrado = filtrarParcela(candidatas);
          if (filtrado.length > 0) {
            fatura = filtrado[0];
            metodo = `Cód. cobrança base (${baseRow}) + venc + valor`;
          }
        }

        // Critério 3: codigoCliente + numeroPedido + vencimento + valor (todos os 4)
        if (!fatura && codigoExterno && numeroPedidoBusca && vencimento && clienteId != null) {
          const res = await db.select().from(faturasTable)
            .where(sql`${faturasTable.clienteId} = ${clienteId} AND ${faturasTable.numeroPedido} = ${numeroPedidoBusca} AND ${faturasTable.vencimento} = ${vencimento}`);
          const candidatas = res.filter(f => Math.abs(parseFloat(f.valor) - valor) < 0.01);
          const filtrado = filtrarParcela(candidatas.length > 0 ? candidatas : (res.length === 1 ? res : []));
          if (filtrado.length > 0) {
            fatura = filtrado[0];
            metodo = `Cód. cliente + nº pedido + venc + valor`;
          }
        }

        // Fallback A: numeroPedido + cliente (sem exigir vencimento/valor)
        if (!fatura && numeroPedidoBusca && clienteId != null) {
          const res = await db.select().from(faturasTable)
            .where(sql`${faturasTable.clienteId} = ${clienteId} AND ${faturasTable.numeroPedido} = ${numeroPedidoBusca}`);
          const filtrado = filtrarParcela(res);
          if (filtrado.length > 0) { fatura = filtrado[0]; metodo = `nº pedido + cliente`; }
        }

        // Fallback B: clienteId + vencimento + valor (compatibilidade)
        if (!fatura && clienteId != null && vencimento) {
          const candidatas = await db.select().from(faturasTable)
            .where(sql`${faturasTable.clienteId} = ${clienteId} AND ${faturasTable.vencimento} = ${vencimento}`);
          let pool = candidatas.filter(f => Math.abs(parseFloat(f.valor) - valor) <= 0.05);
          if (pool.length === 0 && candidatas.length === 1) pool = candidatas;
          const filtrado = filtrarParcela(pool);
          if (filtrado[0]) { fatura = filtrado[0]; metodo = `vencimento + valor`; }
        }

        if (!fatura) {
          const label = nomeCliente ?? codigoExterno ?? `linha ${idx}`;
          const parcelaInfo = parcelaValida ? `, parcela ${parcelaAtualBusca}` : "";
          const detalhe = codigoCobrancaRow
            ? `cód. ${codigoCobrancaRow}${parcelaInfo}`
            : numeroPedidoBusca
              ? `pedido ${numeroPedidoBusca}${parcelaInfo}, venc. ${vencimento ?? "—"}`
              : `venc. ${vencimento ?? "—"}, valor ${valor}${parcelaInfo}`;
          naoencontradas.push(`Linha ${idx}: Fatura não encontrada — ${label}, ${detalhe}`);
          continue;
        }

        logger.info({ faturaId: fatura.id, metodo }, `Fatura localizada (linha ${idx})`);

        // ── FASE 7: Montar e executar UPDATE ─────────────────────────────
        const dataPagamento = new Date(dataPagamentoStr + "T00:00:00");

        const updatePayload: Record<string, unknown> = {
          status: statusFatura,
          dataPagamento,
          pagoR: String(valorPago),
          saldoRestante: String(saldoRestante),
        };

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

        if (codigoCobrancaRow != null) updatePayload.codigoCobranca = codigoCobrancaRow;
        if (numeroPedidoBusca != null) updatePayload.numeroPedido = numeroPedidoBusca;
        if (parcelaValida) updatePayload.parcelaAtual = parcelaAtualBusca;

        const emissaoPedido = parseData(row["Emissão do pedido"] ?? row["Emissao do pedido"]);
        if (emissaoPedido != null) updatePayload.emissaoPedido = emissaoPedido;

        await db.update(faturasTable).set(updatePayload).where(eq(faturasTable.id, fatura.id));

        liquidadas++;
      } catch (e) {
        logger.error({ err: e }, `Erro na linha ${idx} (importar-liquidadas)`);
        erros.push(`Linha ${idx}: Erro ao processar — ${String(e)}`);
      }
    }

    res.json({
      liquidadas,
      naoencontradas,
      ignoradas,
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
