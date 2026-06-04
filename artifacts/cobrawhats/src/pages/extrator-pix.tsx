import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import * as PDFJS from "pdfjs-dist";
import jsQR from "jsqr";
import {
  QrCode, Upload, Copy, Link2, Trash2, CheckCircle2, Loader2,
  MessageSquare, UserCheck, X, CalendarDays, Search,
  ChevronLeft, ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  useListarPixExtracoes,
  useSalvarPixExtracao,
  useDeletarPixExtracao,
  useVincularPixExtracao,
  getListarPixExtracoesQueryKey,
  useGetFatura,
  getGetFaturaQueryKey,
  useListFaturas,
  getListFaturasQueryKey,
  type PixExtracao,
  type Fatura,
  FaturaStatus,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { FaturaComposerDialog } from "@/components/FaturaComposerDialog";
import { VincularClientePixModal } from "@/components/VincularClientePixModal";

PDFJS.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// ── Constantes ──────────────────────────────────────────────────────────────
const PAGE_SIZE = 10;
const RECENTES_LIMIT = 10;

// ── Formatação ───────────────────────────────────────────────────────────────
function fmtMoeda(v: number | null | undefined) {
  if (v == null) return null;
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}
function fmtData(d: string | null | undefined) {
  if (!d) return null;
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

// ── PIX EMV parser ───────────────────────────────────────────────────────────
function parseEmv(emv: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;
  while (i + 4 <= emv.length) {
    const id = emv.slice(i, i + 2);
    const len = parseInt(emv.slice(i + 2, i + 4), 10);
    if (isNaN(len) || i + 4 + len > emv.length) break;
    fields[id] = emv.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return fields;
}

function extrairDadosPix(code: string) {
  const fields = parseEmv(code);
  const valor = fields["54"] ? parseFloat(fields["54"]) : undefined;
  const nome = fields["59"] || undefined;
  let referente: string | undefined;
  if (fields["62"]) {
    const nested = parseEmv(fields["62"]);
    referente = nested["05"] || undefined;
  }
  return { valor, nome, referente };
}

// ── Extração do PDF ──────────────────────────────────────────────────────────
async function extrairQrCodeDoPdf(file: File): Promise<string | null> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFJS.getDocument({ data: arrayBuffer }).promise;
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    for (const scale of [3, 2]) {
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d")!;
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, canvas, viewport }).promise;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "attemptBoth" });
      if (qr?.data) return qr.data;
    }
  }
  return null;
}

async function extrairTextoDoPdf(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFJS.getDocument({ data: arrayBuffer }).promise;
  const parts: string[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 3); p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    parts.push(textContent.items.map((i) => ("str" in i ? i.str : "")).join(" "));
  }
  return parts.join(" ");
}

