import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCheck, Copy, MessageCircle, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  type Configuracoes,
  type Fatura,
  type ChavePix,
  useSalvarPixExtracao,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDate } from "@/lib/format";
import { gerarPixBrCodeComChaveSelecionada, labelTipoChave } from "@/lib/pix-brcode";

function numero(v: unknown): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function calcularValorPix(fatura: Fatura) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const vencimento = new Date(`${fatura.vencimento}T00:00:00`);
  const atrasada = vencimento < hoje && fatura.status !== "pago";
  const diasAtraso = atrasada
    ? Math.floor((hoje.getTime() - vencimento.getTime()) / 86400000)
    : 0;
  const valorOriginal = numero(fatura.valor);
  const desconto = numero(fatura.descontoR);
  const abatimento = numero(fatura.abatimentoR);
  const acrescimo = numero(fatura.acrescimoR);
  const multaFixa = numero(fatura.multaR);
  const multaPercentual = numero(fatura.multaPercent);
  const jurosFixo = numero(fatura.jurosR);
  const jurosMensal = numero(fatura.jurosMensalPercent);
  const multa = atrasada
    ? multaFixa > 0
      ? multaFixa
      : Math.round(valorOriginal * multaPercentual / 100 * 100) / 100
    : 0;
  const juros = atrasada
    ? jurosFixo > 0
      ? jurosFixo
      : Math.round(valorOriginal * jurosMensal / 100 * diasAtraso / 30 * 100) / 100
    : 0;
  const total = Math.round(
    Math.max(0, valorOriginal - desconto - abatimento + multa + juros + acrescimo) * 100
  ) / 100;
  return { valorOriginal, desconto, abatimento, multa, juros, acrescimo, total, diasAtraso };
}

