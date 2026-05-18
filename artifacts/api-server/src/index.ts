import app from "./app";
import { logger } from "./lib/logger";
import { db, configuracoesTable, backupsTable, usuariosTable, enviosTable, historicoMensagensTable } from "@workspace/db";
import { desc, count } from "drizzle-orm";
import { criarBackupInterno } from "./routes/backups";
import { executarSync } from "./routes/pedidook";
import { isPedidookConfigured } from "./services/pedidook";
import bcrypt from "bcryptjs";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Bootstrap: se não houver usuários, cria o admin padrão
  try {
    const [existente] = await db.select().from(usuariosTable).limit(1);
    if (!existente) {
      const hash = await bcrypt.hash("admin123", 10);
      await db.insert(usuariosTable).values({
        email: "admin@cobrawhats.com",
        nome: "Administrador",
        senhaHash: hash,
        role: "admin",
        ativo: true,
      });
      logger.info("Usuário admin padrão criado: admin@cobrawhats.com / admin123");
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro ao criar usuário admin padrão");
  }

  // Migração de dados: inserir envios e historico_mensagens do desenvolvimento
  try {
    const [{ total }] = await db.select({ total: count() }).from(enviosTable);
    if (total <= 2) {
      const enviosSeed = [
        { faturaId: 153, clienteNome: "Iara Pereira Gonçalves", telefone: "5538991590295", tipoMensagem: "dia_vencimento" as const, mensagem: "HOJE E O DIA DO VENCIMENTO\n\nIara Pereira Gonçalves, sua fatura Parcela 2/3 (65 dias) de R$ 537,09 vence HOJE!\n\nPague agora:\nhttps://pagamento.cobrawhats.com/pay/153\n\nAgradecemos pela preferencia!\n\n---\nGA Rep Sabbath Profissional Moc", status: "simulado" as const },
        { faturaId: 124, clienteNome: "Jessica Polyana Silva Ramos", telefone: "5538991203459", tipoMensagem: "formal" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nJessica Polyana Silva Ramos\n\nSua compra pedido Nº *1977* parcela ** com vencimento em *16/04/2026* no Valor de *R$ 879,60* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*", status: "simulado" as const },
        { faturaId: 124, clienteNome: "Jessica Polyana Silva Ramos", telefone: "5538991203459", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nJessica Polyana Silva Ramos\n\nSua compra pedido Nº *1977* parcela ** com vencimento em *16/04/2026* no Valor de *R$ 879,60* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*", status: "simulado" as const },
        { faturaId: 120, clienteNome: "CLAUDIA PARDINHO SOARES SANTOS 05277304673", telefone: "553899066646", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nCLAUDIA PARDINHO SOARES SANTOS 05277304673\n\nSua compra pedido Nº *2009* parcela *1/1* com vencimento em *07/04/2026* no Valor de *R$ 158,00* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*\nhttps://pix-code-link.base44.app/Pix?id=zh1f3oobmmtklajb", status: "simulado" as const },
        { faturaId: 122, clienteNome: "ALINE CRISTIANE DIAS SANTIAGO", telefone: "5538984081474", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nALINE CRISTIANE DIAS SANTIAGO\n\nSua compra pedido Nº *1973* parcela *1/1* com vencimento em *11/04/2026* no Valor de *R$ 375,00* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*\nhttps://invoice.infinitepay.io/gasabbathprofissionalmoc/5GahHZJbkc/", status: "simulado" as const },
        { faturaId: 123, clienteNome: "JOSIANE PEREIRA SOARES RIBEIRO DE CARVALHO 0657102", telefone: "5538991415391", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nJOSIANE PEREIRA SOARES RIBEIRO DE CARVALHO 0657102\n\nSua compra pedido Nº *1992* parcela *3/3* com vencimento em *12/04/2026* no Valor de *R$ 375,00* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*\nhttps://invoice.infinitepay.io/gasabbathprofissionalmoc/z0XajYRX1r/", status: "simulado" as const },
        { faturaId: 132, clienteNome: "Mariana Soares De Oliveira", telefone: "5538992081077", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nMariana Soares De Oliveira\n\nSua compra pedido Nº *2032* parcela *1/1* com vencimento em *22/04/2026* no Valor de *R$ 199,97* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*\nhttps://pix-code-link.base44.app/Pix?id=jwumq7hwmnnuagfj", status: "simulado" as const },
        { faturaId: 133, clienteNome: "Antonia Jaqueline Veloso de Araujo", telefone: "5538998334502", tipoMensagem: "atraso_curto" as const, mensagem: "-- *PARCELA EM ATRASO* --\n\nOlá\nAntonia Jaqueline Veloso de Araujo\n\nSua compra pedido Nº *2030* parcela *1/1* com vencimento em *23/04/2026* no Valor de *R$ 646,94* está em *atraso*.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\n*Checkout Pagamento* 👇 *Pix Toque Copie*\nhttps://invoice.infinitepay.io/gasabbathprofissionalmoc/VBP9nPoc4V/", status: "simulado" as const },
      ];
      await db.insert(enviosTable).values(enviosSeed);
      logger.info({ count: enviosSeed.length }, "Migração: envios inseridos");
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro na migração de envios");
  }

  try {
    const [{ total }] = await db.select({ total: count() }).from(historicoMensagensTable);
    if (total === 0) {
      const histSeed = [
        { clienteId: 6, faturaId: 11, clienteNome: "DEILSON LUCAS CARDOSO SIMOES 12074223633", tipoMensagem: "formal" as const, mensagem: "COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) DEILSON LUCAS CARDOSO SIMOES 12074223633,\n\nSua divida referente a Parcela 1/1 (21 dias) no valor original de R$ 69,00 esta ha 546 dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: R$ 79,35\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\nGA Rep Sabbath Profissional Moc - Recuperacao de Credito" },
        { clienteId: 6, faturaId: 11, clienteNome: "DEILSON LUCAS CARDOSO SIMOES 12074223633", tipoMensagem: "formal" as const, mensagem: "COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) DEILSON LUCAS CARDOSO SIMOES 12074223633,\n\nSua divida referente a Parcela 1/1 (21 dias) no valor original de R$ 69,00 esta ha 546 dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: R$ 79,35\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\nGA Rep Sabbath Profissional Moc - Recuperacao de Credito" },
        { clienteId: 7, faturaId: 12, clienteNome: "JOYCE COSTA FERREIRA", tipoMensagem: "formal" as const, mensagem: "COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) JOYCE COSTA FERREIRA,\n\nSua divida referente a Parcela 1/1 (20 dias) no valor original de R$ 165,00 esta ha 425 dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: R$ 189,75\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\nGA Rep Sabbath Profissional Moc - Recuperacao de Credito" },
        { clienteId: 76, faturaId: 153, clienteNome: "Iara Pereira Gonçalves", tipoMensagem: "atraso_curto" as const, mensagem: "*FATURA EM ATRASO*\n\nIara Pereira Gonçalves, identificamos que sua fatura Parcela 2/3 (65 dias) de *R$ 537,09* esta ha 2 dia(s) em atraso.\n\nRegularize agora:\n\n*Checkout de Pagamentos👇Pix toque copie.*\nhttps://pix-code-link.base44.app/Pix?id=ktckzjo8mmtcrrph\n\n*Gil Alves | Sabbath Profissional*" },
      ];
      await db.insert(historicoMensagensTable).values(histSeed);
      logger.info({ count: histSeed.length }, "Migração: historico_mensagens inserido");
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro na migração de historico_mensagens");
  }
});

// Polling automático PedidoOk: sync incremental a cada 15 minutos
const PEDIDOOK_POLL_INTERVAL = 15 * 60 * 1000;
let pedidookPolling = false;

setInterval(async () => {
  if (!isPedidookConfigured()) return;
  if (pedidookPolling) return;
  pedidookPolling = true;
  try {
    const [config] = await db.select({ ultimaSync: configuracoesTable.pedidookUltimaSincronizacao }).from(configuracoesTable).limit(1);
    const alteradoApos = config?.ultimaSync?.toISOString();
    const resultado = await executarSync(alteradoApos);
    if (resultado.clientesSincronizados > 0 || resultado.faturasSincronizadas > 0) {
      logger.info(resultado, "pedidook polling incremental: alterações encontradas");
    }
  } catch (e) {
    logger.warn({ err: e }, "pedidook polling incremental falhou");
  } finally {
    pedidookPolling = false;
  }
}, PEDIDOOK_POLL_INTERVAL);

// Scheduled backup: check every minute if it's time to create a backup
setInterval(async () => {
  try {
    const [config] = await db.select().from(configuracoesTable).limit(1);
    if (!config?.backupAtivo || !config.backupHorario) return;

    const now = new Date();
    const [hh, mm] = config.backupHorario.split(":").map(Number);
    if (now.getHours() !== hh || now.getMinutes() !== mm) return;

    // Check if a scheduled backup already happened in the last 2 minutes
    const recentes = await db
      .select({ criadoEm: backupsTable.criadoEm })
      .from(backupsTable)
      .orderBy(desc(backupsTable.criadoEm))
      .limit(1);

    if (recentes.length > 0) {
      const diff = now.getTime() - recentes[0].criadoEm.getTime();
      if (diff < 2 * 60 * 1000) return;
    }

    await criarBackupInterno("agendado");
    logger.info({ horario: config.backupHorario }, "Backup agendado executado");
  } catch (e) {
    logger.warn({ err: e }, "Erro no backup agendado");
  }
}, 60 * 1000);
