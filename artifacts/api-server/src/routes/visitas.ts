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
  const s = String(raw ?? "").toLowerCase().trim();
  if (s.includes("ligac") || s === "call" || s === "telefone" || s === "fone") return "ligacao";
  if (s.includes("email") || s === "e-mail" || s === "correio") return "email";
  if (s.includes("reuni") || s === "meeting") return "reuniao";
  if (s.includes("whatsapp") || s === "wpp" || s === "zap") return "whatsapp";
  if (s.includes("visita") || s === "visit") return "visita";
  if (TIPOS_VALIDOS.includes(s as VisitaTipo)) return s as VisitaTipo;
  return "outro";
}

function normalizarStatus(raw: unknown): VisitaStatus {
  const s = String(raw ?? "").toLowerCase().trim();
  if (s.includes("realiz") || s === "concluido" || s === "feito" || s === "done" || s === "ok" || s === "completed") return "realizado";
  if (s.includes("cancel") || s === "cancelada") return "cancelado";
  if (STATUS_VALIDOS.includes(s as VisitaStatus)) return s as VisitaStatus;
  return "pendente";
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

router.post("/visitas/importar", requireAuth, async (req, res): Promise<void> => {
  const { arquivo, nomeArquivo } = req.body;

  if (!arquivo) {
    res.status(400).json({ erro: "Campo 'arquivo' (base64) é obrigatório" });
    return;
  }

  const buffer = Buffer.from(arquivo, "base64");
  const rows = await workbookToRows(buffer, nomeArquivo ?? null);

  let inseridos = 0;
  let ignorados = 0;
  let erros = 0;
  const detalhesErros: { linha: number; erro: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const linhaNum = i + 2;

    const rawData =
      row["data"] ?? row["data_visita"] ?? row["date"] ?? row["data_atividade"] ?? row["dt_visita"];
    const dataStr = parseData(rawData);

    if (!dataStr) {
      erros++;
      detalhesErros.push({ linha: linhaNum, erro: `Data inválida ou ausente: "${rawData}"` });
      continue;
    }

    const rawCliente =
      str(row["cliente"] ?? row["cliente_nome"] ?? row["nome_cliente"] ?? row["client"] ?? row["nome"]);
    const rawClienteId =
      row["cliente_id"] ?? row["id_cliente"] ?? row["pedidook_cliente_id"] ?? row["cod_cliente"] ?? row["codigo_cliente"];

    let clienteId: number | null = null;
    let clienteNome = rawCliente ?? "";

    if (rawClienteId && !isNaN(Number(rawClienteId))) {
      clienteId = Number(rawClienteId);
      if (!clienteNome) {
        const cl = await db.select({ nome: clientesTable.nome }).from(clientesTable).where(eq(clientesTable.id, clienteId)).limit(1);
        clienteNome = cl[0]?.nome ?? String(clienteId);
      }
    } else if (clienteNome) {
      const cl = await db
        .select({ id: clientesTable.id, nome: clientesTable.nome })
        .from(clientesTable)
        .where(
          sql`unaccent(lower(${clientesTable.nome})) = unaccent(lower(${clienteNome}))`,
        )
        .limit(1);
      if (cl[0]) {
        clienteId = cl[0].id;
        clienteNome = cl[0].nome;
      }
    }

    if (!clienteId) {
      ignorados++;
      if (rawCliente || rawClienteId) {
        detalhesErros.push({
          linha: linhaNum,
          erro: `Cliente não encontrado: "${rawCliente ?? rawClienteId}" — visita ignorada`,
        });
      }
      continue;
    }

    const rawTipo = row["tipo"] ?? row["tipo_atividade"] ?? row["type"] ?? row["modalidade"];
    const rawStatus = row["status"] ?? row["situacao"] ?? row["state"];
    const rawVendedor = str(row["vendedor"] ?? row["vendedor_nome"] ?? row["rep"] ?? row["representante"]);
    const rawObs = str(row["observacao"] ?? row["obs"] ?? row["observation"] ?? row["descricao"] ?? row["nota"] ?? row["notas"]);
    const rawHora = str(row["hora"] ?? row["horario"] ?? row["time"] ?? row["hora_visita"]);

    try {
      await db.insert(visitasTable).values({
        clienteId,
        clienteNome,
        data: dataStr,
        hora: rawHora,
        tipo: normalizarTipo(rawTipo),
        status: normalizarStatus(rawStatus),
        vendedor: rawVendedor,
        observacao: rawObs,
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
