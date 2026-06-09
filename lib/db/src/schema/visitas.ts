import { pgTable, text, serial, timestamp, integer, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { clientesTable } from "./clientes";

export const visitasTable = pgTable("visitas", {
  id: serial("id").primaryKey(),

  clienteId: integer("cliente_id").notNull().references(() => clientesTable.id, { onDelete: "cascade" }),
  clienteNome: text("cliente_nome").notNull(),

  data: date("data").notNull(),
  hora: text("hora"),

  tipo: text("tipo", {
    enum: ["visita", "ligacao", "email", "reuniao", "whatsapp", "outro"],
  }).notNull().default("visita"),

  status: text("status", {
    enum: ["pendente", "realizado", "cancelado"],
  }).notNull().default("pendente"),

  vendedor: text("vendedor"),
  observacao: text("observacao"),

  // Campos do CRM PedidoOk
  pedidookAnotacaoId: text("pedidook_anotacao_id"),
  numeroPedido: text("numero_pedido"),
  anotacao: text("anotacao"),
  finalizadaEm: timestamp("finalizada_em", { withTimezone: true }),
  motivoSemSucesso: text("motivo_sem_sucesso"),

  importadoEm: timestamp("importado_em", { withTimezone: true }),
  importadoPlanilha: text("importado_planilha"),

  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertVisitaSchema = createInsertSchema(visitasTable).omit({ id: true, criadoEm: true, atualizadoEm: true });
export type InsertVisita = z.infer<typeof insertVisitaSchema>;
export type Visita = typeof visitasTable.$inferSelect;
