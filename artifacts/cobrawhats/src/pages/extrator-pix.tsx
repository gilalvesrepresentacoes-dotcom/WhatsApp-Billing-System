import { useState, useCallback, useRef } from "react";
import * as PDFJS from "pdfjs-dist";
import jsQR from "jsqr";
import { QrCode, Upload, Copy, Link2, Trash2, CheckCircle2, Loader2, AlertTriangle, ExternalLink, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  useListarPixExtracoes,
  useSalvarPixExtracao,
  useDeletarPixExtracao,
  useVincularPixExtracao,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

// Worker inline para pdfjs (evita problemas de CSP com CDN externo)
PDFJS.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// ── Helpers ────────────────────────────────────────────────────────────────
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

function parseEmvNested(value: string): Record<string, string> {
  return parseEmv(value);
}

function extrairDadosPix(code: string) {
  const fields = parseEmv(code);
  const valor = fields["54"] ? parseFloat(fields["54"]) : undefined;
  const nome = fields["59"] || undefined;

  // Campo 62: Additional Data Field Template (referência)
  let referente: string | undefined;
  if (fields["62"]) {
    const nested = parseEmvNested(fields["62"]);
    referente = nested["05"] || undefined;
  }

  return { valor, nome, referente };
}

// ── Extração de QR Code do PDF ─────────────────────────────────────────────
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
    const qr = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: "dontInvert",
    });

    if (qr?.data) return qr.data;
  }
  return null;
}

// ── Extração de texto do PDF ───────────────────────────────────────────────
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

  // Vencimento: padrões comuns em boletos brasileiros
  const vencPatterns = [
    /vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /data.*vencimento[:\s]+(\d{2}\/\d{2}\/\d{4})/i,
    /(\d{2}\/\d{2}\/\d{4})/,
  ];
  for (const pat of vencPatterns) {
    const m = texto.match(pat);
    if (m) {
      const [d, mo, y] = m[1].split("/");
      vencimento = `${y}-${mo}-${d}`;
      break;
    }
  }

  // Parcela: "Parcela 1/3", "1ª de 3", "1 de 3"
  const parcPatterns = [
    /parcela\s+(\d+)\s*\/\s*(\d+)/i,
    /(\d+)\s*[ªa°]\s*de\s*(\d+)/i,
    /(\d+)\s*de\s*(\d+)\s*parcela/i,
  ];
  for (const pat of parcPatterns) {
    const m = texto.match(pat);
    if (m) {
      parcela = parseInt(m[1], 10);
      parcelaTotal = parseInt(m[2], 10);
      break;
    }
  }

  return { vencimento, parcela, parcelaTotal };
}

