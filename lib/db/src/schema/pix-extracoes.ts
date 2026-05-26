import { pgTable, text, serial, timestamp, numeric, integer, date } from "drizzle-orm/pg-core";
import { clientesTable } from "./clientes";
import { faturasTable } from "./faturas";

export const pixExtracoesTable = pgTable("pix_extracoes", {
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  shortCode: text("short_code").unique(),
  clienteId: integer("cliente_id").references(() => clientesTable.id, { onDelete: "set null" }),
  faturaId: integer("fatura_id").references(() => faturasTable.id, { onDelete: "set null" }),
  clienteNome: text("cliente_nome"),
  cedente: text("cedente"),
  referente: text("referente"),
  valor: numeric("valor", { precision: 12, scale: 2 }),
  vencimento: date("vencimento"),
  parcela: integer("parcela"),
  parcelaTotal: integer("parcela_total"),
  pixCode: text("pix_code").notNull(),
  nossoNumero: text("nosso_numero"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PixExtracao = typeof pixExtracoesTable.$inferSelect;
