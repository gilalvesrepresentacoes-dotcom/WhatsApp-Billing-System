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
  templatePix: text("template_pix"),
  templatePixPersonalizado: boolean("template_pix_personalizado").notNull().default(false),
  templatePixCola: text("template_pix_cola"),
  templateCobrancaAgrupada: text("template_cobranca_agrupada"),
  backupAtivo: boolean("backup_ativo").notNull().default(true),
  backupHorario: text("backup_horario").notNull().default("06:00"),
  backupHorarios: text("backup_horarios"),
  backupRetencaoDias: integer("backup_retencao_dias").notNull().default(30),
  critPreventivaDe: integer("crit_preventiva_de").notNull().default(3),
  critPreventivaAte: integer("crit_preventiva_ate").notNull().default(5),
  critAtrasoCurtoDe: integer("crit_atraso_curto_de").notNull().default(1),
  critAtrasoCurtoAte: integer("crit_atraso_curto_ate").notNull().default(2),
  critNegociacaoDe: integer("crit_negociacao_de").notNull().default(5),
  critNegociacaoAte: integer("crit_negociacao_ate").notNull().default(7),
  critFormalMinimo: integer("crit_formal_minimo").notNull().default(15),
  coraAutoEmitir: boolean("cora_auto_emitir").notNull().default(false),
  coraAmbiente: text("cora_ambiente").notNull().default("producao"),
  pedidookUltimaSincronizacao: timestamp("pedidook_ultima_sincronizacao", { withTimezone: true }),
  infinitepayHandle: text("infinitepay_handle"),
  infinitepayAutoEmitir: boolean("infinitepay_auto_emitir").notNull().default(false),
  pedidookLojaUrl: text("pedidook_loja_url"),
  chavesPixConfig: text("chaves_pix_config"),
  cidadeEmpresa: text("cidade_empresa"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertConfiguracaoSchema = createInsertSchema(configuracoesTable).omit({ id: true, updatedAt: true });
export type InsertConfiguracao = z.infer<typeof insertConfiguracaoSchema>;
export type Configuracao = typeof configuracoesTable.$inferSelect;
