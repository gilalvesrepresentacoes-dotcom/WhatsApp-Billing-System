import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { faturasTable } from "./faturas";

export const enviosTable = pgTable("envios", {
  id: serial("id").primaryKey(),
  faturaId: integer("fatura_id").references(() => faturasTable.id, { onDelete: "cascade" }),
  clienteNome: text("cliente_nome").notNull(),
  telefone: text("telefone").notNull(),
  tipoMensagem: text("tipo_mensagem", {
    enum: ["condicao_pagamento", "preventiva", "dia_vencimento", "atraso_curto", "negociacao", "formal", "aviso_vencimento", "pix", "agrupada"],
  }).notNull(),
  mensagem: text("mensagem"),
  status: text("status", { enum: ["enviado", "simulado", "erro"] }).notNull().default("simulado"),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

export const insertEnvioSchema = createInsertSchema(enviosTable).omit({ id: true, criadoEm: true });
export type InsertEnvio = z.infer<typeof insertEnvioSchema>;
export type Envio = typeof enviosTable.$inferSelect;
