import { pgTable, serial, timestamp, text, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const importacoesTable = pgTable("importacoes", {
  id: serial("id").primaryKey(),
  nomeArquivo: text("nome_arquivo"),
  emissaoInicial: text("emissao_inicial"),
  emissaoFinal: text("emissao_final"),
  totalFaturas: integer("total_faturas").notNull().default(0),
  totalErros: integer("total_erros").notNull().default(0),
  dataImportacao: timestamp("data_importacao", { withTimezone: true }).notNull().defaultNow(),
});

export const insertImportacaoSchema = createInsertSchema(importacoesTable).omit({ id: true, dataImportacao: true });
export type InsertImportacao = z.infer<typeof insertImportacaoSchema>;
export type Importacao = typeof importacoesTable.$inferSelect;
