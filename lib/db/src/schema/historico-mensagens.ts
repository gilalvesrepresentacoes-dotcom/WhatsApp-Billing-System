import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { clientesTable } from "./clientes";
import { faturasTable } from "./faturas";

export const historicoMensagensTable = pgTable("historico_mensagens", {
  id: serial("id").primaryKey(),
  clienteId: integer("cliente_id").notNull().references(() => clientesTable.id, { onDelete: "cascade" }),
  faturaId: integer("fatura_id").references(() => faturasTable.id, { onDelete: "set null" }),
  clienteNome: text("cliente_nome").notNull(),
  tipoMensagem: text("tipo_mensagem", {
    enum: ["condicao_pagamento", "preventiva", "dia_vencimento", "atraso_curto", "negociacao", "formal", "aviso_vencimento", "pix", "agrupada"],
  }).notNull(),
  mensagem: text("mensagem").notNull(),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

export const insertHistoricoMensagemSchema = createInsertSchema(historicoMensagensTable).omit({ id: true, criadoEm: true });
export type InsertHistoricoMensagem = z.infer<typeof insertHistoricoMensagemSchema>;
export type HistoricoMensagem = typeof historicoMensagensTable.$inferSelect;
