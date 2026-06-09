import { Router } from "express";
import ExcelJS from "exceljs";
import { Readable } from "stream";
import { db, visitasTable, clientesTable } from "@workspace/db";
import { eq, and, gte, lte, ilike, desc, sql } from "drizzle-orm";
import { requireAuth } from "../middleware";
import { logger } from "../lib/logger";

const router = Router();

type VisitaTipo = "visita" | "ligacao" | "email" | "reuniao" | "whatsapp" | "outro";
type VisitaStatus = "pendente" | "realizado" | "cancelado";

const TIPOS_VALIDOS: VisitaTipo[] = ["visita", "ligacao", "email", "reuniao", "whatsapp", "outro"];
const STATUS_VALIDOS: VisitaStatus[] = ["pendente", "realizado", "cancelado"];

function str(val: unknown): string | null {
  if (val == null) return null;
  const s = String(val).trim();
  return s === "" || s === "null" || s === "undefined" ? null : s;
}

function parseData(valor: unknown): string | null {
  if (valor == null || valor === "") return null;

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
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})T/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dmY = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmY) return `${dmY[3]}-${dmY[2].padStart(2, "0")}-${dmY[1].padStart(2, "0")}`;
    const dmY2 = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
    if (dmY2) {
      const yy = parseInt(dmY2[3], 10);
      const yyyy = yy <= 29 ? 2000 + yy : 1900 + yy;
      return `${yyyy}-${dmY2[2].padStart(2, "0")}-${dmY2[1].padStart(2, "0")}`;
    }
    const dmDash = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (dmDash) return `${dmDash[3]}-${dmDash[2].padStart(2, "0")}-${dmDash[1].padStart(2, "0")}`;
    return null;
  }

  if (typeof valor === "number") {
    const MS_PER_DAY = 86400000;
    const EXCEL_EPOCH_DIFF = 25569;
    const ms = Math.round((valor - EXCEL_EPOCH_DIFF) * MS_PER_DAY);
    const d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }

  return null;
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
    if ("text" in v) return (v as ExcelJS.CellHyperlinkValue).text;
    return null;
  }
  return v;
}

async function workbookToRows(buffer: Buffer<ArrayBufferLike>, filename?: string | null): Promise<Record<string, unknown>[]> {
  const workbook = new ExcelJS.Workbook();
  const ext = filename?.toLowerCase().split(".").pop();

  if (ext === "csv") {
    const csvText = buffer.toString("utf8");
    const stream = Readable.from([csvText]);
    type CsvReadFn = (stream: Readable) => Promise<ExcelJS.Worksheet>;
    await (workbook.csv.read as CsvReadFn)(stream);
  } else {
    type XlsxLoadParam = Parameters<typeof workbook.xlsx.load>[0];
    await workbook.xlsx.load(buffer as unknown as XlsxLoadParam);
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  const rows: Record<string, unknown>[] = [];
  let headers: string[] = [];

  worksheet.eachRow((row, rowNumber) => {
    const values = (row.values as (unknown | null)[]).slice(1);
    if (rowNumber === 1) {
      headers = values.map((v) => String(v ?? "").trim().toLowerCase());
      return;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      const cell = row.getCell(i + 1);
      obj[h] = extractCellValue(cell);
    });
    rows.push(obj);
  });

  return rows;
}

