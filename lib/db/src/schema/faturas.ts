import { pgTable, text, serial, timestamp, numeric, integer, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { clientesTable } from "./clientes";

export const faturasTable = pgTable("faturas", {
  id: serial("id").primaryKey(),
  clienteId: integer("cliente_id").notNull().references(() => clientesTable.id, { onDelete: "cascade" }),
  descricao: text("descricao"),
  valor: numeric("valor", { precision: 12, scale: 2 }).notNull(),
  vencimento: date("vencimento").notNull(),
  emissao: date("emissao"),
  status: text("status", { enum: ["pendente", "atrasado", "pago"] }).notNull().default("pendente"),
  dataPagamento: timestamp("data_pagamento", { withTimezone: true }),
  linkPagamento: text("link_pagamento"),
  numeroNfe: text("numero_nfe"),
  numeroPedido: text("numero_pedido"),
  vendedor: text("vendedor"),
  observacao: text("observacao"),
  multaR: numeric("multa_r", { precision: 10, scale: 2 }),
  jurosR: numeric("juros_r", { precision: 10, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertFaturaSchema = createInsertSchema(faturasTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertFatura = z.infer<typeof insertFaturaSchema>;
export type Fatura = typeof faturasTable.$inferSelect;
