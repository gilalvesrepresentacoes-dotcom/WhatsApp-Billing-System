import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const backupsTable = pgTable("backups", {
  id: serial("id").primaryKey(),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  tipo: text("tipo", { enum: ["manual", "automatico", "agendado"] }).notNull().default("manual"),
  totalClientes: integer("total_clientes").notNull().default(0),
  totalFaturas: integer("total_faturas").notNull().default(0),
  totalHistorico: integer("total_historico").notNull().default(0),
  tamanhoBytes: integer("tamanho_bytes").notNull().default(0),
  dados: text("dados").notNull(),
});

export const insertBackupSchema = createInsertSchema(backupsTable).omit({ id: true, criadoEm: true });
export type InsertBackup = z.infer<typeof insertBackupSchema>;
export type Backup = typeof backupsTable.$inferSelect;