function normalizarTipo(raw: unknown): VisitaTipo {
  const s = String(raw ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (s.includes("ligac") || s === "call" || s === "telefone" || s === "fone" || s === "telefonema") return "ligacao";
  if (s.includes("email") || s === "e-mail" || s === "correio") return "email";
  if (s.includes("reuni") || s === "meeting") return "reuniao";
  if (s.includes("whatsapp") || s === "wpp" || s === "zap") return "whatsapp";
  if (s.includes("visita") || s === "visit" || s === "presencial") return "visita";
  const orig = String(raw ?? "").toLowerCase().trim();
  if (TIPOS_VALIDOS.includes(orig as VisitaTipo)) return orig as VisitaTipo;
  return "outro";
}

function normalizarStatus(raw: unknown): VisitaStatus {
  const s = String(raw ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (s.includes("realiz") || s === "concluido" || s === "feito" || s === "done" || s === "ok" || s === "completed" || s === "finalizado" || s === "finalizada") return "realizado";
  if (s.includes("cancel") || s === "cancelada" || s.includes("sem sucesso") || s.includes("nao realiz") || s.includes("insucesso")) return "cancelado";
  const orig = String(raw ?? "").toLowerCase().trim();
  if (STATUS_VALIDOS.includes(orig as VisitaStatus)) return orig as VisitaStatus;
  return "pendente";
}

// Normaliza chave de coluna: lowercase + sem acentos + sem espaços extras
function normCol(h: string): string {
  return h.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

// Busca um valor no row tentando múltiplas variações de nome de coluna
function col(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    if (k in row) return row[k];
    const norm = normCol(k);
    const found = Object.keys(row).find((rk) => normCol(rk) === norm);
    if (found) return row[found];
  }
  return undefined;
}

router.get("/visitas", requireAuth, async (req, res): Promise<void> => {
  const { clienteId, status, tipo, dataInicio, dataFim, vendedor } = req.query;

  const conditions = [];
  if (clienteId) conditions.push(eq(visitasTable.clienteId, Number(clienteId)));
  if (status && STATUS_VALIDOS.includes(status as VisitaStatus)) {
    conditions.push(eq(visitasTable.status, status as VisitaStatus));
  }
  if (tipo && TIPOS_VALIDOS.includes(tipo as VisitaTipo)) {
    conditions.push(eq(visitasTable.tipo, tipo as VisitaTipo));
  }
  if (dataInicio) conditions.push(gte(visitasTable.data, String(dataInicio)));
  if (dataFim) conditions.push(lte(visitasTable.data, String(dataFim)));
  if (vendedor) conditions.push(ilike(visitasTable.vendedor, `%${vendedor}%`));

  try {
    const visitas = await db
      .select()
      .from(visitasTable)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(visitasTable.data), desc(visitasTable.criadoEm));

    res.json(visitas);
  } catch (e) {
    logger.error({ err: e }, "Erro ao listar visitas");
    res.status(500).json({ erro: "Erro ao listar visitas" });
  }
});

router.post("/visitas", requireAuth, async (req, res): Promise<void> => {
  const { clienteId, clienteNome, data, hora, tipo, status, vendedor, observacao,
    numeroPedido, anotacao, finalizadaEm, motivoSemSucesso } = req.body;

  if (!clienteId || !clienteNome || !data) {
    res.status(400).json({ erro: "clienteId, clienteNome e data são obrigatórios" });
    return;
  }

  const dataStr = parseData(data);
  if (!dataStr) {
    res.status(400).json({ erro: "Formato de data inválido" });
    return;
  }

  try {
    const [visita] = await db
      .insert(visitasTable)
      .values({
        clienteId: Number(clienteId),
        clienteNome: String(clienteNome),
        data: dataStr,
        hora: str(hora),
        tipo: TIPOS_VALIDOS.includes(tipo) ? tipo : "visita",
        status: STATUS_VALIDOS.includes(status) ? status : "pendente",
        vendedor: str(vendedor),
        observacao: str(observacao),
        numeroPedido: str(numeroPedido),
        anotacao: str(anotacao),
        finalizadaEm: finalizadaEm ? new Date(finalizadaEm) : null,
        motivoSemSucesso: str(motivoSemSucesso),
      })
      .returning();

    res.status(201).json(visita);
  } catch (e) {
    logger.error({ err: e }, "Erro ao criar visita");
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("foreign key") || msg.includes("violates")) {
      res.status(400).json({ erro: "Cliente não encontrado (ID inválido)" });
    } else {
      res.status(500).json({ erro: "Erro ao criar visita" });
    }
  }
});