function extrairVencimentoEParcela(texto: string) {
  let vencimento: string | undefined;
  let parcela: number | undefined;
  let parcelaTotal: number | undefined;
  let cedente: string | undefined;
  let referenteTexto: string | undefined;
  let pagador: string | undefined;
  let valorTexto: number | undefined;

  // Vencimento
  const vencPatterns = [
    /data\s+de\s+vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /(\d{2}\/\d{2}\/\d{4})/,
  ];
  for (const pat of vencPatterns) {
    const m = texto.match(pat);
    if (m) { const [d, mo, y] = m[1].split("/"); vencimento = `${y}-${mo}-${d}`; break; }
  }

  // Parcela
  const parcPatterns = [
    /parcela\s+(\d+)\s*\/\s*(\d+)/i,
    /(\d+)\s*[ªa°]\s*de\s*(\d+)/i,
  ];
  for (const pat of parcPatterns) {
    const m = texto.match(pat);
    if (m) { parcela = parseInt(m[1], 10); parcelaTotal = parseInt(m[2], 10); break; }
  }

  // Valor — extrai do texto do PDF como fallback quando o QR Code não traz campo 54
  const valorPatterns = [
    /valor\s+(?:do\s+documento|cobrado|total|da\s+parcela|pix)[:\s]+R?\$?\s*([\d.,]+)/i,
    /valor[:\s]+R?\$?\s*([\d.,]+)/i,
    /R\$\s*([\d]{1,3}(?:[.,]\d{3})*(?:[.,]\d{2}))/,
  ];
  for (const pat of valorPatterns) {
    const m = texto.match(pat);
    if (m) {
      const raw = m[1].trim();
      // normaliza "1.234,56" → 1234.56 e "1234.56" → 1234.56
      const norm = raw.includes(",")
        ? raw.replace(/\./g, "").replace(",", ".")
        : raw;
      const parsed = parseFloat(norm);
      if (!isNaN(parsed) && parsed > 0) { valorTexto = parsed; break; }
    }
  }

  // Beneficiário/Cedente — extrai nome ignorando CPF/CNPJ no início e parando no próximo campo
  const NEXT_FIELD_RE = /local\s+de\s+pagamento|sacador|avalista|pagador|sacado|devedor|nosso\s+n[uú]mero|n[uú]mero\s+do\s+documento|agência|vencimento|valor|referente|descri|cpf[:/\s]|cnpj[:/\s]/i;
  const CPF_CNPJ_PREFIX = /^[\d\s.\/\-]{7,25}\s*/;

  function limparBeneficiario(raw: string): string {
    let nome = raw.replace(CPF_CNPJ_PREFIX, "");
    const stopMatch = nome.match(NEXT_FIELD_RE);
    if (stopMatch?.index != null && stopMatch.index > 0) {
      nome = nome.slice(0, stopMatch.index);
    }
    return nome.trim().replace(/\s{2,}/g, " ").replace(/[:\-\s]+$/, "").slice(0, 120);
  }

  // Tenta em ordem de prioridade: Beneficiário → Cedente → Sacador/Avalista
  const benefPatterns = [
    /benefici[aá]rio[:\s]+([^\n\r]{4,200})/i,
    /cedente[:\s]+([^\n\r]{4,200})/i,
    /sacador[\s\/]*avalista[:\s]+([^\n\r]{4,200})/i,
  ];

  for (const pat of benefPatterns) {
    const m = texto.match(pat);
    if (m) {
      const nome = limparBeneficiario(m[1]);
      if (nome.length >= 3) { cedente = nome; break; }
    }
  }

  // Último recurso: CNPJ/CPF seguido imediatamente de nome próprio
  if (!cedente) {
    const cnpjNomeMatch = texto.match(
      /(\d{2,3}[\.\s]\d{3}[\.\s]\d{3}[\/\s]?\d{0,4}[-\s]?\d{0,2})\s+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{5,80})/,
    );
    if (cnpjNomeMatch) {
      cedente = cnpjNomeMatch[2].trim().replace(/\s{2,}/g, " ").slice(0, 120);
    }
  }

  // Referente — "Referente Ao Pedido X", "Referente: X", etc.
  const refPatterns = [
    /referente\s+ao\s+pedido\s+[\w\-\/]+/i,
    /referente[:\s]+([^\n\r]{4,80})/i,
    /descri[çc][ãa]o[:\s]+([^\n\r]{4,80})/i,
    /pedido[:\s]+([^\n\r]{4,60})/i,
  ];
  for (const pat of refPatterns) {
    const m = texto.match(pat);
    if (m) {
      referenteTexto = (m[1] ?? m[0]).trim().replace(/\s{2,}/g, " ").slice(0, 120);
      break;
    }
  }

  // Pagador
  const pagadorPatterns = [
    /pagador[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,80})/i,
    /sacado[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,80})/i,
    /nome\s+do\s+pagador[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,80})/i,
    /devedor[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,80})/i,
    /nome[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,80})/i,
  ];
  for (const pat of pagadorPatterns) {
    const m = texto.match(pat);
    if (m) {
      pagador = m[1].trim()
        .replace(/\s*[\d.,]{5,}\s*$/, "")   // remove CPF/CNPJ no final
        .replace(/\s{2,}/g, " ")
        .trim()
        .slice(0, 100);
      if (pagador.split(" ").length >= 2) break; // precisa ter ao menos 2 palavras
      pagador = undefined;
    }
  }

  // Nosso Número — padrão Cora/BB: rótulo + demais colunas + valor longo (≥15 dígitos)
  // O PDF tem layout de tabela: "Nosso Número" é cabeçalho e o valor fica na linha seguinte,
  // mas separado por outras colunas (data, Nº doc, "DV", "N") que ficam entre o rótulo e o valor.
  // Estratégia 1: buscar ≥15 dígitos consecutivos dentro de 400 chars após "Nosso Número"
  //   (≥15 exclui data ≤8 e Nº doc ≤9; barcode digitável tem grupos ≤14 nesse contexto)
  // Estratégia 2: formato "Nosso Número: <valor>" sem outras colunas no meio
  let nossoNumero: string | undefined;
  {
    const nossoPatterns: RegExp[] = [
      /nosso\s+n[uú]mero[\s\S]{0,400}?(\d{15,20})/i,
      /nosso\s+n[oº°][\s\S]{0,400}?(\d{15,20})/i,
      /n[oº°]\s+nosso[\s\S]{0,400}?(\d{15,20})/i,
      /n\.\s*nosso[\s\S]{0,400}?(\d{15,20})/i,
      // Formato compacto: rótulo imediatamente seguido do valor (sem outras colunas)
      /nosso\s+n[uú]mero\s*[:\-]?\s*([\d][\d\s\/\.\-]*[\d])/i,
    ];
    for (const pat of nossoPatterns) {
      const m = texto.match(pat);
      if (m) {
        const candidato = m[1].replace(/\s+/g, "").trim();
        if (candidato.length >= 5) { nossoNumero = candidato; break; }
      }
    }
  }

  return { vencimento, parcela, parcelaTotal, cedente, referenteTexto, pagador, valorTexto, nossoNumero };
}