// ── Componente principal ───────────────────────────────────────────────────
export default function ExtratorPix() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [processando, setProcessando] = useState(false);
  const [copiadoId, setCopiadoId] = useState<number | null>(null);

  const { data: extracoes, isLoading } = useListarPixExtracoes();
  const salvar = useSalvarPixExtracao();
  const deletar = useDeletarPixExtracao();
  const vincular = useVincularPixExtracao();

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  function getLinkPublico(token: string) {
    const domain = window.location.origin;
    return `${domain}${base}/pix/${token}`;
  }

  async function processarPdf(file: File) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      toast({ title: "Arquivo inválido", description: "Envie um arquivo PDF de boleto.", variant: "destructive" });
      return;
    }

    setProcessando(true);
    try {
      const [qrCode, texto] = await Promise.all([
        extrairQrCodeDoPdf(file),
        extrairTextoDoPdf(file),
      ]);

      if (!qrCode) {
        toast({ title: "QR Code não encontrado", description: "Não foi possível localizar um QR Code PIX no PDF.", variant: "destructive" });
        return;
      }

      const dadosPix = extrairDadosPix(qrCode);
      const dadosTexto = extrairVencimentoEParcela(texto);

      const payload: Parameters<typeof salvar.mutate>[0]["data"] = {
        pixCode: qrCode,
        clienteNome: dadosPix.nome,
        referente: dadosPix.referente,
        valor: dadosPix.valor,
        vencimento: dadosTexto.vencimento,
        parcela: dadosTexto.parcela,
        parcelaTotal: dadosTexto.parcelaTotal,
      };

      salvar.mutate({ data: payload }, {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
          toast({ title: "PIX extraído com sucesso!", description: `${file.name} processado.` });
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

  async function copiarPix(item: NonNullable<typeof extracoes>[number]) {
    await navigator.clipboard.writeText(item.pixCode);
    setCopiadoId(item.id);
    toast({ title: "Código PIX copiado!" });
    setTimeout(() => setCopiadoId(null), 2000);
  }

  function copiarLink(token: string) {
    navigator.clipboard.writeText(getLinkPublico(token));
    toast({ title: "Link copiado!", description: "Envie para o cliente pagar." });
  }

  function handleDeletar(id: number) {
    deletar.mutate({ id }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
        toast({ title: "Extração removida." });
      },
    });
  }

  function handleVincular(id: number, clienteId: number) {
    vincular.mutate({ id, data: { clienteId } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["listarPixExtracoes"] });
        toast({ title: "Cliente vinculado!" });
      },
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <QrCode className="h-6 w-6 text-green-600" /> Extrator de PIX
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Boletos → Código PIX · Leia o QR Code de um boleto PDF e gere um link de pagamento para o cliente
        </p>
      </div>

      {/* Upload Area */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Adicionar novo boleto</CardTitle>
          <CardDescription>Apenas arquivos .PDF de boletos com QR Code PIX</CardDescription>
        </CardHeader>
        <CardContent>
          <div
            onDragEnter={handleDrag} onDragLeave={handleDrag}
            onDragOver={handleDrag} onDrop={handleDrop}
            onClick={() => !processando && inputRef.current?.click()}
            className={cn(
              "border-2 border-dashed rounded-xl flex flex-col items-center justify-center py-12 px-6 cursor-pointer transition-colors",
              dragActive ? "border-green-500 bg-green-50 dark:bg-green-900/20" : "border-muted-foreground/25 hover:border-green-400 hover:bg-green-50/50 dark:hover:bg-green-900/10",
              processando && "opacity-50 cursor-wait"
            )}
          >
            {processando ? (
              <>
                <Loader2 className="h-10 w-10 text-green-600 animate-spin mb-3" />
                <p className="font-medium text-muted-foreground">Processando boleto...</p>
                <p className="text-xs text-muted-foreground mt-1">Extraindo QR Code PIX</p>
              </>
            ) : (
              <>
                <div className="h-14 w-14 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center mb-3">
                  <Upload className="h-7 w-7 text-green-600" />
                </div>
                <p className="font-semibold">Clique para selecionar ou <span className="text-green-600">arraste e solte</span> o PDF aqui</p>
                <p className="text-xs text-muted-foreground mt-1">Apenas arquivos .PDF de boletos com QR Code PIX</p>
              </>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) processarPdf(f); }}
          />
        </CardContent>
      </Card>

      {/* Últimos Códigos Salvos */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-base">
            Últimos Códigos Salvos {extracoes?.length ? `(${extracoes.length})` : ""}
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
            {extracoes.map((item) => (
              <Card key={item.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="h-9 w-9 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-green-700 dark:text-green-400 font-bold text-sm flex-shrink-0">
                      {item.clienteNome?.[0]?.toUpperCase() ?? "?"}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm leading-tight">
                            {item.clienteNome ?? "Cliente não identificado"}
                          </p>
                          {item.referente && (
                            <p className="text-xs text-muted-foreground mt-0.5">{item.referente}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {item.valor != null && (
                            <Badge variant="secondary" className="text-xs font-mono">
                              {fmtMoeda(item.valor)}
                            </Badge>
                          )}
                          {item.vencimento && (
                            <Badge variant="outline" className="text-xs">
                              {fmtData(item.vencimento)}
                            </Badge>
                          )}
                          {item.parcela != null && (
                            <Badge variant="outline" className="text-xs">
                              {item.parcela}/{item.parcelaTotal ?? "?"}
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* Sugestão de cliente */}
                      {!item.clienteId && item.sugestaoClienteId && (
                        <div className="mt-2 flex items-center gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-1.5">
                          <Users className="h-3.5 w-3.5 text-amber-600 flex-shrink-0" />
                          <span className="text-xs text-amber-700 dark:text-amber-400">
                            Sugestão: <strong>{item.sugestaoClienteNome}</strong>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs text-amber-700 hover:bg-amber-100 ml-auto"
                            onClick={() => handleVincular(item.id, item.sugestaoClienteId!)}
                          >
                            Confirmar
                          </Button>
                        </div>
                      )}

                      {/* Código PIX (truncado) */}
                      <div className="mt-2 bg-muted/50 rounded-lg px-3 py-1.5">
                        <p className="text-xs font-mono text-muted-foreground truncate">
                          {item.pixCode}
                        </p>
                      </div>

                      {/* Ações */}
                      <div className="mt-3 flex items-center gap-2 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs gap-1"
                          onClick={() => copiarPix(item)}
                        >
                          {copiadoId === item.id
                            ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> Copiado</>
                            : <><Copy className="h-3.5 w-3.5" /> Copiar PIX</>
                          }
                        </Button>

                        <Button
                          variant="default"
                          size="sm"
                          className="h-7 text-xs gap-1 bg-green-600 hover:bg-green-700"
                          onClick={() => copiarLink(item.token)}
                        >
                          <Link2 className="h-3.5 w-3.5" /> Enviar link
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs gap-1"
                          onClick={() => window.open(getLinkPublico(item.token), "_blank")}
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Visualizar
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs gap-1 text-destructive hover:text-destructive ml-auto"
                          onClick={() => handleDeletar(item.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
