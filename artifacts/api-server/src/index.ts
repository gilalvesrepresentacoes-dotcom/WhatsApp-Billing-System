import app from "./app";
import { logger } from "./lib/logger";
import { db, configuracoesTable, backupsTable, usuariosTable, enviosTable, historicoMensagensTable, pixExtracoesTable } from "@workspace/db";
import { desc, count, sql } from "drizzle-orm";
import { criarBackupInterno } from "./routes/backups";
import { executarSync } from "./routes/pedidook";
import { isPedidookConfigured } from "./services/pedidook";
import { gerarInviteToken } from "./routes/auth";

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

  // Migração: adicionar colunas PIX e cidade_empresa (idempotente)
  try {
    await db.execute(sql`ALTER TABLE configuracoes ADD COLUMN IF NOT EXISTS chaves_pix_config text`);
    await db.execute(sql`ALTER TABLE configuracoes ADD COLUMN IF NOT EXISTS cidade_empresa text`);
    await db.execute(sql`ALTER TABLE faturas ADD COLUMN IF NOT EXISTS pix_cola_link text`);
    await db.execute(sql`ALTER TABLE configuracoes ADD COLUMN IF NOT EXISTS template_pix_cola text`);
    await db.execute(sql`ALTER TABLE faturas ADD COLUMN IF NOT EXISTS infinitepay_checkout_created_at timestamptz`);
    await db.execute(sql`ALTER TABLE faturas ADD COLUMN IF NOT EXISTS infinitepay_links_historico text`);
    logger.info("Migração: colunas PIX e histórico de checkouts InfinitePay verificadas");
  } catch (e) {
    logger.warn({ err: e }, "Erro na migração de colunas PIX");
  }

  // Bootstrap: se não houver usuários, cria o admin sem senha usando token de convite
  try {
    const [existente] = await db.select().from(usuariosTable).limit(1);
    if (!existente) {
      const { inviteToken, inviteTokenExpiry } = gerarInviteToken();
      await db.insert(usuariosTable).values({
        email: "admin@cobrawhats.com",
        nome: "Administrador",
        senhaHash: null,
        role: "admin",
        ativo: true,
        inviteToken,
        inviteTokenExpiry,
      });
      logger.warn(
        { email: "admin@cobrawhats.com", inviteToken },
        "Sistema iniciado sem usuários. Conta admin criada sem senha. Use o token de convite acima para definir a senha no primeiro acesso (válido por 72 horas).",
      );
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro ao criar usuário admin padrão");
  }

  // Deduplicação automática de clientes (idempotente — não faz nada se já limpo)
  try {
    const dupCheck = await db.execute<{ grupos: string }>(sql`
      SELECT COUNT(*) as grupos FROM (
        SELECT LOWER(TRIM(nome)) FROM clientes
        GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
      ) t
    `);
    const grupos = Number(dupCheck.rows[0]?.grupos ?? 0);
    if (grupos > 0) {
      logger.info({ grupos }, "Deduplicando clientes na inicialização...");

      await db.execute(sql`
        UPDATE faturas SET cliente_id = c.canonical_id
        FROM (
          SELECT cl.id, k.canonical_id
          FROM clientes cl
          JOIN (
            SELECT LOWER(TRIM(nome)) AS nome_key, MIN(id) AS canonical_id
            FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
          ) k ON LOWER(TRIM(cl.nome)) = k.nome_key AND cl.id != k.canonical_id
        ) c
        WHERE faturas.cliente_id = c.id
      `);

      await db.execute(sql`
        UPDATE visitas SET cliente_id = c.canonical_id
        FROM (
          SELECT cl.id, k.canonical_id
          FROM clientes cl
          JOIN (
            SELECT LOWER(TRIM(nome)) AS nome_key, MIN(id) AS canonical_id
            FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
          ) k ON LOWER(TRIM(cl.nome)) = k.nome_key AND cl.id != k.canonical_id
        ) c
        WHERE visitas.cliente_id = c.id
      `);

      const deleted = await db.execute<{ id: number }>(sql`
        DELETE FROM clientes
        WHERE id IN (
          SELECT cl.id FROM clientes cl
          JOIN (
            SELECT LOWER(TRIM(nome)) AS nome_key, MIN(id) AS canonical_id
            FROM clientes GROUP BY LOWER(TRIM(nome)) HAVING COUNT(*) > 1
          ) k ON LOWER(TRIM(cl.nome)) = k.nome_key AND cl.id != k.canonical_id
        )
        RETURNING id
      `);

      logger.info({ removidos: deleted.rows.length }, "Deduplicação de clientes concluída");
    }
  } catch (e) {
    logger.warn({ err: e }, "Erro na deduplicação automática de clientes");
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

  // Migração de dados: pix extraídos em dev → produção
  try {
    const pixSeed = [
      { token: "75035fa84e1b8c7a418c47dad506cf519f15ba2ecd273e2b", shortCode: "6af0816a", clienteId: 78, clienteNome: "Iolanda Denes Cassia Barbosa Xavier", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2087", valor: "39.36", vencimento: "2026-05-14", parcela: 1, parcelaTotal: 4, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/907388e886884da3a3ae22c2f51dd6705204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***63048DBC", createdAt: new Date("2026-05-15T17:44:09.060615+00:00") },
      { token: "870181fd198c09a176e7fba2c514ab79bbcbd8299652eb5f", shortCode: "957c6372", clienteId: 63, clienteNome: "Antonia Jaqueline Veloso De Araujo", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2030", valor: "646.94", vencimento: "2026-05-18", parcela: 1, parcelaTotal: 1, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/876858f1d77a40d382047a43a982b8c45204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***63044324", createdAt: new Date("2026-05-18T13:16:58.814234+00:00") },
      { token: "0c2725dfcdc3c69bc45ba82cbcc00510c1afd24a550beb1f", shortCode: "f8667639", clienteId: 78, clienteNome: "Iolanda Denes Cassia Barbosa Xavier", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2087", valor: "39.36", vencimento: "2026-05-18", parcela: 1, parcelaTotal: 4, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/39ab8e9d5a34469abeda3b19c443f59d5204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***6304E6F8", createdAt: new Date("2026-05-18T19:49:32.064561+00:00") },
      { token: "48b295b87c0b0487fc46dcf0ffab2c82f37e1c8ee9d57255", shortCode: "00001e13", clienteId: 78, clienteNome: "Iolanda Denes Cassia Barbosa Xavier", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2087", valor: "39.37", vencimento: "2026-05-25", parcela: 2, parcelaTotal: 4, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/bc217eb3e6ce48f9b247f008e35383365204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***63043610", createdAt: new Date("2026-05-18T20:02:30.58004+00:00") },
      { token: "c9789747cda88737166bba7e6acf0f127cbce3564fe8ffc0", shortCode: "40e6c7da", clienteId: 78, clienteNome: "Iolanda Denes Cassia Barbosa Xavier", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2087", valor: "39.37", vencimento: "2026-06-01", parcela: 3, parcelaTotal: 4, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/d7d9ca02b23543dea98601d02c0479cb5204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***630482D6", createdAt: new Date("2026-05-18T20:02:52.290386+00:00") },
      { token: "102bc628321e6d800c61007b349331f74941454318c98356", shortCode: "998bf397", clienteId: 78, clienteNome: "Iolanda Denes Cassia Barbosa Xavier", cedente: "Jackson Adriano Rodrigues Novais", referente: "Referente Ao Pedido 2087", valor: "39.37", vencimento: "2026-06-08", parcela: 4, parcelaTotal: 4, pixCode: "00020101021226810014br.gov.bcb.pix2559qrcode.cora.com.br/v1/cobv/f68adea2d3c54fab9d7475681b4c90365204000053039865802BR592564.829.793 JACKSON ADRIAN6013MONTES CLAROS62070503***63043828", createdAt: new Date("2026-05-18T20:03:13.197321+00:00") },
    ];
    await db.insert(pixExtracoesTable).values(pixSeed).onConflictDoNothing();
    logger.info({ count: pixSeed.length }, "Migração: pix_extracoes inseridos (ignorando duplicatas)");
  } catch (e) {
    logger.warn({ err: e }, "Erro na migração de pix_extracoes");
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

// Sync completo diário às 3h — garante que pedidos pagos/cancelados no PedidoOk
// sejam detectados mesmo que o incremental não os capture (pedidos antigos não
// aparecem no filtro alterado_apos).
const PEDIDOOK_FULL_SYNC_INTERVAL = 60 * 1000; // verificar a cada minuto
let ultimoFullSyncDia = -1;

setInterval(async () => {
  if (!isPedidookConfigured()) return;
  if (pedidookPolling) return;

  const agora = new Date();
  // Executa uma vez por dia às 3h da manhã (hora local do servidor)
  if (agora.getHours() !== 3 || agora.getDate() === ultimoFullSyncDia) return;

  ultimoFullSyncDia = agora.getDate();
  pedidookPolling = true;
  try {
    logger.info("Iniciando sync completo diário PedidoOk (3h)");
    const resultado = await executarSync(); // sem alteradoApos = sync completo
    logger.info(resultado, "sync completo diário PedidoOk concluído");
  } catch (e) {
    logger.warn({ err: e }, "sync completo diário PedidoOk falhou");
  } finally {
    pedidookPolling = false;
  }
}, PEDIDOOK_FULL_SYNC_INTERVAL);

// Scheduled backup: check every minute if it's time to create a backup.
// Supports multiple times via backupHorarios (JSON array); falls back to
// the legacy backupHorario single-time field for backward compatibility.
setInterval(async () => {
  try {
    const [config] = await db.select().from(configuracoesTable).limit(1);
    if (!config?.backupAtivo) return;

    // Build the list of scheduled times to check
    let horarios: string[] = [];
    if (config.backupHorarios) {
      try { horarios = JSON.parse(config.backupHorarios) as string[]; } catch { /* ignore */ }
    }
    if (horarios.length === 0 && config.backupHorario) {
      horarios = [config.backupHorario];
    }
    if (horarios.length === 0) return;

    const now = new Date();
    const hh = now.getHours();
    const mm = now.getMinutes();
    const match = horarios.some((h) => {
      const [hHour, hMin] = h.split(":").map(Number);
      return hHour === hh && hMin === mm;
    });
    if (!match) return;

    // Don't create more than one backup within the same 2-minute window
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
    logger.info({ horarios, hora: `${hh}:${String(mm).padStart(2, "0")}` }, "Backup agendado executado");
  } catch (e) {
    logger.warn({ err: e }, "Erro no backup agendado");
  }
}, 60 * 1000);
