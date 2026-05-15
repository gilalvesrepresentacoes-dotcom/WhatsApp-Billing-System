import { useState, useEffect } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Copy, Check, ExternalLink, MessageCircle, RotateCcw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useGetConfiguracoes, type PixExtracao } from "@workspace/api-client-react";
import { DEFAULT_TEMPLATE_PIX, resolverTemplatePix } from "@/lib/mensagens";

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch { /* fallback */ }
  try {
    const el = document.createElement("textarea");
    el.value = texto;
    el.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
    document.body.appendChild(el);
    el.focus(); el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch { return false; }
}

function fmtData(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

function fmtMoeda(v: number | null | undefined) {
  if (v == null) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

function buildMensagem(item: PixExtracao, linkPublico: string, empresa: string, templateCustom?: string | null): string {
  const nome = item.clienteNome ?? "Cliente";
  const primeiroNome = nome.split(" ")[0];
  const referente = item.referente ?? "—";
  const dataExtracao = item.createdAt
    ? new Date(item.createdAt).toLocaleDateString("pt-BR")
    : "—";
  const valor = fmtMoeda(item.valor);
  const vencimento = fmtData(item.vencimento);
  const parcelas = item.parcela != null
    ? `${item.parcela}/${item.parcelaTotal ?? "?"}`
    : "";
  const referenteComParcela = item.parcela != null
    ? `${referente} - Parcela ${item.parcela}/${item.parcelaTotal ?? "?"}`
    : referente;

  const template = templateCustom?.trim() || DEFAULT_TEMPLATE_PIX;

  return resolverTemplatePix(template, {
    nome,
    primeiroNome,
    empresa,
    referente: referenteComParcela,
    pedido: referente,
    valor,
    vencimento,
    emissao: dataExtracao,
    parcelas,
    link: linkPublico,
  });
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item: PixExtracao;
  linkPublico: string;
  telefone?: string | null;
}

export function MensagemPixDialog({ open, onOpenChange, item, linkPublico, telefone }: Props) {
  const { toast } = useToast();
  const { data: config } = useGetConfiguracoes();
  const empresa = config?.nomeEmpresa ?? "Minha Empresa";
  const templateCustom = config?.templatePix;

  const [mensagem, setMensagem] = useState("");
  const [mensagemGerada, setMensagemGerada] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const msg = buildMensagem(item, linkPublico, empresa, templateCustom);
    setMensagem(msg);
    setMensagemGerada(msg);
    setCopied(false);
  }, [open, item.id, empresa, linkPublico, templateCustom]);

  async function handleCopy() {
    const ok = await copiarTexto(mensagem);
    if (ok) {
      setCopied(true);
      toast({ title: "Mensagem copiada!" });
      setTimeout(() => setCopied(false), 2500);
    } else {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  }

  function handleWhatsApp() {
    const raw = (telefone ?? "").replace(/\D/g, "");
    const phone = raw ? (raw.startsWith("55") && raw.length >= 12 ? raw : `55${raw}`) : "";
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(mensagem)}`
      : `https://wa.me/?text=${encodeURIComponent(mensagem)}`;
    window.open(url, "_blank");
  }

  const isEditado = mensagem !== mensagemGerada;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-full max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-green-600" />
            Mensagem WhatsApp — PIX
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{item.clienteNome ?? "Cliente"}</span>
              {item.valor != null && <span className="ml-2">· {fmtMoeda(item.valor)}</span>}
              {item.vencimento && <span className="ml-2">· venc. {fmtData(item.vencimento)}</span>}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 overflow-y-auto flex-1 min-h-0">
          <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between shrink-0">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Mensagem</p>
              {isEditado && (
                <button
                  type="button"
                  onClick={() => setMensagem(mensagemGerada)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RotateCcw className="h-3 w-3" /> Restaurar
                </button>
              )}
            </div>
            <Textarea
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              rows={13}
              className="font-mono text-xs resize-none flex-1"
            />
            {templateCustom?.trim() ? (
              <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500" />
                Usando template personalizado das configurações
              </p>
            ) : (
              <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400" />
                Usando template padrão — personalize em Configurações → Templates PIX
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-2 pt-2 shrink-0 border-t">
          <Button variant="outline" className="flex-1 gap-2" onClick={handleCopy}>
            {copied
              ? <><Check className="h-4 w-4 text-green-600" /> Copiado!</>
              : <><Copy className="h-4 w-4" /> Copiar mensagem</>}
          </Button>
          <Button className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white" onClick={handleWhatsApp}>
            <ExternalLink className="h-4 w-4" /> Abrir no WhatsApp
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