router.get("/visitas/importar/template", async (_req, res): Promise<void> => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CobraWhats";
  workbook.created = new Date();

  const ws = workbook.addWorksheet("Visitas CRM");

  const colunas = [
    { header: "Código do Cliente", key: "codigo_do_cliente", width: 22 },
    { header: "CPF/CNPJ",          key: "cpf_cnpj",          width: 20 },
    { header: "Cliente",            key: "cliente",            width: 30 },
    { header: "Data",               key: "data",               width: 14 },
    { header: "Atividade",          key: "atividade",          width: 18 },
    { header: "Situação",           key: "situacao",           width: 16 },
    { header: "Anotação",           key: "anotacao",           width: 40 },
    { header: "Pedido",             key: "pedido",             width: 16 },
    { header: "Finalizada em",      key: "finalizada_em",      width: 16 },
    { header: "Motivo sem sucesso", key: "motivo_sem_sucesso", width: 30 },
    { header: "Vendedores",         key: "vendedores",         width: 22 },
    { header: "Observação",         key: "observacao",         width: 40 },
    { header: "ID",                 key: "id",                 width: 12 },
  ];

  ws.columns = colunas;

  // ── Cabeçalho estilizado ──────────────────────────────────────────────────
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E7A4F" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FF0F5C39" } },
      right:  { style: "thin", color: { argb: "FF0F5C39" } },
    };
  });
  headerRow.height = 28;

  // ── Linha de dicas (linha 2, cinza) ───────────────────────────────────────
  const dicas = [
    "Código no PedidoOk ou código externo",
    "Ex: 12.345.678/0001-90 ou 123.456.789-00",
    "Nome completo do cliente",
    "DD/MM/AAAA",
    "visita / ligacao / email / reuniao / whatsapp / outro",
    "pendente / realizado / cancelado",
    "Texto livre da anotação",
    "Número do pedido relacionado",
    "DD/MM/AAAA (quando finalizada)",
    "Motivo caso não realizada",
    "Nome do vendedor responsável",
    "Observações adicionais",
    "ID da anotação no PedidoOk (para reimportação sem duplicata)",
  ];
  const dicaRow = ws.addRow(dicas);
  dicaRow.eachCell((cell) => {
    cell.font = { italic: true, color: { argb: "FF666666" }, size: 9 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
    cell.alignment = { wrapText: true };
  });
  dicaRow.height = 40;

  // ── Exemplos ──────────────────────────────────────────────────────────────
  const exemplos = [
    { codigo_do_cliente: "CLI-001",        cpf_cnpj: "",                    cliente: "Empresa Alpha Ltda",   data: "10/06/2025", atividade: "visita",   situacao: "realizado",  anotacao: "Reunião sobre renovação de contrato",     pedido: "PED-2025-001", finalizada_em: "10/06/2025", motivo_sem_sucesso: "",                    vendedores: "João Silva",  observacao: "",                    id: "" },
    { codigo_do_cliente: "",               cpf_cnpj: "12.345.678/0001-90",  cliente: "Beta Comércio ME",     data: "11/06/2025", atividade: "ligacao",  situacao: "realizado",  anotacao: "Cliente confirma interesse no produto",   pedido: "",             finalizada_em: "11/06/2025", motivo_sem_sucesso: "",                    vendedores: "Maria Santos", observacao: "Ligar na semana que vem",    id: "" },
    { codigo_do_cliente: "",               cpf_cnpj: "",                    cliente: "Carlos Pereira",       data: "12/06/2025", atividade: "whatsapp", situacao: "cancelado",  anotacao: "Cliente não atendeu",                      pedido: "",             finalizada_em: "",           motivo_sem_sucesso: "Número inexistente",   vendedores: "Ana Lima",    observacao: "",                    id: "" },
    { codigo_do_cliente: "CLI-042",        cpf_cnpj: "987.654.321-00",      cliente: "Diana Oliveira",       data: "13/06/2025", atividade: "email",    situacao: "pendente",   anotacao: "Enviado proposta comercial por e-mail",    pedido: "PED-2025-007", finalizada_em: "",           motivo_sem_sucesso: "",                    vendedores: "João Silva",  observacao: "Aguardando retorno",          id: "" },
  ];

  exemplos.forEach((ex, idx) => {
    const dataRow = ws.addRow(ex);
    dataRow.eachCell((cell) => {
      cell.alignment = { vertical: "top", wrapText: true };
      cell.fill = {
        type: "pattern", pattern: "solid",
        fgColor: { argb: idx % 2 === 0 ? "FFFFFFFF" : "FFF9FFF9" },
      };
      cell.border = {
        bottom: { style: "hair", color: { argb: "FFDDDDDD" } },
        right:  { style: "hair", color: { argb: "FFDDDDDD" } },
      };
    });
    dataRow.height = 22;
  });

  // ── Freeze pane no cabeçalho ──────────────────────────────────────────────
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: 1, activeCell: "A3" }];

  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="template_visitas_crm.xlsx"');

  type XlsxWriteFn = (stream: import("stream").Writable) => Promise<void>;
  await (workbook.xlsx.write as XlsxWriteFn)(res as unknown as import("stream").Writable);
  res.end();
});

