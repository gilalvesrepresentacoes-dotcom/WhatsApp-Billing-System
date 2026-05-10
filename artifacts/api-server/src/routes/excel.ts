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
  if (typeof valor === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
    const partes = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (partes) return `${partes[3]}-${partes[2]}-${partes[1]}`;
    return null;
  }
  if (typeof valor === "number") {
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