// ── Tipo local ────────────────────────────────────────────────────────────────
type PixItem = PixExtracao & {
  sugestaoClienteTelefone?: string | null;
  sugestaoClienteCodigo?: string | null;
};

// ── Card de extração ──────────────────────────────────────────────────────────
interface CardProps {
  item: PixItem;
  copiadoId: number | null;
  sugestaoDescartada: Set<number>;
  onCopiar: (item: PixItem) => void;
  onLink: (item: PixItem) => void;
  onMensagem: (item: PixItem) => void;
  onVincular: (item: PixItem) => void;
  onConfirmarSugestao: (item: PixItem) => void;
  onDescartarSugestao: (id: number) => void;
  onDeletar: (id: number) => void;
}

function PixCard({
  item, copiadoId, sugestaoDescartada,
  onCopiar, onLink, onMensagem, onVincular,
  onConfirmarSugestao, onDescartarSugestao, onDeletar,
}: CardProps) {
  const mostrarSugestao =
    !item.clienteId && item.sugestaoClienteId && !sugestaoDescartada.has(item.id);

  return (
    <Card className="shadow-sm hover:shadow-md transition-shadow">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          {/* Avatar — ícone de pessoa */}
          <div className="h-9 w-9 rounded-full bg-green-100 dark:bg-green-900/30 border border-green-200 dark:border-green-800 flex items-center justify-center text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5">
            <UserCheck className="h-4 w-4" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {/* Nome do pagador */}
                <p className="font-bold text-sm leading-snug truncate">
                  {item.clienteNome ?? "Cliente não identificado"}
                </p>
                {/* Cedente */}
                {item.cedente && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    <span className="font-semibold text-foreground/70">Beneficiário:</span> {item.cedente}
                  </p>
                )}
                {/* Referente */}
                {item.referente && (
                  <p className="text-xs italic text-muted-foreground mt-2 truncate">{item.referente}</p>
                )}
                {/* Nosso Número */}
                {item.nossoNumero && (
                  <p className="text-xs text-muted-foreground mt-1 truncate">
                    <span className="font-semibold text-foreground/70">Nosso Nº:</span>{" "}
                    <span className="font-mono">{item.nossoNumero}</span>
                  </p>
                )}
              </div>
              <button
                onClick={() => onDeletar(item.id)}
                className="text-muted-foreground/30 hover:text-destructive transition-colors flex-shrink-0 mt-0.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {(item.valor != null || item.vencimento) && (
              <div className="flex items-center gap-2 mt-2.5">
                {item.valor != null && (
                  <span className="inline-flex items-center gap-1 text-sm font-semibold bg-green-50 text-green-700 border border-green-200 dark:bg-green-900/20 dark:text-green-300 dark:border-green-800 rounded-full px-3 py-1">
                    💰 {fmtMoeda(item.valor)}
                  </span>
                )}
                {item.vencimento && (
                  <span className="inline-flex items-center gap-1 text-sm font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-900/20 dark:text-blue-300 dark:border-blue-800 rounded-full px-3 py-1">
                    <CalendarDays className="h-3.5 w-3.5" />{fmtData(item.vencimento)}
                    {item.parcela != null && (
                      <span className="ml-0.5 opacity-70">· {item.parcela}/{item.parcelaTotal ?? "?"}</span>
                    )}
                  </span>
                )}
              </div>
            )}

            {mostrarSugestao && (
              <div className="mt-2.5 flex items-center gap-2 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2">
                <UserCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                <span className="text-xs text-blue-700 dark:text-blue-300 flex-1 min-w-0 truncate">
                  Sugestão: <strong>{item.sugestaoClienteNome}</strong>
                  {item.sugestaoClienteTelefone && (
                    <span className="font-mono ml-1">· {item.sugestaoClienteTelefone}</span>
                  )}
                </span>
                <Button
                  variant="default"
                  size="sm"
                  className="h-6 px-2.5 text-xs bg-blue-600 hover:bg-blue-700 text-white flex-shrink-0"
                  onClick={() => onConfirmarSugestao(item)}
                >
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Confirmar
                </Button>
                <button
                  className="text-blue-400 hover:text-blue-600 flex-shrink-0"
                  onClick={() => onDescartarSugestao(item.id)}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="mt-2.5">
              <p className="text-xs text-muted-foreground mb-1 font-medium">Código PIX</p>
              <div className="bg-muted/50 rounded-lg px-3 py-1.5">
                <p className="text-xs font-mono text-muted-foreground truncate">{item.pixCode}</p>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 flex-1" onClick={() => onCopiar(item)}>
                {copiadoId === item.id
                  ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> Copiado</>
                  : <><Copy className="h-3.5 w-3.5" /> Copiar PIX</>}
              </Button>
              <Button size="sm" className="h-8 text-xs gap-1.5 flex-1 bg-green-600 hover:bg-green-700 text-white" onClick={() => onLink(item)}>
                <Link2 className="h-3.5 w-3.5" /> Enviar link
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 flex-1" onClick={() => onMensagem(item)}>
                <MessageSquare className="h-3.5 w-3.5" /> Mensagem
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 flex-1" onClick={() => onVincular(item)}>
                <UserCheck className="h-3.5 w-3.5" /> Vincular
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────
export default function ExtratorPix() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [processando, setProcessando] = useState(false);
  const [copiadoId, setCopiadoId] = useState<number | null>(null);
  const [sugestaoDescartada, setSugestaoDescartada] = useState<Set<number>>(new Set());

  // Dialogs
  const [composerFaturaId, setComposerFaturaId] = useState<number | null>(null);
  const [composerPixItem, setComposerPixItem] = useState<PixItem | null>(null);
  const [composerFaturaSintetica, setComposerFaturaSintetica] = useState<Fatura | null>(null);
  const [vincularItem, setVincularItem] = useState<PixItem | null>(null);

  const { data: composerFaturaBase } = useGetFatura(composerFaturaId!, {
    query: {
      enabled: composerFaturaId != null,
      queryKey: getGetFaturaQueryKey(composerFaturaId!),
    },
  });

  // Quando não há faturaId mas há clienteId, carrega faturas reais do cliente para matching
  const composerClienteId = composerPixItem?.clienteId ?? null;
  const { data: faturasDoComposerCliente } = useListFaturas(
    { clienteId: composerClienteId! },
    { query: {
        enabled: composerFaturaId == null && composerClienteId != null,
        queryKey: ["listFaturas", { clienteId: composerClienteId }] as const,
      }
    }
  );

  // Historico filters
  const [searchNome, setSearchNome] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  const { data: extracoes, isLoading } = useListarPixExtracoes();
  const salvar = useSalvarPixExtracao();
  const deletar = useDeletarPixExtracao();
  const vincular = useVincularPixExtracao();

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  function getLinkPublico(token: string, _shortCode?: string | null) {
    // Usa /pix/{token} — rota que existe em todos os bundles React (antigos e novos).
    // Caminhos /api/px/* e /api/pix/link/* são interceptados pelo SW antigo instalado
    // como PWA nos celulares dos clientes, que não possui essas rotas no bundle cacheado.
    return `${window.location.origin}${base}/pix/${token}`;
  }

  /** Constrói uma Fatura sintética a partir de um PixItem para usar no FaturaComposerDialog */
  function pixItemToFatura(item: PixItem): Fatura {
    const hoje = new Date();
    const venc = item.vencimento ? new Date(item.vencimento + "T00:00:00") : hoje;
    const diffMs = hoje.getTime() - venc.getTime();
    const diasAtraso = Math.max(0, Math.floor(diffMs / 86400000));
    const status: Fatura["status"] = diasAtraso > 0 ? FaturaStatus.atrasado : FaturaStatus.pendente;
    return {
      id: 0,
      clienteId: item.clienteId ?? 0,
      clienteNome: item.clienteNome ?? "Cliente",
      clienteTelefone: item.sugestaoClienteTelefone ?? "",
      valor: item.valor ?? 0,
      vencimento: item.vencimento ?? hoje.toISOString().slice(0, 10),
      status,
      diasAtraso,
      descricao: item.referente ?? null,
      numeroPedido: item.referente ?? null,
      parcelaAtual: item.parcela ?? null,
      parcelaTotal: item.parcelaTotal ?? null,
      linkPagamento: getLinkPublico(item.token, item.shortCode),
      createdAt: item.createdAt,
    };
  }

  // Quando não há faturaId, tenta encontrar a fatura real por nossoNumero ou valor+vencimento
  // para ter numeroPedido correto e agrupar todas as parcelas no "Condição Pagamento".
  const composerFaturaReal = useMemo(() => {
    if (!composerPixItem || composerFaturaId != null || !faturasDoComposerCliente?.length) return null;
    // 1ª tentativa: nossoNumero exato
    if (composerPixItem.nossoNumero) {
      const match = faturasDoComposerCliente.find(
        (f) => f.nossoNumero != null && f.nossoNumero === composerPixItem.nossoNumero
      );
      if (match) return match;
    }
    // 2ª tentativa: valor + vencimento
    if (composerPixItem.valor != null && composerPixItem.vencimento) {
      const match = faturasDoComposerCliente.find(
        (f) =>
          Math.abs(f.valor - composerPixItem.valor!) < 0.01 &&
          f.vencimento === composerPixItem.vencimento
      );
      if (match) return match;
    }
    return null;
  }, [composerPixItem, composerFaturaId, faturasDoComposerCliente]);

  // Mescla dados reais do boleto extraído (parcela, vencimento, valor) sobre a fatura base.
  // Prioridade: fatura vinculada (faturaId) > fatura real encontrada por matching > fatura sintética
  // IMPORTANTE: fica aqui, depois de `base` e `getLinkPublico` serem definidos, para evitar TDZ.
  const _baseParaMesclagem = composerFaturaBase ?? composerFaturaReal;
  const composerFatura = _baseParaMesclagem && composerPixItem
    ? {
        ..._baseParaMesclagem,
        parcelaAtual: composerPixItem.parcela ?? _baseParaMesclagem.parcelaAtual,
        parcelaTotal: composerPixItem.parcelaTotal ?? _baseParaMesclagem.parcelaTotal,
        vencimento: composerPixItem.vencimento ?? _baseParaMesclagem.vencimento,
        valor: composerPixItem.valor ?? _baseParaMesclagem.valor,
        pixExtracaoLink: getLinkPublico(composerPixItem.token, composerPixItem.shortCode),
      }
    : _baseParaMesclagem
      ?? (composerFaturaSintetica && composerPixItem
        ? {
            ...composerFaturaSintetica,
            pixExtracaoLink: getLinkPublico(composerPixItem.token, composerPixItem.shortCode),
          }
        : undefined);

  // ── Processar PDF ────────────────────────────────────────────────────────
  async function processarPdf(file: File) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      toast({ title: "Arquivo inválido", description: "Envie um arquivo PDF.", variant: "destructive" });
      return;
    }
    setProcessando(true);
    try {
      const [qrCode, texto] = await Promise.all([extrairQrCodeDoPdf(file), extrairTextoDoPdf(file)]);
      if (!qrCode) {
        toast({ title: "QR Code não encontrado", description: "Não foi encontrado QR Code PIX no PDF.", variant: "destructive" });
        return;
      }
      const dadosPix = extrairDadosPix(qrCode);
      const dadosTexto = extrairVencimentoEParcela(texto);
      const clienteNome = dadosTexto.pagador ?? dadosPix.nome;
      // Referente: prioridade → texto do PDF → campo EMV → cedente como fallback
      const referente = dadosTexto.referenteTexto ?? dadosPix.referente;

      salvar.mutate({
        data: {
          pixCode: qrCode,
          clienteNome,
          cedente: dadosTexto.cedente,
          referente,
          valor: dadosPix.valor ?? dadosTexto.valorTexto,
          vencimento: dadosTexto.vencimento,
          parcela: dadosTexto.parcela,
          parcelaTotal: dadosTexto.parcelaTotal,
          nossoNumero: dadosTexto.nossoNumero,
        },
      }, {
        onSuccess: (novoItem) => {
          // Atualiza o cache imediatamente — novo item aparece no topo de Recentes
          qc.setQueryData<PixExtracao[]>(getListarPixExtracoesQueryKey(), (prev) =>
            prev ? [novoItem, ...prev] : [novoItem],
          );
          // Invalida cache de faturas para que o link salvo no banco apareça imediatamente
          // no FaturaEditDialog e na lista de faturas sem precisar recarregar a página
          qc.invalidateQueries({ queryKey: getListFaturasQueryKey() });
          toast({ title: "PIX extraído com sucesso!", description: file.name });
        },
        onError: () => toast({ title: "Erro ao salvar", variant: "destructive" }),
      });
    } catch (e) {
      toast({ title: "Erro ao processar PDF", description: String(e), variant: "destructive" });
    } finally {
      setProcessando(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files[0];
    if (file) processarPdf(file);
  }, []);

  // ── Ações dos cards ───────────────────────────────────────────────────────
  async function copiarPix(item: PixItem) {
    await navigator.clipboard.writeText(item.pixCode);
    setCopiadoId(item.id);
    toast({ title: "Código PIX copiado!" });
    setTimeout(() => setCopiadoId(null), 2500);
  }

  function enviarLink(item: PixItem) {
    navigator.clipboard.writeText(getLinkPublico(item.token, item.shortCode));
    toast({ title: "Link copiado!", description: "Envie para o cliente pagar." });
  }

  function confirmarSugestao(item: PixItem) {
    if (!item.sugestaoClienteId) return;
    vincular.mutate({ id: item.id, data: { clienteId: item.sugestaoClienteId } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListarPixExtracoesQueryKey() });
        toast({ title: "Cliente vinculado!" });
      },
    });
  }

  function descartarSugestao(id: number) {
    setSugestaoDescartada((prev) => { const s = new Set(prev); s.add(id); return s; });
  }

  function handleDeletar(id: number) {
    deletar.mutate({ id }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListarPixExtracoesQueryKey() });
        toast({ title: "Extração removida." });
      },
    });
  }

  // ── Dados derivados ───────────────────────────────────────────────────────
  const todos = (extracoes ?? []) as PixItem[];
  const recentes = todos.slice(0, RECENTES_LIMIT);

  const filtrados = useMemo(() => {
    let list = todos;
    if (searchNome.trim()) {
      const q = searchNome.trim().toLowerCase();
      list = list.filter((r) =>
        (r.clienteNome ?? "").toLowerCase().includes(q) ||
        (r.referente ?? "").toLowerCase().includes(q),
      );
    }
    if (dateFrom) list = list.filter((r) => r.vencimento && r.vencimento >= dateFrom);
    if (dateTo)   list = list.filter((r) => r.vencimento && r.vencimento <= dateTo);
    return list;
  }, [todos, searchNome, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filtrados.length / PAGE_SIZE));
  const paginados = filtrados.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const cardProps = (item: PixItem) => ({
    item,
    copiadoId,
    sugestaoDescartada,
    onCopiar: copiarPix,
    onLink: enviarLink,
    onMensagem: (i: PixItem) => {
      if (i.faturaId) {
        setComposerFaturaId(i.faturaId);
        setComposerPixItem(i);
        setComposerFaturaSintetica(null);
      } else {
        // Constrói fatura sintética para abrir FaturaComposerDialog com todos os templates
        setComposerFaturaSintetica(pixItemToFatura(i));
        setComposerPixItem(i);
        setComposerFaturaId(null);
      }
    },
    onVincular: (i: PixItem) => setVincularItem(i),
    onConfirmarSugestao: confirmarSugestao,
    onDescartarSugestao: descartarSugestao,
    onDeletar: handleDeletar,
  });

  // ── Upload zone ───────────────────────────────────────────────────────────
  const uploadZone = (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Adicionar novo boleto</CardTitle>
        <CardDescription>Clique para selecionar ou arraste e solte o PDF aqui</CardDescription>
      </CardHeader>
      <CardContent>
        <div
          onDragEnter={handleDrag} onDragLeave={handleDrag} onDragOver={handleDrag} onDrop={handleDrop}
          onClick={() => !processando && inputRef.current?.click()}
          className={cn(
            "border-2 border-dashed rounded-xl flex flex-col items-center justify-center py-10 px-6 cursor-pointer transition-colors",
            dragActive
              ? "border-green-500 bg-green-50 dark:bg-green-900/20"
              : "border-muted-foreground/25 hover:border-green-400 hover:bg-green-50/50",
            processando && "opacity-60 cursor-wait",
          )}
        >
          {processando ? (
            <>
              <Loader2 className="h-9 w-9 text-green-600 animate-spin mb-2" />
              <p className="font-medium text-muted-foreground text-sm">Processando boleto... extraindo QR Code PIX</p>
            </>
          ) : (
            <>
              <Upload className="h-8 w-8 text-green-600 mb-2" />
              <p className="font-medium text-sm">
                Clique para selecionar ou <span className="text-green-600 font-semibold">arraste e solte</span> o PDF aqui
              </p>
              <p className="text-xs text-muted-foreground mt-1">Apenas arquivos .PDF de boletos com QR Code PIX</p>
            </>
          )}
        </div>
        <input ref={inputRef} type="file" accept=".pdf" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) processarPdf(f); }} />
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4 overflow-y-auto flex-1 min-h-0 pb-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <QrCode className="h-6 w-6 text-green-600" /> Extrator de PIX
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Boletos → Código PIX</p>
      </div>

      <Tabs defaultValue="recentes" className="space-y-4">
        <TabsList>
          <TabsTrigger value="recentes">Recentes</TabsTrigger>
          <TabsTrigger value="historico">
            Histórico {todos.length > 0 && `(${todos.length})`}
          </TabsTrigger>
        </TabsList>

        {/* ── Aba Recentes ──────────────────────────────────────────────── */}
        <TabsContent value="recentes" className="space-y-4">
          {uploadZone}

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : recentes.length === 0 ? (
            <Alert>
              <QrCode className="h-4 w-4" />
              <AlertDescription>Nenhum código extraído ainda. Envie um boleto PDF acima para começar.</AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Últimos {recentes.length} códigos salvos
              </p>
              {recentes.map((item) => <PixCard key={item.id} {...cardProps(item)} />)}
            </div>
          )}
        </TabsContent>

        {/* ── Aba Histórico ─────────────────────────────────────────────── */}
        <TabsContent value="historico" className="space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome ou referente..."
                value={searchNome}
                onChange={(e) => { setSearchNome(e.target.value); setPage(1); }}
                className="pl-9"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                className="w-36 text-sm"
                placeholder="De"
              />
              <span className="text-muted-foreground text-sm">—</span>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                className="w-36 text-sm"
                placeholder="Até"
              />
            </div>
            {(searchNome || dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setSearchNome(""); setDateFrom(""); setDateTo(""); setPage(1); }}
              >
                <X className="h-4 w-4 mr-1" /> Limpar
              </Button>
            )}
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : filtrados.length === 0 ? (
            <Alert>
              <Search className="h-4 w-4" />
              <AlertDescription>
                {searchNome || dateFrom || dateTo
                  ? "Nenhum resultado para os filtros aplicados."
                  : "Nenhum código extraído ainda."}
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {filtrados.length} registro{filtrados.length !== 1 ? "s" : ""}
                {totalPages > 1 && ` · página ${page} de ${totalPages}`}
              </p>

              <div className="space-y-3">
                {paginados.map((item) => <PixCard key={item.id} {...cardProps(item)} />)}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button
                    variant="outline" size="sm"
                    disabled={page === 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-sm text-muted-foreground min-w-[80px] text-center">
                    {page} / {totalPages}
                  </span>
                  <Button
                    variant="outline" size="sm"
                    disabled={page === totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* ── Dialogs ─────────────────────────────────────────────────────── */}
      {composerFatura && (
        <FaturaComposerDialog
          open={!!composerFatura}
          onOpenChange={(v) => { if (!v) { setComposerFaturaId(null); setComposerPixItem(null); setComposerFaturaSintetica(null); } }}
          fatura={composerFatura as Fatura}
          tipoInicial="pix"
        />
      )}
      {vincularItem && (
        <VincularClientePixModal
          open={!!vincularItem}
          onOpenChange={(v) => { if (!v) setVincularItem(null); }}
          item={vincularItem}
          onVinculado={() => setVincularItem(null)}
        />
      )}
    </div>
  );
}