router.post("/visitas/importar", requireAuth, async (req, res): Promise<void> => {
  const { dados, arquivo, nomeArquivo } = req.body;
  const base64 = dados ?? arquivo;

  if (!base64) {
    res.status(400).json({ erro: "Campo 'dados' (base64) é obrigatório" });
    return;
  }

  const buffer = Buffer.from(base64, "base64");
  const rows = await workbookToRows(buffer, nomeArquivo ?? null);

  let inseridos = 0;
  let ignorados = 0;
  let erros = 0;
  const detalhesErros: { linha: number; erro: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const linhaNum = i + 2;

    // ── Data ─────────────────────────────────────────────────────────────────
    // PedidoOk CRM: "Data" | genérico: "data_visita", "data_atividade", etc.
    const rawData = col(row, "data", "data_visita", "date", "data_atividade", "dt_visita");
    const dataStr = parseData(rawData);

    if (!dataStr) {
      erros++;
      detalhesErros.push({ linha: linhaNum, erro: `Data inválida ou ausente: "${rawData}"` });
      continue;
    }

    // ── Cliente ───────────────────────────────────────────────────────────────
    // PedidoOk CRM: "Cliente" | genérico: "cliente_nome", "nome_cliente", etc.
    const rawCliente = str(col(row, "cliente", "cliente_nome", "nome_cliente", "client", "nome"));

    // Prioridade 1: Código do cliente (PedidoOk ID ou código externo)
    const rawCodigo = str(col(row, "codigo do cliente", "codigo_cliente", "cod. cliente", "cod_cliente", "codigo", "pedidook_cliente_id", "id_cliente", "cliente_id"));
    // Prioridade 2: CPF/CNPJ (limpa pontuação para comparação)
    const rawDocumento = str(col(row, "cpf/cnpj", "cpf", "cnpj", "documento", "doc", "cpf_cnpj", "cpfcnpj"));

    let clienteId: number | null = null;
    let clienteNome = rawCliente ?? "";

    // Lookup prioritário por código PedidoOk / código externo
    if (!clienteId && rawCodigo) {
      const cl = await db
        .select({ id: clientesTable.id, nome: clientesTable.nome })
        .from(clientesTable)
        .where(sql`${clientesTable.pedidookClienteId} = ${rawCodigo} OR ${clientesTable.codigoExterno} = ${rawCodigo}`)
        .limit(1);
      if (cl[0]) { clienteId = cl[0].id; clienteNome = cl[0].nome; }
    }

    // Lookup por CPF/CNPJ
    if (!clienteId && rawDocumento) {
      const docLimpo = rawDocumento.replace(/\D/g, "");
      if (docLimpo.length >= 11) {
        const cl = await db
          .select({ id: clientesTable.id, nome: clientesTable.nome })
          .from(clientesTable)
          .where(sql`regexp_replace(coalesce(${clientesTable.cnpj}, ${clientesTable.documento}, ''), '[^0-9]', '', 'g') = ${docLimpo}`)
          .limit(1);
        if (cl[0]) { clienteId = cl[0].id; clienteNome = cl[0].nome; }
      }
    }

    // Fallback: busca por nome (ilike = case-insensitive sem extensão)
    if (!clienteId && clienteNome) {
      const cl = await db
        .select({ id: clientesTable.id, nome: clientesTable.nome })
        .from(clientesTable)
        .where(ilike(clientesTable.nome, clienteNome))
        .limit(1);
      if (cl[0]) { clienteId = cl[0].id; clienteNome = cl[0].nome; }
    }

    if (!clienteId) {
      ignorados++;
      const identificador = rawDocumento ?? rawCodigo ?? rawCliente;
      if (identificador) {
        detalhesErros.push({
          linha: linhaNum,
          erro: `Cliente não encontrado: "${identificador}" — visita ignorada`,
        });
      }
      continue;
    }

    // ── Campos comuns ─────────────────────────────────────────────────────────
    // PedidoOk CRM: "Atividade" = tipo | "Situação" = status | "Vendedores" = vendedor
    const rawTipo    = col(row, "atividade", "tipo", "tipo_atividade", "type", "modalidade");
    const rawStatus  = col(row, "situacao", "status", "state");
    const rawVendedor = str(col(row, "vendedores", "vendedor", "vendedor_nome", "rep", "representante"));
    const rawObs     = str(col(row, "observacao", "obs", "observation", "descricao", "nota", "notas"));
    const rawHora    = str(col(row, "hora", "horario", "time", "hora_visita"));

    // ── Campos CRM PedidoOk ───────────────────────────────────────────────────
    // "ID" = pedidookAnotacaoId (chave de dedup)
    // "Anotação" = anotacao | "Pedido" = numeroPedido
    // "Finalizada em" = finalizadaEm | "Motivo sem sucesso" = motivoSemSucesso
    const rawAnotacaoId   = str(col(row, "id", "pedidook_anotacao_id", "anotacao_id"));
    const rawAnotacao     = str(col(row, "anotacao", "anotação"));
    const rawNumeroPedido = str(col(row, "pedido", "numero_pedido", "num_pedido", "numeropedido"));
    const rawFinalizadaEm = col(row, "finalizada em", "finalizada_em", "data_finalizacao", "data finalizacao");
    const rawMotivoSS     = str(col(row, "motivo sem sucesso", "motivo_sem_sucesso", "motivosemsucesso", "motivo"));

    // Converte "Finalizada em" para Date
    let finalizadaEmDate: Date | null = null;
    if (rawFinalizadaEm != null && rawFinalizadaEm !== "") {
      if (rawFinalizadaEm instanceof Date) {
        finalizadaEmDate = rawFinalizadaEm;
      } else {
        const ds = parseData(rawFinalizadaEm);
        if (ds) finalizadaEmDate = new Date(`${ds}T00:00:00`);
      }
    }

    // ── Dedup por pedidookAnotacaoId ─────────────────────────────────────────
    // Se a planilha veio do PedidoOk e tem ID, atualiza o registro existente
    // em vez de inserir duplicata.
    if (rawAnotacaoId) {
      const [existing] = await db
        .select({ id: visitasTable.id })
        .from(visitasTable)
        .where(eq(visitasTable.pedidookAnotacaoId, rawAnotacaoId))
        .limit(1);

      if (existing) {
        try {
          await db.update(visitasTable).set({
            clienteId,
            clienteNome,
            data: dataStr,
            hora: rawHora,
            tipo: normalizarTipo(rawTipo),
            status: normalizarStatus(rawStatus),
            vendedor: rawVendedor,
            observacao: rawObs,
            anotacao: rawAnotacao,
            numeroPedido: rawNumeroPedido,
            finalizadaEm: finalizadaEmDate,
            motivoSemSucesso: rawMotivoSS,
            importadoEm: new Date(),
            importadoPlanilha: nomeArquivo ?? null,
          }).where(eq(visitasTable.id, existing.id));
          inseridos++;
        } catch (e) {
          erros++;
          const msg = e instanceof Error ? e.message : String(e);
          detalhesErros.push({ linha: linhaNum, erro: msg });
          logger.error({ err: e }, "Erro ao atualizar visita da planilha");
        }
        continue;
      }
    }

    // ── Dedup por (clienteId + data + tipo) para linhas sem ID ───────────────
    // Evita duplicatas ao reimportar planilhas manuais ou sem coluna ID.
    const tipoNorm = normalizarTipo(rawTipo);
    if (!rawAnotacaoId) {
      const [dup] = await db
        .select({ id: visitasTable.id })
        .from(visitasTable)
        .where(and(
          eq(visitasTable.clienteId, clienteId),
          eq(visitasTable.data, dataStr),
          eq(visitasTable.tipo, tipoNorm),
        ))
        .limit(1);

      if (dup) {
        // Atualiza em vez de duplicar
        try {
          await db.update(visitasTable).set({
            clienteNome,
            hora: rawHora,
            status: normalizarStatus(rawStatus),
            vendedor: rawVendedor,
            observacao: rawObs,
            anotacao: rawAnotacao,
            numeroPedido: rawNumeroPedido,
            finalizadaEm: finalizadaEmDate,
            motivoSemSucesso: rawMotivoSS,
            importadoEm: new Date(),
            importadoPlanilha: nomeArquivo ?? null,
          }).where(eq(visitasTable.id, dup.id));
          inseridos++;
        } catch (e) {
          erros++;
          const msg = e instanceof Error ? e.message : String(e);
          detalhesErros.push({ linha: linhaNum, erro: msg });
          logger.error({ err: e }, "Erro ao atualizar visita (dedup data+tipo)");
        }
        continue;
      }
    }

    try {
      await db.insert(visitasTable).values({
        clienteId,
        clienteNome,
        data: dataStr,
        hora: rawHora,
        tipo: tipoNorm,
        status: normalizarStatus(rawStatus),
        vendedor: rawVendedor,
        observacao: rawObs,
        pedidookAnotacaoId: rawAnotacaoId,
        anotacao: rawAnotacao,
        numeroPedido: rawNumeroPedido,
        finalizadaEm: finalizadaEmDate,
        motivoSemSucesso: rawMotivoSS,
        importadoEm: new Date(),
        importadoPlanilha: nomeArquivo ?? null,
      });
      inseridos++;
    } catch (e) {
      erros++;
      const msg = e instanceof Error ? e.message : String(e);
      detalhesErros.push({ linha: linhaNum, erro: msg });
      logger.error({ err: e }, "Erro ao inserir visita da planilha");
    }
  }

  res.json({
    inseridos,
    ignorados,
    erros,
    linhasProcessadas: rows.length,
    detalhesErros: detalhesErros.slice(0, 50),
  });
});

