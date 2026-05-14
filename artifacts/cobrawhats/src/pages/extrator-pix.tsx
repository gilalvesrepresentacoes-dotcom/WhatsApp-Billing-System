import { useState, useCallback, useRef } from "react";
import * as PDFJS from "pdfjs-dist";
import jsQR from "jsqr";
import {
  QrCode, Upload, Copy, Link2, Trash2, CheckCircle2, Loader2,
  MessageSquare, Unlink, UserCheck, X, CalendarDays, Flame,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  useListarPixExtracoes,
  useSalvarPixExtracao,
  useDeletarPixExtracao,
  useVincularPixExtracao,
  type PixExtracao,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

PDFJS.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// ── Formatação ─────────────────────────────────────────────────────────────
function fmtMoeda(v: number | null | undefined) {
  if (v == null) return null;
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}
function fmtData(d: string | null | undefined) {
  if (!d) return null;
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

// ── PIX EMV parser ─────────────────────────────────────────────────────────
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

// ── Extração do PDF ────────────────────────────────────────────────────────
async function extrairQrCodeDoPdf(file: File): Promise<string | null> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFJS.getDocument({ data: arrayBuffer }).promise;
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 3 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d")!;
    await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, canvas, viewport }).promise;
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "dontInvert" });
    if (qr?.data) return qr.data;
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
  let pagador: string | undefined;

  const vencPatterns = [
    /vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /data.*vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /(\d{2}\/\d{2}\/\d{4})/,
  ];
  for (const pat of vencPatterns) {
    const m = texto.match(pat);
    if (m) { const [d, mo, y] = m[1].split("/"); vencimento = `${y}-${mo}-${d}`; break; }
  }

  const parcPatterns = [
    /parcela\s+(\d+)\s*\/\s*(\d+)/i,
    /(\d+)\s*[ªa°]\s*de\s*(\d+)/i,
  ];
  for (const pat of parcPatterns) {
    const m = texto.match(pat);
    if (m) { parcela = parseInt(m[1], 10); parcelaTotal = parseInt(m[2], 10); break; }
  }

  // Cedente (emissor do boleto)
  const cedenteMatch = texto.match(/cedente[:\s]+([^\n\r]+)/i);
  if (cedenteMatch) cedente = cedenteMatch[1].trim().slice(0, 80);

  // Pagador / Sacado (nome do cliente no boleto)
  const pagadorPatterns = [
    /pagador[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,60})/i,
    /sacado[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,60})/i,
    /nome do pagador[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,60})/i,
    /benefici[áa]rio[:\s]+([A-ZÀ-Ú][A-Za-zÀ-ú\s]{3,60})/i,
  ];
  for (const pat of pagadorPatterns) {
    const m = texto.match(pat);
    if (m) {
      // Remove CPF/CNPJ e números que possam estar colados
      pagador = m[1].trim().replace(/\s*\d[\d.\-\/]+\s*$/, "").trim().slice(0, 80);
      break;
    }
  }

  return { vencimento, parcela, parcelaTotal, cedente, pagador };
}

// ── Tipo local da lista ────────────────────────────────────────────────────
type PixItem = PixExtracao & {
  sugestaoClienteTelefone?: string | null;
  sugestaoClienteCodigo?: string | null;
};

