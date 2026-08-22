import { Router } from "express";
import { randomBytes } from "crypto";
import QRCode from "qrcode";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { db, pixExtracoesTable, clientesTable, configuracoesTable, faturasTable } from "@workspace/db";
import { eq, desc, ilike, and, ne, isNotNull } from "drizzle-orm";
import { logger } from "../lib/logger";
import { requireAuth } from "../middleware";

const router = Router();

function getBaseUrl(): string {
  const domains = process.env["REPLIT_DOMAINS"] ?? "";
  const primaryDomain = domains.split(",")[0]?.trim();
  return primaryDomain
    ? `https://${primaryDomain}`
    : `http://localhost:${process.env["PORT"] ?? "8080"}`;
}

interface PixSalvarBody {
  pixCode: string;
  clienteNome?: string;
  cedente?: string;
  referente?: string;
  valor?: number;
  vencimento?: string;
  parcela?: number;
  parcelaTotal?: number;
  nossoNumero?: string;
}

interface PixVincularBody {
  clienteId?: number | null;
  faturaId?: number | null;
  nossoNumero?: string | null;
}

function gerarShortCode(): string {
  return randomBytes(4).toString("hex");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

const LOGO_FILENAMES = [
  "LOGO_GA_1780322268036.jpeg",
  "LOGO_GA_1778850205166.jpeg",
];
const LOGO_SEARCH_DIRS = [
  join(process.cwd(), "attached_assets"),
  join(process.cwd(), "..", "..", "attached_assets"),
  join(process.cwd(), "..", "attached_assets"),
];

function findLogoPath(): string | null {
  for (const dir of LOGO_SEARCH_DIRS) {
    for (const file of LOGO_FILENAMES) {
      const p = join(dir, file);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function getLogo(): string {
  const p = findLogoPath();
  if (!p) return "";
  try {
    const buffer = readFileSync(p);
    return `data:image/jpeg;base64,${buffer.toString("base64")}`;
  } catch {
    return "";
  }
}

const LOGO_DATA_URL = getLogo();

function fmtMoeda(v: string | null | undefined): string {
  if (v == null) return "";
  const n = parseFloat(v);
  return isNaN(n) ? "" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
}

function fmtData(d: string | null | undefined): string {
  if (!d) return "";
  const parts = d.split("-");
  if (parts.length !== 3) return d;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function fmtTelefone(tel: string): string {
  const t = tel.replace(/\D/g, "");
  if (t.length >= 12) return `(${t.slice(2, 4)}) ${t.slice(4, 9)}-${t.slice(9)}`;
  if (t.length >= 10) return `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}`;
  return t;
}

async function gerarPixHtml(
  row: typeof pixExtracoesTable.$inferSelect,
  config: { nomeEmpresa: string; numeroWhatsapp: string | null } | null,
  baseUrl: string,
): Promise<string> {
  const qrSvg = await QRCode.toString(row.pixCode, {
    type: "svg",
    margin: 2,
    width: 220,
    color: { dark: "#000000", light: "#ffffff" },
  });

  const nomeEmpresaRaw = config?.nomeEmpresa ?? "Sabbath Profissional Moc";
  const nomeEmpresa = escapeHtml(nomeEmpresaRaw);
  const wppNum = (config?.numeroWhatsapp ?? "5538999338918").replace(/\D/g, "");
  const wppFmt = escapeHtml(fmtTelefone(wppNum));
  const logoTag = LOGO_DATA_URL
    ? `<img src="${LOGO_DATA_URL}" alt="Logo" class="logo" />`
    : `<div class="logo-placeholder">${escapeHtml(nomeEmpresaRaw.charAt(0))}</div>`;
  const ogImageUrl = escapeHtml(`${baseUrl}/api/logo`);

  const clienteNome = escapeHtml(row.clienteNome ?? "");
  const referente = escapeHtml(row.referente ?? "");
  const pixCode = escapeHtml(row.pixCode);
  const valorFmt = escapeHtml(fmtMoeda(row.valor));
  const dataFmt = escapeHtml(fmtData(row.vencimento));
  const parcelaFmt = escapeHtml(
    row.parcela != null
      ? `${row.parcela}${row.parcelaTotal ? `/${row.parcelaTotal}` : ""}`
      : ""
  );

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pagamento PIX — ${nomeEmpresa}</title>
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Pagamento PIX — ${nomeEmpresa}" />
  <meta property="og:description" content="${referente || valorFmt ? `${referente}${referente && valorFmt ? " · " : ""}${valorFmt}` : "Clique para ver o código PIX"}" />
  <meta property="og:image" content="${ogImageUrl}" />
  <meta property="og:image:width" content="400" />
  <meta property="og:image:height" content="400" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="Pagamento PIX — ${nomeEmpresa}" />
  <meta name="twitter:image" content="${ogImageUrl}" />
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           background: linear-gradient(to bottom, #f0fdf4, #f9fafb); min-height: 100vh;
           display: flex; flex-direction: column; }
    header { background: #fff; border-bottom: 1px solid #f3f4f6; box-shadow: 0 1px 3px rgba(0,0,0,.06); }
    .header-inner { max-width: 512px; margin: 0 auto; padding: 12px 16px; display: flex; align-items: center; gap: 12px; }
    .logo { height: 112px; width: 112px; object-fit: contain; border-radius: 12px; flex-shrink: 0; }
    .logo-placeholder { height: 112px; width: 112px; border-radius: 12px; background: #16a34a;
                        display: flex; align-items: center; justify-content: center;
                        color: #fff; font-size: 40px; font-weight: 700; flex-shrink: 0; }
    .company-info { flex: 1; overflow: hidden; }
    .company-label { font-size: 11px; font-weight: 600; letter-spacing: .1em; color: #9ca3af; text-transform: uppercase; margin-bottom: 2px; }
    .company-name { font-size: 18px; font-weight: 700; color: #1f2937; line-height: 1.3; margin-bottom: 6px; }
    .contacts { display: flex; flex-direction: column; gap: 4px; }
    .contact-link { display: flex; align-items: center; gap: 6px; text-decoration: none; font-size: 12px; font-weight: 500; color: #4b5563; }
    .contact-link.wpp { color: #16a34a; }
    .contact-link svg { flex-shrink: 0; }
    main { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 24px 16px 40px; }
    h2 { font-size: 20px; font-weight: 700; color: #1f2937; text-align: center; margin-bottom: 4px; }
    .subtitle { font-size: 13px; color: #9ca3af; text-align: center; margin-bottom: 16px; }
    .card { width: 100%; max-width: 448px; background: #fff; border-radius: 16px;
             box-shadow: 0 4px 12px rgba(0,0,0,.08); border: 1px solid #f3f4f6; overflow: hidden; }
    .card-header { background: #16a34a; padding: 16px 20px; }
    .card-header-label { font-size: 10px; font-weight: 600; letter-spacing: .1em; color: #bbf7d0; text-transform: uppercase; margin-bottom: 2px; }
    .card-header-name { font-size: 15px; font-weight: 700; color: #fff; line-height: 1.4; }
    .card-body { padding: 20px; display: flex; flex-direction: column; gap: 16px; }
    .referente-label { font-size: 10px; font-weight: 600; letter-spacing: .1em; color: #9ca3af; text-transform: uppercase; margin-bottom: 2px; }
    .referente-value { font-size: 15px; font-weight: 500; color: #374151; }
    .info-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .info-box { border-radius: 12px; padding: 12px 8px; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .info-box.green { background: #f0fdf4; border: 1px solid #bbf7d0; }
    .info-box.blue { background: #eff6ff; border: 1px solid #bfdbfe; }
    .info-box.gray { background: #f9fafb; border: 1px solid #e5e7eb; }
    .info-box svg { margin-bottom: 4px; }
    .info-box-label { font-size: 9px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; margin-bottom: 2px; }
    .info-box.green .info-box-label { color: #16a34a; }
    .info-box.blue .info-box-label { color: #3b82f6; }
    .info-box.gray .info-box-label { color: #9ca3af; }
    .info-box-value { font-size: 14px; font-weight: 700; line-height: 1.2; }
    .info-box.green .info-box-value { color: #14532d; }
    .info-box.blue .info-box-value { color: #1e3a8a; }
    .info-box.gray .info-box-value { color: #374151; }
    .code-label { font-size: 10px; font-weight: 600; letter-spacing: .1em; color: #9ca3af; text-transform: uppercase; margin-bottom: 6px; }
    .code-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px;
                cursor: pointer; transition: background .15s; -webkit-tap-highlight-color: transparent; }
    .code-box:active { background: #f3f4f6; }
    .code-text { font-size: 11px; color: #6b7280; font-family: "Courier New", monospace; word-break: break-all; line-height: 1.6; user-select: all; }
    .code-hint { font-size: 11px; color: #9ca3af; text-align: center; margin-top: 4px; }
    .btn-copy { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px;
                border: none; border-radius: 12px; font-weight: 700; font-size: 16px; padding: 16px;
                cursor: pointer; transition: all .15s; background: #16a34a; color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.12); }
    .btn-copy:hover { background: #15803d; }
    .btn-copy:active { transform: scale(.97); background: #166534; }
    .btn-copy.copied { background: #f0fdf4; color: #16a34a; border: 2px solid #bbf7d0; }
    .qr-section { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 8px 0 4px; }
    .qr-label { font-size: 10px; font-weight: 600; letter-spacing: .1em; color: #9ca3af; text-transform: uppercase; }
    .qr-wrap { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px; display: inline-flex; }
    .qr-wrap svg { display: block; width: 200px; height: 200px; }
    .qr-hint { font-size: 11px; color: #9ca3af; text-align: center; }
    .instructions { font-size: 12px; color: #9ca3af; text-align: center; line-height: 1.6; }
    .instructions strong { color: #6b7280; }
    footer { margin-top: 24px; font-size: 11px; color: #d1d5db; letter-spacing: .05em; }
    @media (max-width: 360px) {
      .company-name { font-size: 15px; }
      .info-grid { grid-template-columns: repeat(2, 1fr); }
    }
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      ${logoTag}
      <div class="company-info">
        <p class="company-label">Distribuidor</p>
        <p class="company-name">${nomeEmpresa}</p>
        <div class="contacts">
          <a href="https://wa.me/${wppNum}" class="contact-link wpp" target="_blank" rel="noopener">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/>
            </svg>
            ${wppFmt}
          </a>
          <a href="https://instagram.com/sabbathprofissionalmoc" class="contact-link" target="_blank" rel="noopener">
            <svg width="16" height="16" viewBox="0 0 24 24">
              <defs>
                <linearGradient id="igG" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="#f09433"/>
                  <stop offset="50%" stop-color="#dc2743"/>
                  <stop offset="100%" stop-color="#bc1888"/>
                </linearGradient>
              </defs>
              <path fill="url(#igG)" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/>
            </svg>
            @sabbathprofissionalmoc
          </a>
        </div>
      </div>
    </div>
  </header>

  <main>
    <h2>Pagamento via PIX</h2>
    <p class="subtitle">Copie o código e pague no app do seu banco</p>

    <div class="card">
      ${clienteNome ? `<div class="card-header">
        <p class="card-header-label">Pagador</p>
        <p class="card-header-name">${clienteNome}</p>
      </div>` : ""}

      <div class="card-body">
        ${referente ? `<div>
          <p class="referente-label">Referente</p>
          <p class="referente-value">${referente}</p>
        </div>` : ""}

        ${(valorFmt || dataFmt || parcelaFmt) ? `<div class="info-grid">
          ${valorFmt ? `<div class="info-box green">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>
            </svg>
            <span class="info-box-label">Valor</span>
            <span class="info-box-value">${valorFmt}</span>
          </div>` : ""}
          ${dataFmt ? `<div class="info-box blue">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
            <span class="info-box-label">Vencimento</span>
            <span class="info-box-value">${dataFmt}</span>
          </div>` : ""}
          ${parcelaFmt ? `<div class="info-box gray">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>
            </svg>
            <span class="info-box-label">Parcela</span>
            <span class="info-box-value">${parcelaFmt}</span>
          </div>` : ""}
        </div>` : ""}

        <div class="qr-section">
          <p class="qr-label">QR Code PIX</p>
          <div class="qr-wrap">${qrSvg}</div>
          <p class="qr-hint">Aponte a câmera do seu banco para o QR Code</p>
        </div>

        <div>
          <p class="code-label">Código Copia e Cola</p>
          <div class="code-box" onclick="copiar()" id="codebox">
            <p class="code-text" id="pixcode">${pixCode}</p>
          </div>
          <p class="code-hint">Toque no código para selecioná-lo</p>
        </div>

        <button class="btn-copy" onclick="copiar()" id="btnCopy">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
          Copiar código PIX
        </button>

        <p class="instructions">Abra seu banco → <strong>PIX</strong> → <strong>Pix Copia e Cola</strong> → cole o código</p>
      </div>
    </div>

    <p class="footer">Gerado com CobraWhats</p>
  </main>

  <script>
    function copiar() {
      var code = document.getElementById('pixcode').textContent;
      var btn = document.getElementById('btnCopy');
      function onCopiado() {
        btn.classList.add('copied');
        btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> Código copiado!';
        setTimeout(function() {
          btn.classList.remove('copied');
          btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copiar código PIX';
        }, 3000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(onCopiado).catch(fallback);
      } else { fallback(); }
      function fallback() {
        var el = document.createElement('textarea');
        el.value = code;
        el.style.cssText = 'position:fixed;top:-9999px;opacity:0';
        document.body.appendChild(el);
        el.focus(); el.select();
        try { document.execCommand('copy'); onCopiado(); } catch(e) {}
        document.body.removeChild(el);
      }
    }
  </script>
</body>
</html>`;
}

async function sugerirCliente(clienteNome: string | null | undefined) {
  if (!clienteNome) return null;
  const words = clienteNome.trim().split(/\s+/).filter(w => w.length > 2);
  if (words.length === 0) return null;

  // Coleta todos os candidatos únicos encontrados por qualquer palavra-chave
  const candidateMap = new Map<number, typeof clientesTable.$inferSelect>();
  for (const word of words) {
    const res = await db.select().from(clientesTable)
      .where(ilike(clientesTable.nome, `%${word}%`))
      .limit(20);
    // Match exato de nome tem prioridade máxima
    const exato = res.find(c => c.nome.toLowerCase() === clienteNome.toLowerCase());
    if (exato) return exato;
    for (const c of res) candidateMap.set(c.id, c);
  }

  if (candidateMap.size === 0) return null;

  // Pontua cada candidato pelo número de palavras do nome PIX que aparecem no nome do cliente
  const searchWords = words.map(w => w.toLowerCase());
  const scored = Array.from(candidateMap.values()).map(c => {
    const cLower = c.nome.toLowerCase();
    const matchCount = searchWords.filter(w => cLower.includes(w)).length;
    return { c, matchCount };
  }).sort((a, b) => b.matchCount - a.matchCount);

  const top = scored[0];
  const second = scored[1];

  // Retorna se: ao menos 2 palavras coincidem E é claramente melhor que o segundo colocado
  if (top.matchCount >= 2 && (!second || top.matchCount > second.matchCount)) {
    return top.c;
  }
  // Ou se há apenas 1 candidato com ao menos 1 palavra
  if (candidateMap.size === 1 && top.matchCount >= 1) {
    return top.c;
  }
  return null;
}

function formatExtracao(
  row: typeof pixExtracoesTable.$inferSelect,
  sugestao?: { id: number; nome: string; telefone: string | null; codigoExterno: string | null } | null
) {
  return {
    ...row,
    valor: row.valor != null ? parseFloat(row.valor) : null,
    sugestaoClienteId: sugestao?.id ?? null,
    sugestaoClienteNome: sugestao?.nome ?? null,
    sugestaoClienteTelefone: sugestao?.telefone ?? null,
    sugestaoClienteCodigo: sugestao?.codigoExterno ?? null,
  };
}

/** Short link: /api/px/:code → serve HTML (browser) or JSON (SPA fetch) */
router.get("/px/:code", async (req, res): Promise<void> => {
  try {
    const [row] = await db.select()
      .from(pixExtracoesTable)
      .where(eq(pixExtracoesTable.shortCode, req.params.code));
    if (!row) { res.status(404).json({ error: "Link não encontrado" }); return; }

    const accept = req.headers.accept ?? "";
    const wantJson = accept.includes("application/json") || accept === "*/*";

    if (wantJson) {
      res.json(formatExtracao(row));
      return;
    }

    const [config] = await db.select({
      nomeEmpresa: configuracoesTable.nomeEmpresa,
      numeroWhatsapp: configuracoesTable.numeroWhatsapp,
    }).from(configuracoesTable).limit(1).catch(() => [null]);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(await gerarPixHtml(row, config ?? null, getBaseUrl()));
  } catch (e) {
    logger.error({ err: e }, "Erro ao servir página PIX pública");
    res.status(500).send("Erro interno");
  }
});

router.get("/pix/link/:token", async (req, res): Promise<void> => {
  try {
    const [row] = await db.select().from(pixExtracoesTable)
      .where(eq(pixExtracoesTable.token, req.params.token));
    if (!row) { res.status(404).json({ error: "Código PIX não encontrado" }); return; }

    const accept = req.headers.accept ?? "";
    const wantJson = accept.includes("application/json") || accept === "*/*";
    if (!wantJson) {
      const [config] = await db.select({
        nomeEmpresa: configuracoesTable.nomeEmpresa,
        numeroWhatsapp: configuracoesTable.numeroWhatsapp,
      }).from(configuracoesTable).limit(1).catch(() => [null]);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(await gerarPixHtml(row, config ?? null, getBaseUrl()));
      return;
    }

    res.json(formatExtracao(row));
  } catch (e) {
    logger.error({ err: e }, "Erro ao buscar link PIX");
    res.status(500).json({ error: "Erro interno" });
  }
});

/** Serve a logo da empresa — usada como og:image nos links PIX */
router.get("/logo", async (_req, res): Promise<void> => {
  const logoPath = findLogoPath();
  if (!logoPath) {
    res.status(404).send("Logo não encontrada");
    return;
  }
  try {
    const buffer = readFileSync(logoPath);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(buffer);
  } catch {
    res.status(500).send("Erro ao carregar logo");
  }
});

router.get("/pix", requireAuth, async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(pixExtracoesTable)
      .orderBy(desc(pixExtracoesTable.createdAt))
      .limit(100);

    const semCodigo = rows.filter(r => !r.shortCode);
    if (semCodigo.length > 0) {
      await Promise.all(semCodigo.map(async (r) => {
        const code = gerarShortCode();
        await db.update(pixExtracoesTable)
          .set({ shortCode: code })
          .where(eq(pixExtracoesTable.id, r.id));
        r.shortCode = code;
      }));
    }

    const result = await Promise.all(rows.map(async (row) => {
      if (row.clienteId) return formatExtracao(row);
      const sugestao = await sugerirCliente(row.clienteNome);
      return formatExtracao(row, sugestao);
    }));

    res.json(result);
  } catch (e) {
    logger.error({ err: e }, "Erro ao listar extrações PIX");
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/pix/salvar", requireAuth, async (req, res): Promise<void> => {
  const body = req.body as PixSalvarBody;
  if (!body?.pixCode) { res.status(400).json({ error: "pixCode é obrigatório" }); return; }

  const { pixCode, clienteNome, cedente, referente, valor, vencimento, parcela, parcelaTotal, nossoNumero } = body;
  const token = randomBytes(24).toString("hex");
  const shortCode = gerarShortCode();

  try {
    const [row] = await db.insert(pixExtracoesTable).values({
      token,
      shortCode,
      pixCode,
      clienteNome: clienteNome ?? null,
      cedente: cedente ?? null,
      referente: referente ?? null,
      valor: valor != null ? String(valor) : null,
      vencimento: vencimento ?? null,
      parcela: parcela ?? null,
      parcelaTotal: parcelaTotal ?? null,
      nossoNumero: nossoNumero ?? null,
    }).returning();

    // ── Auto-link: tenta vincular cliente e fatura automaticamente ──────────
    const pixValor = valor != null ? Number(valor) : null;
    const pixVenc = vencimento ? String(vencimento).substring(0, 10) : null;

    // Função de pontuação para match de fatura
    function pontuarFatura(f: typeof faturasTable.$inferSelect): number {
      // Valor: compara contra base e contra total (base + multa + juros + acrescimo - desconto - abatimento)
      const baseVal = parseFloat(f.valor);
      const totalVal = baseVal
        + (f.multaR ? parseFloat(f.multaR) : 0)
        + (f.jurosR ? parseFloat(f.jurosR) : 0)
        + (f.acrescimoR ? parseFloat(f.acrescimoR) : 0)
        - (f.descontoR ? parseFloat(f.descontoR) : 0)
        - (f.abatimentoR ? parseFloat(f.abatimentoR) : 0);
      const valorOk = pixValor != null && (
        Math.abs(baseVal - pixValor) < 0.02 ||
        Math.abs(totalVal - pixValor) < 0.02
      );
      const vencOk = pixVenc != null && String(f.vencimento ?? "").substring(0, 10) === pixVenc;

      // Nosso número pode variar por parcela (Cora atribui números distintos por boleto)
      const nossoNumeroOk = !!nossoNumero && !!f.nossoNumero && f.nossoNumero === nossoNumero;

      // Número da parcela (campo Descrição: "Parcela 1/2") — discrimina parcelas do mesmo pedido
      const parcelaOk = parcela != null && f.parcelaAtual != null && f.parcelaAtual === parcela;

      // Tabela de prioridade decrescente
      if (nossoNumeroOk && valorOk && vencOk && parcelaOk) return 16; // correspondência total
      if (nossoNumeroOk && valorOk && vencOk)              return 15; // perfeito sem parcela
      if (valorOk && vencOk && parcelaOk)                  return 13; // valor+venc+parcela (sem nosso)
      if (valorOk && vencOk)                               return 10; // exato por valor+vencimento
      if (nossoNumeroOk && valorOk && parcelaOk)           return 10;
      if (nossoNumeroOk && vencOk && parcelaOk)            return  9;
      if (nossoNumeroOk && valorOk)                        return  8;
      if (nossoNumeroOk && vencOk)                         return  7;
      if (nossoNumeroOk && parcelaOk)                      return  6;
      if (nossoNumeroOk)                                   return  5;
      if (valorOk && parcelaOk)                            return  4;
      if (vencOk && parcelaOk)                             return  3;
      if (valorOk)                                         return  2;
      if (vencOk || parcelaOk)                             return  1;
      return 0;
    }

    // Estratégia 1: match por nome do cliente
    let clienteMatch = await sugerirCliente(clienteNome);
    let faturaViaCliente: typeof faturasTable.$inferSelect | null = null;

    if (clienteMatch) {
      const faturasCandidatas = await db.select()
        .from(faturasTable)
        .where(and(eq(faturasTable.clienteId, clienteMatch.id), ne(faturasTable.status, "pago")));

      if (faturasCandidatas.length > 0) {
        const scored = faturasCandidatas
          .map((f) => ({ f, score: pontuarFatura(f) }))
          .sort((a, b) => b.score - a.score);
        const melhor = scored[0];
        if (melhor.score > 0 || faturasCandidatas.length === 1) {
          faturaViaCliente = melhor.f;
        }
      }
    }

    // Estratégia 2: match pelo número do pedido extraído do campo referente
    // "Referente Ao Pedido 2058" → "2058" → busca faturas por pedidookPedidoNumero
    // Busca TODAS as parcelas do pedido e aplica o mesmo scoring para escolher a certa
    if (!faturaViaCliente && referente) {
      const pedidoNumMatch = referente.match(/\bpedido\s*[:#]?\s*(\d{3,})\b/i);
      if (pedidoNumMatch) {
        const pedidoNum = pedidoNumMatch[1];
        const faturasDoPedido = await db.select()
          .from(faturasTable)
          .where(and(eq(faturasTable.pedidookPedidoNumero, pedidoNum), ne(faturasTable.status, "pago")));
        if (faturasDoPedido.length > 0) {
          const scored = faturasDoPedido
            .map((f) => ({ f, score: pontuarFatura(f) }))
            .sort((a, b) => b.score - a.score);
          const melhor = scored[0];
          // Só vincula se houver algum sinal de match, ou se for a única parcela do pedido
          if (melhor.score > 0 || faturasDoPedido.length === 1) {
            const faturaByPedido = melhor.f;
            const [cli] = await db.select().from(clientesTable)
              .where(eq(clientesTable.id, faturaByPedido.clienteId)).limit(1);
            if (cli) {
              clienteMatch = clienteMatch ?? cli;
              faturaViaCliente = faturaByPedido;
            }
          }
        }
      }
    }

    // Estratégia 3: se ainda sem fatura, tenta pelo nossoNumero
    if (!faturaViaCliente && !clienteMatch && nossoNumero) {
      const [faturaByNossoNum] = await db.select()
        .from(faturasTable)
        .where(and(eq(faturasTable.nossoNumero, nossoNumero), ne(faturasTable.status, "pago")))
        .limit(1);
      if (faturaByNossoNum) {
        const [cli] = await db.select().from(clientesTable)
          .where(eq(clientesTable.id, faturaByNossoNum.clienteId)).limit(1);
        if (cli) {
          clienteMatch = cli;
          faturaViaCliente = faturaByNossoNum;
        }
      }
    }

    // Aplica os vínculos encontrados
    if (clienteMatch) {
      await db.update(pixExtracoesTable)
        .set({ clienteId: clienteMatch.id, ...(faturaViaCliente ? { faturaId: faturaViaCliente.id } : {}) })
        .where(eq(pixExtracoesTable.id, row.id));
      row.clienteId = clienteMatch.id;

      if (faturaViaCliente) {
        row.faturaId = faturaViaCliente.id;
        const pixLink = `${getBaseUrl()}/api/px/${shortCode}`;
        await db.update(faturasTable)
          .set({
            linkPagamento: pixLink,
            ...(nossoNumero ? { nossoNumero } : {}),
          })
          .where(eq(faturasTable.id, faturaViaCliente.id));
      }
    }

    res.status(201).json(formatExtracao(row, clienteMatch ?? undefined));
  } catch (e) {
    logger.error({ err: e }, "Erro ao salvar extração PIX");
    res.status(500).json({ error: "Erro ao salvar" });
  }
});

router.delete("/pix/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  try {
    await db.delete(pixExtracoesTable).where(eq(pixExtracoesTable.id, id));
    res.status(204).end();
  } catch (e) {
    logger.error({ err: e }, "Erro ao deletar extração PIX");
    res.status(500).json({ error: "Erro ao deletar" });
  }
});

router.patch("/pix/:id/vincular", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }

  const body = req.body as PixVincularBody;

  try {
    const [row] = await db.update(pixExtracoesTable)
      .set({
        clienteId: body.clienteId ?? null,
        // Só sobrescreve faturaId se vier explicitamente no body (undefined = não alterar)
        ...(body.faturaId !== undefined ? { faturaId: body.faturaId } : {}),
        ...(body.nossoNumero !== undefined && { nossoNumero: body.nossoNumero }),
      })
      .where(eq(pixExtracoesTable.id, id))
      .returning();

    if (!row) { res.status(404).json({ error: "Não encontrado" }); return; }

    // Se vinculando a uma fatura: propaga nosso número e salva link PIX direto na fatura
    const targetFaturaId = body.faturaId ?? row.faturaId;
    const nossoNumeroFinal = body.nossoNumero ?? row.nossoNumero;
    if (targetFaturaId) {
      if (nossoNumeroFinal && row.shortCode) {
        await db.update(faturasTable)
          .set({ nossoNumero: nossoNumeroFinal, linkPagamento: `${getBaseUrl()}/api/px/${row.shortCode}` })
          .where(eq(faturasTable.id, targetFaturaId));
      } else if (nossoNumeroFinal) {
        await db.update(faturasTable)
          .set({ nossoNumero: nossoNumeroFinal })
          .where(eq(faturasTable.id, targetFaturaId));
      } else if (row.shortCode) {
        await db.update(faturasTable)
          .set({ linkPagamento: `${getBaseUrl()}/api/px/${row.shortCode}` })
          .where(eq(faturasTable.id, targetFaturaId));
      }
    }

    res.json(formatExtracao(row));
  } catch (e) {
    logger.error({ err: e }, "Erro ao vincular extração PIX");
    res.status(500).json({ error: "Erro ao vincular" });
  }
});

export default router;
