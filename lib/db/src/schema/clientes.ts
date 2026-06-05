import { pgTable, text, serial, timestamp, boolean, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const clientesTable = pgTable("clientes", {
  id: serial("id").primaryKey(),

  codigoExterno: text("codigo_externo"),
  pedidookClienteId: text("pedidook_cliente_id").unique(),
  pedidookExcluido: boolean("pedidook_excluido").default(false),
  pedidookUltimaAlteracao: timestamp("pedidook_ultima_alteracao", { withTimezone: true }),

  nome: text("nome").notNull(),
  fantasia: text("fantasia"),
  cnpj: text("cnpj"),
  documento: text("documento"),
  ieRg: text("ie_rg"),

  telefone: text("telefone").notNull(),
  email: text("email"),
  emailXmlNfe: text("email_xml_nfe"),

  logradouro: text("logradouro"),
  numero: text("numero"),
  complemento: text("complemento"),
  bairro: text("bairro"),
  cidade: text("cidade"),
  estado: text("estado"),
  cep: text("cep"),

  logradouroCobranca: text("logradouro_cobranca"),
  numeroCobranca: text("numero_cobranca"),
  complementoCobranca: text("complemento_cobranca"),
  bairroCobranca: text("bairro_cobranca"),
  cidadeCobranca: text("cidade_cobranca"),
  estadoCobranca: text("estado_cobranca"),
  cepCobranca: text("cep_cobranca"),

  logradouroEntrega: text("logradouro_entrega"),
  numeroEntrega: text("numero_entrega"),
  complementoEntrega: text("complemento_entrega"),
  bairroEntrega: text("bairro_entrega"),
  cidadeEntrega: text("cidade_entrega"),
  estadoEntrega: text("estado_entrega"),
  cepEntrega: text("cep_entrega"),

  pontoReferencia: text("ponto_referencia"),
  latitude: text("latitude"),
  longitude: text("longitude"),
  segmento: text("segmento"),
  atendimento: text("atendimento"),
  observacao: text("observacao"),
  categoria: text("categoria").default("Regular"),
  limiteCredito: numeric("limite_credito", { precision: 14, scale: 2 }),

  consumidorFinal: boolean("consumidor_final").default(false),
  produtorRural: boolean("produtor_rural").default(false),
  contribuinte: text("contribuinte"),
  regimeTributario: text("regime_tributario"),
  inscricaoMunicipal: text("inscricao_municipal"),
  inscricaoSuframa: text("inscricao_suframa"),

  contatosJson: text("contatos_json"),
  referenciasBancariasJson: text("referencias_bancarias_json"),
  referenciasComerciais: text("referencias_comerciais"),

  lojaAcessoHabilitado: boolean("loja_acesso_habilitado").notNull().default(false),
  lojaSenha: text("loja_senha"),
  lojaAcessoHabilitadoEm: timestamp("loja_acesso_habilitado_em", { withTimezone: true }),

  consentimento: boolean("consentimento").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertClienteSchema = createInsertSchema(clientesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertCliente = z.infer<typeof insertClienteSchema>;
export type Cliente = typeof clientesTable.$inferSelect;
