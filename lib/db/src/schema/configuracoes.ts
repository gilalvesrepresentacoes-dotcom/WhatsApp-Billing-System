import { pgTable, text, serial, timestamp, boolean, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const configuracoesTable = pgTable("configuracoes", {
  id: serial("id").primaryKey(),
  nomeEmpresa: text("nome_empresa").notNull().default("Minha Empresa Ltda"),
  whatsappApiUrl: text("whatsapp_api_url"),
  whatsappToken: text("whatsapp_token"),
  numeroWhatsapp: text("numero_whatsapp"),
  horarioEnvio1: text("horario_envio1").notNull().default("09:00"),
  horarioEnvio2: text("horario_envio2").notNull().default("18:00"),
  ativo: boolean("ativo").notNull().default(true),
  templateCondicaoPagamento: text("template_condicao_pagamento"),
  templateAvisoVencimento: text("template_aviso_vencimento"),
  templatePreventiva: text("template_preventiva"),
  templateDiaVencimento: text("template_dia_vencimento"),
  templateAtrasoCurto: text("template_atraso_curto"),
  templateNegociacao: text("template_negociacao"),
  templateFormal: text("template_formal"),
  backupAtivo: boolean("backup_ativo").notNull().default(true),
  backupHorario: text("backup_horario").notNull().default("06:00"),
  backupRetencaoDias: integer("backup_retencao_dias").notNull().default(30),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertConfiguracaoSchema = createInsertSchema(configuracoesTable).omit({ id: true, updatedAt: true });
export type InsertConfiguracao = z.infer<typeof insertConfiguracaoSchema>;
export type Configuracao = typeof configuracoesTable.$inferSelect;
