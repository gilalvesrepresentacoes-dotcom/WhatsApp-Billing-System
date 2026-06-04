import { useState, useEffect, useRef } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Copy, Check, ExternalLink, MessageCircle, RotateCcw,
  Settings2, ChevronDown, ChevronUp, Save, BookMarked,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  useGetConfiguracoes,
  useUpdateConfiguracoes,
  useCreateEnvio,
  getGetConfiguracoesQueryKey,
  type PixExtracao,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { DEFAULT_TEMPLATE_PIX, resolverTemplatePix } from "@/lib/mensagens";
import { cn } from "@/lib/utils";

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

function buildMensagem(item: PixExtracao, linkPublico: string, empresa: string, template: string): string {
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

const VAR_GROUPS_PIX = [
  {
    id: "cliente",
    label: "Cliente",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do pagador" },
      { key: "{primeiroNome}", desc: "Primeiro nome do pagador" },
    ],
  },
  {
    id: "pedido",
    label: "Pedido / PIX",
    color: "bg-green-50 text-green-700 border-green-200 hover:bg-green-100",
    vars: [
      { key: "{referente}", desc: "Referência do pedido (com parcela se houver)" },
      { key: "{pedido}", desc: "Referência sem parcela" },
      { key: "{parcelas}", desc: "Parcela atual/total — ex: 1/4" },
      { key: "{valor}", desc: "Valor da cobrança (R$)" },
      { key: "{vencimento}", desc: "Data de vencimento" },
      { key: "{emissao}", desc: "Data de emissão / extração" },
      { key: "{link}", desc: "Link público da página PIX" },
    ],
  },
  {
    id: "empresa",
    label: "Empresa",
    color: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
    vars: [
      { key: "{empresa}", desc: "Nome da empresa remetente" },
    ],
  },
];