// ── Componente principal ───────────────────────────────────────────────────
export default function ExtratorPix() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [processando, setProcessando] = useState(false);
  const [copiadoId, setCopiadoId] = useState<number | null>(null);
  const [sugestaoDescartada, setSugestaoDescartada] = useState<Set<number>>(new Set());

  const { data: extracoes, isLoading } = useListarPixExtracoes();
  const salvar = useSalvarPixExtracao();
  const deletar = useDeletarPixExtracao();
  const vincular = useVincularPixExtracao();

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  function getLinkPublico(token: string) {
    return `${window.location.origin}${base}/pix/${token}`;
  }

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

      // Prioridade: pagador do texto do boleto > nome do EMV (field 59 = cedente/recebedor)
      const clienteNome = dadosTexto.pagador ?? dadosPix.nome;

      salvar.mutate({
        data: {
          pixCode: qrCode,
          clienteNome,
          referente: dadosPix.referente ?? dadosTexto.cedente,
          valor: dadosPix.valor,
          vencimento: dadosTexto.vencimento,
          parcela: dadosTexto.parcela,
          parcelaTotal: dadosTexto.parcelaTotal,
        },
      }, {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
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

  async function copiarPix(item: PixItem) {
    await navigator.clipboard.writeText(item.pixCode);
    setCopiadoId(item.id);
    toast({ title: "Código PIX copiado!" });
    setTimeout(() => setCopiadoId(null), 2500);
  }

  function enviarLink(item: PixItem) {
    const link = getLinkPublico(item.token);
    navigator.clipboard.writeText(link);
    toast({ title: "Link copiado!", description: "Envie para o cliente pagar." });
  }

  function enviarMensagem(item: PixItem) {
    const link = getLinkPublico(item.token);
    const tel = (item as PixItem).sugestaoClienteTelefone?.replace(/\D/g, "") ?? "";
    const msg = encodeURIComponent(`Olá! Segue o link para pagamento via PIX: ${link}`);
    const url = tel ? `https://wa.me/55${tel}?text=${msg}` : `https://wa.me/?text=${msg}`;
    window.open(url, "_blank");
  }

  function confirmarSugestao(item: PixItem) {
    if (!item.sugestaoClienteId) return;
    vincular.mutate({ id: item.id, data: { clienteId: item.sugestaoClienteId } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
        toast({ title: "Cliente vinculado!" });
      },
    });
  }

  function descartarSugestao(id: number) {
    setSugestaoDescartada(prev => new Set([...prev, id]));
  }

  function handleDeletar(id: number) {
    deletar.mutate({ id }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
        toast({ title: "Extração removida." });
      },
    });
  }

  return (
    <div className="space-y-6 overflow-y-auto flex-1 min-h-0 pb-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <QrCode className="h-6 w-6 text-green-600" /> Extrator de PIX
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Boletos → Código PIX</p>
      </div>

      {/* Upload */}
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
              dragActive ? "border-green-500 bg-green-50 dark:bg-green-900/20" : "border-muted-foreground/25 hover:border-green-400 hover:bg-green-50/50",
              processando && "opacity-60 cursor-wait"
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

      {/* Lista */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-sm uppercase tracking-wide text-muted-foreground">
            ÚLTIMOS CÓDIGOS SALVOS {extracoes?.length ? `(${extracoes.length})` : ""}
          </h2>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !extracoes?.length ? (
          <Alert>
            <QrCode className="h-4 w-4" />
            <AlertDescription>Nenhum código extraído ainda. Envie um boleto PDF acima para começar.</AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-3">
            {(extracoes as PixItem[]).map((item) => {
              const mostrarSugestao = !item.clienteId && item.sugestaoClienteId && !sugestaoDescartada.has(item.id);
              const iniciais = item.clienteNome?.[0]?.toUpperCase() ?? "?";

              return (
                <Card key={item.id} className="shadow-sm hover:shadow-md transition-shadow">
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      {/* Avatar */}
                      <div className="h-9 w-9 rounded-full bg-green-100 dark:bg-green-900/30 border border-green-200 dark:border-green-800 flex items-center justify-center text-green-700 dark:text-green-400 font-bold text-sm flex-shrink-0 mt-0.5">
                        {iniciais}
                      </div>

                      <div className="flex-1 min-w-0">
                        {/* Linha 1: Nome + lixeira */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm leading-tight truncate">
                              {item.clienteNome ?? "Cliente não identificado"}
                            </p>
                            {item.referente && (
                              <p className="text-xs text-muted-foreground mt-0.5 truncate">{item.referente}</p>
                            )}
                          </div>
                          <button
                            onClick={() => handleDeletar(item.id)}
                            className="text-muted-foreground/40 hover:text-destructive transition-colors flex-shrink-0 mt-0.5"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Linha 2: Valor + Vencimento */}
                        {(item.valor != null || item.vencimento) && (
                          <div className="flex items-center gap-3 mt-2">
                            {item.valor != null && (
                              <span className="flex items-center gap-1 text-sm font-semibold text-orange-600 dark:text-orange-400">
                                <Flame className="h-3.5 w-3.5" />
                                {fmtMoeda(item.valor)}
                              </span>
                            )}
                            {item.vencimento && (
                              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                                <CalendarDays className="h-3.5 w-3.5" />
                                {fmtData(item.vencimento)}
                                {item.parcela != null && (
                                  <span className="ml-0.5 text-xs">· {item.parcela}/{item.parcelaTotal ?? "?"}</span>
                                )}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Linha 3: Sugestão de cliente */}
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
                              onClick={() => confirmarSugestao(item)}
                            >
                              <CheckCircle2 className="h-3 w-3 mr-1" /> Confirmar
                            </Button>
                            <button
                              className="text-blue-400 hover:text-blue-600 flex-shrink-0"
                              onClick={() => descartarSugestao(item.id)}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Linha 4: Código PIX */}
                        <div className="mt-2.5">
                          <p className="text-xs text-muted-foreground mb-1 font-medium">Código PIX</p>
                          <div className="bg-muted/50 rounded-lg px-3 py-1.5">
                            <p className="text-xs font-mono text-muted-foreground truncate">
                              {item.pixCode}
                            </p>
                          </div>
                        </div>

                        {/* Linha 5: Botões de ação */}
                        <div className="mt-3 flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5 flex-1"
                            onClick={() => copiarPix(item)}
                          >
                            {copiadoId === item.id
                              ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> Copiado</>
                              : <><Copy className="h-3.5 w-3.5" /> Copiar PIX</>
                            }
                          </Button>

                          <Button
                            size="sm"
                            className="h-8 text-xs gap-1.5 flex-1 bg-green-600 hover:bg-green-700 text-white"
                            onClick={() => enviarLink(item)}
                          >
                            <Link2 className="h-3.5 w-3.5" /> Enviar link
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5 flex-1"
                            onClick={() => enviarMensagem(item)}
                          >
                            <MessageSquare className="h-3.5 w-3.5" /> Mensagem
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5 flex-1"
                            onClick={() => window.open(getLinkPublico(item.token), "_blank")}
                          >
                            <Unlink className="h-3.5 w-3.5" /> Vincular
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