interface Props {
  fatura: Fatura | null;
  config?: Configuracoes;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PixCopiaColaDialog({ fatura, config, open, onOpenChange }: Props) {
  const salvarPix = useSalvarPixExtracao();
  const [chaveIdx, setChaveIdx] = useState(0);
  const chaveIdxRef = useRef(0);
  const geracaoRef = useRef(0);
  const [brCode, setBrCode] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [linkPublico, setLinkPublico] = useState<string | null>(null);
  const [linkCopiado, setLinkCopiado] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const chaves = useMemo<ChavePix[]>(() => {
    if (!config?.chavesPixConfig) return [];
    try {
      return JSON.parse(config.chavesPixConfig) as ChavePix[];
    } catch {
      return [];
    }
  }, [config?.chavesPixConfig]);

  if (!fatura) return null;
  const invoice = fatura;

  const detalhes = calcularValorPix(invoice);
  const invalidarGeracao = () => {
    geracaoRef.current += 1;
    setSalvando(false);
  };
  const fechar = (nextOpen: boolean) => {
    if (!nextOpen) {
      invalidarGeracao();
      setBrCode(null);
      setCopiado(false);
      setLinkPublico(null);
      setLinkCopiado(false);
      chaveIdxRef.current = 0;
      setChaveIdx(0);
    }
    onOpenChange(nextOpen);
  };

  async function gerarCodigo() {
    const nomeEmpresa = (config?.nomeEmpresa ?? "EMPRESA").toUpperCase().slice(0, 25);
    const cidadeEmpresa = (config?.cidadeEmpresa ?? "CIDADE").toUpperCase().slice(0, 15);
    const txid = String(invoice.numeroPedido ?? invoice.id)
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 25) || "FAT";
    const cobranca = gerarPixBrCodeComChaveSelecionada(chaves, chaveIdxRef.current, {
      valor: detalhes.total,
      nomeRecebedor: nomeEmpresa,
      cidadeRecebedor: cidadeEmpresa,
      txid,
      descricao: (invoice.descricao ?? `Fatura ${invoice.id}`).slice(0, 72),
    });
    if (!cobranca) return;
    const codigo = cobranca.pixCode;
    const geracao = geracaoRef.current + 1;
    geracaoRef.current = geracao;
    setBrCode(codigo);
    setLinkPublico(null);
    setLinkCopiado(false);
    setSalvando(true);
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const saved = await salvarPix.mutateAsync({
        data: {
          pixCode: codigo,
          clienteNome: invoice.clienteNome ?? undefined,
          referente: invoice.numeroPedido ? `Pedido #${invoice.numeroPedido}` : `Fatura #${invoice.id}`,
          valor: detalhes.total,
          vencimento: invoice.vencimento ?? undefined,
          parcela: invoice.parcelaAtual ?? undefined,
          parcelaTotal: invoice.parcelaTotal ?? undefined,
        },
      });
      if (geracao === geracaoRef.current) {
        setLinkPublico(`${window.location.origin}${base}/pix/${saved.token}`);
      }
    } catch {
      // O código PIX continua disponível mesmo se o link público falhar.
    } finally {
      if (geracao === geracaoRef.current) {
        setSalvando(false);
      }
    }
  }

  const telefone = (invoice.clienteTelefone ?? "").replace(/\D/g, "");
  const primeiroNome = (invoice.clienteNome ?? "").split(" ")[0];
  const whatsappMessage = brCode
    ? encodeURIComponent(
        `Olá ${primeiroNome}, segue o *código PIX* para pagamento da sua fatura de *${formatCurrency(detalhes.total)}*:` +
        (linkPublico ? `\n\n*Checkout de Pagamentos 👇 Pix toque copie.*\n${linkPublico}` : "") +
        `\n\n*Ou cole o código abaixo no seu banco:*\n${brCode}\n\n_Abra seu banco → PIX → Pix Copia e Cola → cole o código._`
      )
    : "";

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-violet-600" />
            PIX Copia e Cola
          </DialogTitle>
          <DialogDescription>Gere o código PIX para este título.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="bg-muted/40 rounded-lg p-3 space-y-1 border">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Cliente</p>
            <p className="text-sm font-medium">{invoice.clienteNome ?? "—"}</p>
            {invoice.clienteTelefone && (
              <p className="text-xs text-muted-foreground">Tel: {invoice.clienteTelefone}</p>
            )}
          </div>

          <div className="bg-muted/40 rounded-lg p-3 space-y-2 border">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Detalhes do Título</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {invoice.numeroPedido && (
                <>
                  <span className="text-muted-foreground">Pedido</span>
                  <span className="font-medium">#{invoice.numeroPedido}</span>
                </>
              )}
              {invoice.parcelaAtual && invoice.parcelaTotal && (
                <>
                  <span className="text-muted-foreground">Parcela</span>
                  <span className="font-medium">{invoice.parcelaAtual}/{invoice.parcelaTotal}</span>
                </>
              )}
              <span className="text-muted-foreground">Vencimento</span>
              <span className="font-medium">{formatDate(invoice.vencimento)}</span>
              {detalhes.diasAtraso > 0 && (
                <>
                  <span className="text-muted-foreground">Dias em atraso</span>
                  <span className="font-medium text-orange-600">{detalhes.diasAtraso} dias</span>
                </>
              )}
              <span className="text-muted-foreground">Valor original</span>
              <span className="font-medium">{formatCurrency(detalhes.valorOriginal)}</span>
              {detalhes.multa > 0 && (
                <>
                  <span className="text-muted-foreground">Multa</span>
                  <span className="font-medium text-orange-600">+ {formatCurrency(detalhes.multa)}</span>
                </>
              )}
              {detalhes.juros > 0 && (
                <>
                  <span className="text-muted-foreground">Juros</span>
                  <span className="font-medium text-orange-600">+ {formatCurrency(detalhes.juros)}</span>
                </>
              )}
              {detalhes.acrescimo > 0 && (
                <>
                  <span className="text-muted-foreground">Acréscimo</span>
                  <span className="font-medium">+ {formatCurrency(detalhes.acrescimo)}</span>
                </>
              )}
              {detalhes.desconto > 0 && (
                <>
                  <span className="text-muted-foreground">Desconto</span>
                  <span className="font-medium text-green-600">- {formatCurrency(detalhes.desconto)}</span>
                </>
              )}
              {detalhes.abatimento > 0 && (
                <>
                  <span className="text-muted-foreground">Abatimento</span>
                  <span className="font-medium text-green-600">- {formatCurrency(detalhes.abatimento)}</span>
                </>
              )}
            </div>
            <div className="flex items-center justify-between pt-1 border-t">
              <span className="text-sm font-semibold">Total a receber</span>
              <span className={`text-lg font-bold ${detalhes.diasAtraso > 0 ? "text-orange-600" : "text-primary"}`}>
                {formatCurrency(detalhes.total)}
              </span>
            </div>
          </div>

          {chaves.length === 0 ? (
            <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md p-3">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>Nenhuma chave PIX cadastrada. Vá em <strong>Configurações → PIX</strong> para cadastrar.</span>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="select-chave-pix-avulso" className="text-xs font-medium">
                Chave PIX para cobrança
              </label>
              <select
                id="select-chave-pix-avulso"
                className="w-full text-sm border rounded-md px-3 py-2 bg-background"
                value={chaveIdx}
                onChange={(event) => {
                  const nextIdx = Number(event.target.value);
                  invalidarGeracao();
                  chaveIdxRef.current = nextIdx;
                  setChaveIdx(nextIdx);
                  setBrCode(null);
                  setLinkPublico(null);
                }}
              >
                {chaves.map((item, index) => (
                  <option key={index} value={index}>
                    {item.label} — {labelTipoChave(item.tipo)} · {item.valor}
                  </option>
                ))}
              </select>
            </div>
          )}

          {chaves.length > 0 && !brCode && (
            <Button className="w-full gap-2" disabled={salvando} onClick={gerarCodigo}>
              {salvando ? <><span className="animate-spin">⏳</span> Gerando...</> : <><QrCode className="h-4 w-4" /> Gerar Código PIX</>}
            </Button>
          )}

          {brCode && (
            <div className="space-y-3">
              <div className="flex justify-center p-3 bg-white rounded-lg border">
                <QRCodeSVG value={brCode} size={200} />
              </div>
              <div className="relative">
                <input
                  readOnly
                  value={brCode}
                  className="w-full text-xs font-mono border rounded-md px-3 py-2 pr-24 bg-muted/30 select-all"
                  onClick={(event) => event.currentTarget.select()}
                />
                <Button
                  size="sm"
                  variant={copiado ? "default" : "outline"}
                  className="absolute right-1 top-1 h-7 text-xs gap-1"
                  onClick={() => {
                    navigator.clipboard.writeText(brCode);
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 2500);
                  }}
                >
                  {copiado ? <CheckCheck className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiado ? "Copiado!" : "Copiar"}
                </Button>
              </div>

              {linkPublico && (
                <div className="space-y-1 border rounded-lg p-3 bg-green-50 border-green-200">
                  <p className="text-xs font-semibold text-green-800">🔗 Link de pagamento (para o cliente)</p>
                  <div className="flex gap-1">
                    <input
                      readOnly
                      value={linkPublico}
                      className="flex-1 text-xs font-mono border border-green-300 rounded-md px-2 py-1.5 bg-white select-all min-w-0"
                      onClick={(event) => event.currentTarget.select()}
                    />
                    <Button
                      size="sm"
                      variant={linkCopiado ? "default" : "outline"}
                      className={`h-8 text-xs gap-1 shrink-0 ${linkCopiado ? "bg-green-600 text-white" : "border-green-400 text-green-700 hover:bg-green-100"}`}
                      onClick={() => {
                        navigator.clipboard.writeText(linkPublico);
                        setLinkCopiado(true);
                        setTimeout(() => setLinkCopiado(false), 2500);
                      }}
                    >
                      {linkCopiado ? <CheckCheck className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {linkCopiado ? "Copiado!" : "Copiar link"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-green-700">O cliente abre este link e vê a página com QR Code + botão copiar</p>
                </div>
              )}

              {telefone && (
                <a
                  href={`https://wa.me/${telefone}?text=${whatsappMessage}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full bg-green-600 hover:bg-green-700 text-white text-sm font-medium py-2 px-4 rounded-md transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Enviar via WhatsApp
                </a>
              )}

              <Button
                variant="outline"
                size="sm"
                className="w-full text-xs gap-1"
                onClick={() => {
                  invalidarGeracao();
                  setBrCode(null);
                  setLinkPublico(null);
                  setLinkCopiado(false);
                }}
              >
                Gerar novamente
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}