function TemplateVarPicker({ onInsert }: { onInsert: (v: string) => void }) {
  const [openGroup, setOpenGroup] = useState<string | null>("pedido");
  return (
    <div className="border rounded-md divide-y text-xs">
      {VAR_GROUPS_PIX.map((group) => (
        <div key={group.id}>
          <button
            type="button"
            className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-muted/50 transition-colors font-medium text-muted-foreground"
            onClick={() => setOpenGroup(openGroup === group.id ? null : group.id)}
          >
            <span>{group.label}</span>
            {openGroup === group.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {openGroup === group.id && (
            <div className="px-3 pb-2 pt-1 flex flex-wrap gap-1.5">
              {group.vars.map(({ key, desc }) => (
                <button
                  key={key}
                  type="button"
                  title={desc}
                  onClick={() => onInsert(key)}
                  className={cn(
                    "font-mono px-1.5 py-0.5 rounded border text-[11px] transition-colors cursor-pointer",
                    group.color
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

type ModoTemplate = "padrao" | "personalizado";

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
  const updateConfig = useUpdateConfiguracoes();
  const createEnvio = useCreateEnvio();
  const queryClient = useQueryClient();

  const empresa = config?.nomeEmpresa ?? "Minha Empresa";
  const templateSalvo = config?.templatePix ?? "";
  // Modo ativo vem do campo booleano — não derivado de templatePix estar vazio
  const modoAtivo: ModoTemplate = config?.templatePixPersonalizado ? "personalizado" : "padrao";

  const [mensagem, setMensagem] = useState("");
  const [mensagemGerada, setMensagemGerada] = useState("");
  const [copied, setCopied] = useState(false);
  const [savedToHistory, setSavedToHistory] = useState(false);
  const [showConfirmSalvar, setShowConfirmSalvar] = useState(false);
  const [editandoModelo, setEditandoModelo] = useState(false);
  const [modoEdicao, setModoEdicao] = useState<ModoTemplate>("padrao");
  const [templateEdit, setTemplateEdit] = useState("");
  const templateTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Gera a mensagem com base no modo ativo salvo nas configurações
  useEffect(() => {
    if (!open) return;
    const tpl = modoAtivo === "personalizado" && templateSalvo.trim()
      ? templateSalvo
      : DEFAULT_TEMPLATE_PIX;
    const msg = buildMensagem(item, linkPublico, empresa, tpl);
    setMensagem(msg);
    setMensagemGerada(msg);
    setCopied(false);
    setSavedToHistory(false);
    setShowConfirmSalvar(false);
    setEditandoModelo(false);
  }, [open, item.id, empresa, linkPublico, modoAtivo, templateSalvo]);

  // Ao abrir o painel de edição, inicializa com o modo e texto atuais
  useEffect(() => {
    if (editandoModelo) {
      setModoEdicao(modoAtivo);
      setTemplateEdit(templateSalvo.trim() || DEFAULT_TEMPLATE_PIX);
    }
  }, [editandoModelo]);

  function handleModoChange(novo: ModoTemplate) {
    setModoEdicao(novo);
    // Não altera templateEdit ao trocar de modo — preserva o texto já digitado
    if (novo === "personalizado" && !templateEdit.trim()) {
      setTemplateEdit(templateSalvo.trim() || DEFAULT_TEMPLATE_PIX);
    }
  }

  function insertAtCursor(varStr: string) {
    const textarea = templateTextareaRef.current;
    if (!textarea) {
      setTemplateEdit((prev) => prev + varStr);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newVal = templateEdit.substring(0, start) + varStr + templateEdit.substring(end);
    setTemplateEdit(newVal);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + varStr.length, start + varStr.length);
    });
  }

  function handleSalvarModelo() {
    const payload =
      modoEdicao === "personalizado"
        ? { templatePixPersonalizado: true, templatePix: templateEdit }
        : { templatePixPersonalizado: false };

    updateConfig.mutate(
      { data: payload },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
          const descricao =
            modoEdicao === "personalizado"
              ? "Próximas mensagens usarão o modelo personalizado."
              : "Voltando ao modelo padrão. O modelo personalizado foi preservado.";
          toast({ title: "Modelo salvo!", description: descricao });
          setEditandoModelo(false);
        },
        onError: () => {
          toast({ title: "Erro ao salvar", variant: "destructive" });
        },
      }
    );
  }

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

  async function handleSalvarHistorico() {
    setShowConfirmSalvar(false);
    if (!item.faturaId) {
      toast({
        title: "Sem fatura vinculada",
        description: "Vincule esta extração a uma fatura para salvar no histórico.",
        variant: "destructive",
      });
      return;
    }
    const raw = (telefone ?? "").replace(/\D/g, "");
    const phone = raw ? (raw.startsWith("55") && raw.length >= 12 ? raw : `55${raw}`) : raw;
    try {
      await createEnvio.mutateAsync({
        data: {
          faturaId: item.faturaId,
          clienteNome: item.clienteNome ?? "Cliente",
          telefone: phone,
          tipoMensagem: "pix",
          mensagem,
          status: "enviado",
        },
      });
      setSavedToHistory(true);
      toast({ title: "Salvo no histórico!", description: "Mensagem registrada em Histórico de Envios." });
    } catch {
      toast({ title: "Erro ao salvar no histórico", variant: "destructive" });
    }
  }

  const isEditado = mensagem !== mensagemGerada;

  return (
    <>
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

          {/* Painel de edição do modelo */}
          <div className="border rounded-lg overflow-hidden">
            <button
              type="button"
              className="w-full flex items-center justify-between px-3 py-2 bg-muted/40 hover:bg-muted/70 transition-colors text-xs font-medium"
              onClick={() => setEditandoModelo((v) => !v)}
            >
              <span className="flex items-center gap-1.5">
                <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
                Modelo de mensagem
                <span className={cn(
                  "ml-1 px-1.5 py-0.5 rounded text-[10px] font-semibold",
                  modoAtivo === "personalizado"
                    ? "bg-green-100 text-green-700"
                    : "bg-gray-100 text-gray-500"
                )}>
                  {modoAtivo === "personalizado" ? "personalizado" : "padrão"}
                </span>
              </span>
              {editandoModelo ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {editandoModelo && (
              <div className="p-3 space-y-3 border-t bg-muted/20">

                {/* Seletor Padrão / Personalizado */}
                <div className="flex rounded-md border overflow-hidden text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => handleModoChange("padrao")}
                    className={cn(
                      "flex-1 py-1.5 transition-colors",
                      modoEdicao === "padrao"
                        ? "bg-white text-foreground"
                        : "bg-muted/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Padrão
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModoChange("personalizado")}
                    className={cn(
                      "flex-1 py-1.5 border-l transition-colors",
                      modoEdicao === "personalizado"
                        ? "bg-white text-foreground"
                        : "bg-muted/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Personalizado
                  </button>
                </div>

                {modoEdicao === "padrao" ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-muted-foreground">
                      Modelo original do sistema. Ao salvar, o modelo personalizado é preservado e pode ser reativado a qualquer momento.
                    </p>
                    <pre className="font-mono text-[11px] bg-muted/50 rounded-md p-3 whitespace-pre-wrap leading-relaxed text-muted-foreground border">
                      {DEFAULT_TEMPLATE_PIX}
                    </pre>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] text-muted-foreground">
                      Edite o modelo. Clique em uma variável para inserir no cursor.
                    </p>
                    <TemplateVarPicker onInsert={insertAtCursor} />
                    <Textarea
                      ref={templateTextareaRef}
                      value={templateEdit}
                      onChange={(e) => setTemplateEdit(e.target.value)}
                      rows={7}
                      className="font-mono text-xs resize-y"
                      placeholder={DEFAULT_TEMPLATE_PIX}
                    />
                    <button
                      type="button"
                      onClick={() => setTemplateEdit(DEFAULT_TEMPLATE_PIX)}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <RotateCcw className="h-3 w-3" /> Copiar modelo padrão
                    </button>
                  </div>
                )}

                <div className="flex justify-end pt-1 border-t">
                  <Button
                    size="sm"
                    className="gap-1.5 h-7 text-xs"
                    onClick={handleSalvarModelo}
                    disabled={updateConfig.isPending}
                  >
                    <Save className="h-3 w-3" />
                    {updateConfig.isPending ? "Salvando..." : "Salvar modelo"}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Mensagem atual */}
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
              rows={10}
              className="font-mono text-xs resize-none flex-1"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2 shrink-0 border-t">
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1 gap-2" onClick={handleCopy}>
              {copied
                ? <><Check className="h-4 w-4 text-green-600" /> Copiado!</>
                : <><Copy className="h-4 w-4" /> Copiar mensagem</>}
            </Button>
            <Button className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white" onClick={handleWhatsApp}>
              <ExternalLink className="h-4 w-4" /> Abrir no WhatsApp
            </Button>
          </div>
          <Button
            variant={savedToHistory ? "default" : "outline"}
            className={cn("w-full gap-2", savedToHistory && "bg-blue-600 hover:bg-blue-700 text-white")}
            onClick={() => {
              if (!item.faturaId) {
                toast({
                  title: "Sem fatura vinculada",
                  description: "Vincule esta extração a uma fatura para salvar no histórico.",
                  variant: "destructive",
                });
                return;
              }
              setShowConfirmSalvar(true);
            }}
            disabled={createEnvio.isPending || savedToHistory}
          >
            {savedToHistory
              ? <><Check className="h-4 w-4" /> Salvo no histórico</>
              : createEnvio.isPending
                ? <><BookMarked className="h-4 w-4 animate-pulse" /> Salvando...</>
                : <><BookMarked className="h-4 w-4" /> Salvar no histórico de envios</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Confirmação de salvar no histórico */}
    <Dialog open={showConfirmSalvar} onOpenChange={setShowConfirmSalvar}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Salvar no Histórico de Envios?</DialogTitle>
          <DialogDescription>
            Deseja registrar este envio no Histórico de Envios?
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2 pt-2">
          <Button variant="outline" className="flex-1" onClick={() => setShowConfirmSalvar(false)}>
            Não
          </Button>
          <Button
            className="flex-1 bg-green-600 hover:bg-green-700 text-white"
            onClick={handleSalvarHistorico}
            disabled={createEnvio.isPending}
          >
            {createEnvio.isPending ? "Salvando..." : "Sim, salvar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
