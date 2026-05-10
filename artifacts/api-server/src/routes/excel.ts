import { Router } from "express";
import * as XLSX from "xlsx";
import { db, clientesTable, faturasTable } from "@workspace/db";
import { ImportarExcelBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logger";

const router = Router();

function limparTelefone(telefone: string): string {
  const numeros = telefone.replace(/\D/g, "");
  if (numeros.length === 10 || numeros.length === 11) return `55${numeros}`;
  if ((numeros.length === 12 || numeros.length === 13) && numeros.startsWith("55")) return numeros;
  return numeros;
}

function converterFloat(valor: unknown): number {
  if (valor == null) return 0;
  if (typeof valor === "number") return valor;
  if (typeof valor === "string") {
    const clean = valor.replace(/R\$\s*/g, "").replace(/\./g, "").replace(",", ".").trim();
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function parseData(valor: unknown): string | null {
  if (valor == null || valor === "") return null;
  if (typeof valor === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
    const partes = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (partes) return `${partes[3]}-${partes[2]}-${partes[1]}`;
    return null;
  }
  if (typeof valor === "number") {
    // Excel serial date
    const d = new Date(Math.round((valor - 25569) * 86400 * 1000));
    return d.toISOString().split("T")[0];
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

        const valor = converterFloat(row["Valor R$"] ?? row["Valor"]);

        // Find or create cliente
        let clienteId: number;

        if (codigoExterno) {
          const existing = await db
            .select()
            .from(clientesTable)
            .where(eq(clientesTable.codigoExterno, codigoExterno));

          if (existing.length > 0) {
            clienteId = existing[0].id;
          } else {
            const [c] = await db.insert(clientesTable).values({
              codigoExterno,
              nome,
              telefone,
              cnpj: str(row["CNPJ cliente"]),
              logradouro: str(row["Logradouro"]),
              numero: str(row["Número"]),
              bairro: str(row["Bairro"]),
              cidade: str(row["Cidade"]),
              estado: str(row["Estado"]),
              cep: str(row["CEP"]),
              consentimento: true,
            }).returning();
            clienteId = c.id;
          }
        } else {
          const [c] = await db.insert(clientesTable).values({
            nome,
            telefone,
            cnpj: str(row["CNPJ cliente"]),
            cidade: str(row["Cidade"]),
            consentimento: true,
          }).returning();
          clienteId = c.id;
        }

        const emissao = parseData(row["Emissão"] ?? row["Emissao"]);
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const venc = new Date(vencimento + "T00:00:00");
        const dataPagamento = parseData(row["Data pagamento"]);
        const status = dataPagamento ? "pago" : venc.getTime() < hoje.getTime() ? "atrasado" : "pendente";

        await db.insert(faturasTable).values({
          clienteId,
          descricao: str(row["Referente"]) ?? "Fatura",
          valor: String(valor),
          vencimento,
          emissao: emissao ?? undefined,
          status,
          dataPagamento: dataPagamento ? new Date(dataPagamento + "T00:00:00") : undefined,
          numeroNfe: str(row["Número da NF-e"]),
          numeroPedido: str(row["Número do pedido"]),
          vendedor: str(row["Vendedor"]),
          observacao: str(row["Observação"]),
          multaR: row["Multa R$"] != null ? String(converterFloat(row["Multa R$"])) : null,
          jurosR: row["Juros R$"] != null ? String(converterFloat(row["Juros R$"])) : null,
        });

        importados++;
      } catch (e) {
        logger.error({ err: e }, `Erro na linha ${idx}`);
        erros.push(`Linha ${idx}: Erro ao processar - ${String(e)}`);
      }
    }

    const [{ count: totalClientes }] = await db
      .select({ count: clientesTable.id })
      .from(clientesTable);
    const [{ count: totalFaturas }] = await db
      .select({ count: faturasTable.id })
      .from(faturasTable);

    res.json({
      importados,
      erros,
      totalClientes: typeof totalClientes === "number" ? totalClientes : 0,
      totalFaturas: typeof totalFaturas === "number" ? totalFaturas : 0,
      nomeArquivo: nomeArquivo ?? null,
    });
  } catch (e) {
    logger.error({ err: e }, "Erro ao importar Excel");
    res.status(500).json({ error: `Erro ao processar arquivo: ${String(e)}` });
  }
});

export default router;
