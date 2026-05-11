import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";
import { usuariosTable } from "./usuarios";

export const sessoesTable = pgTable("sessoes", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usuariosTable.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role").notNull(),
  nome: text("nome").notNull(),
  expiry: timestamp("expiry", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Sessao = typeof sessoesTable.$inferSelect;