router.get("/visitas/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ erro: "ID inválido" }); return; }

  try {
    const [visita] = await db.select().from(visitasTable).where(eq(visitasTable.id, id)).limit(1);
    if (!visita) { res.status(404).json({ erro: "Visita não encontrada" }); return; }
    res.json(visita);
  } catch (e) {
    logger.error({ err: e }, "Erro ao buscar visita");
    res.status(500).json({ erro: "Erro ao buscar visita" });
  }
});

router.patch("/visitas/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ erro: "ID inválido" }); return; }

  const { data, hora, tipo, status, vendedor, observacao, numeroPedido, anotacao, finalizadaEm, motivoSemSucesso } = req.body;
  const updates: Partial<{
    data: string;
    hora: string | null;
    tipo: "visita" | "ligacao" | "email" | "reuniao" | "whatsapp" | "outro";
    status: "pendente" | "realizado" | "cancelado";
    vendedor: string | null;
    observacao: string | null;
    numeroPedido: string | null;
    anotacao: string | null;
    finalizadaEm: Date | null;
    motivoSemSucesso: string | null;
  }> = {};

  if (data !== undefined) {
    const d = parseData(data);
    if (!d) { res.status(400).json({ erro: "Formato de data inválido" }); return; }
    updates.data = d;
  }
  if (hora !== undefined) updates.hora = str(hora);
  if (tipo !== undefined && TIPOS_VALIDOS.includes(tipo)) updates.tipo = tipo;
  if (status !== undefined && STATUS_VALIDOS.includes(status)) updates.status = status;
  if (vendedor !== undefined) updates.vendedor = str(vendedor);
  if (observacao !== undefined) updates.observacao = str(observacao);
  if (numeroPedido !== undefined) updates.numeroPedido = str(numeroPedido);
  if (anotacao !== undefined) updates.anotacao = str(anotacao);
  if (finalizadaEm !== undefined) updates.finalizadaEm = finalizadaEm ? new Date(finalizadaEm) : null;
  if (motivoSemSucesso !== undefined) updates.motivoSemSucesso = str(motivoSemSucesso);

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ erro: "Nenhum campo válido para atualizar" });
    return;
  }

  try {
    const [updated] = await db
      .update(visitasTable)
      .set(updates)
      .where(eq(visitasTable.id, id))
      .returning();

    if (!updated) { res.status(404).json({ erro: "Visita não encontrada" }); return; }
    res.json(updated);
  } catch (e) {
    logger.error({ err: e }, "Erro ao atualizar visita");
    res.status(500).json({ erro: "Erro ao atualizar visita" });
  }
});

router.delete("/visitas/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ erro: "ID inválido" }); return; }

  try {
    const [deleted] = await db.delete(visitasTable).where(eq(visitasTable.id, id)).returning();
    if (!deleted) { res.status(404).json({ erro: "Visita não encontrada" }); return; }
    res.json({ ok: true });
  } catch (e) {
    logger.error({ err: e }, "Erro ao excluir visita");
    res.status(500).json({ erro: "Erro ao excluir visita" });
  }
});

export default router;
