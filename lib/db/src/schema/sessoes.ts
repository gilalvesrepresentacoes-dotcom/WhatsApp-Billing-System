import { pgTable, text, integer, timestamp, boolean } from "drizzle-orm/pg-core";
import { usuariosTable } from "./usuarios";

export const sessoesTable = pgTable("sessoes", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usuariosTable.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role").notNull(),
  podeExcluir: boolean("pode_excluir").notNull().default(false),
  nome: text("nome").notNull(),
  expiry: timestamp("expiry", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Sessao = typeof sessoesTable.$inferSelect;
