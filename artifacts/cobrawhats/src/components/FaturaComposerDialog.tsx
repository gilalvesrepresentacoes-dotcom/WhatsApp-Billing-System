import { useState, useEffect, useMemo } from "react";
import {
  type Fatura,
  useRegistrarHistoricoMensagem,
  useGetConfiguracoes,
  getListHistoricoMensagensQueryKey,
  useListFaturas,
  useCreateEnvio,
  getListEnviosQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  type TipoMensagem,
  type ParcelaInfo,
  gerarMensagemParaFatura,
  gerarMensagemAvisoVencimento,
  gerarMensagemPreventiva,
  gerarMensagemDiaVencimento,
  gerarMensagemAtrasoCurto,
  gerarMensagemNegociacao,
  gerarMensagemFormal,
  gerarMensagemCondicaoPagamento,
  resolverTemplate,
  TIPO_TEMPLATE_KEY,
} from "@/lib/mensagens";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Copy, Check, RotateCcw, ExternalLink, MessageCircle, Sparkles, BookTemplate } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const TIPOS: TipoMensagem[] = [
  "condicao_pagamento",
  "aviso_vencimento",
  "preventiva",
  "dia_vencimento",
  "atraso_curto",
  "negociacao",
  "formal",
];

const TIPO_LABELS: Record<TipoMensagem, string> = {
  condicao_pagamento: "Condição Pagamento",
  aviso_vencimento: "Aviso Vencimento",
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

const TIPO_COLORS: Record<TipoMensagem, string> = {
  condicao_pagamento: "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  aviso_vencimento:  "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  preventiva:        "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  dia_vencimento:    "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  atraso_curto:      "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  negociacao:        "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
  formal:            "border-border bg-background text-foreground hover:bg-muted hover:border-muted-foreground/40",
};

const TIPO_SELECTED: Record<TipoMensagem, string> = {
  condicao_pagamento: "bg-primary border-primary text-primary-foreground shadow-inner",
  aviso_vencimento:   "bg-primary border-primary text-primary-foreground shadow-inner",
  preventiva:         "bg-primary border-primary text-primary-foreground shadow-inner",
  dia_vencimento:     "bg-primary border-primary text-primary-foreground shadow-inner",
  atraso_curto:       "bg-primary border-primary text-primary-foreground shadow-inner",
  negociacao:         "bg-primary border-primary text-primary-foreground shadow-inner",
  formal:             "bg-primary border-primary text-primary-foreground shadow-inner",
};

function gerarPorTipoFallback(
  tipo: TipoMensagem,
  fatura: Fatura,
  nomeEmpresa: string,
  parcelas?: ParcelaInfo[]
): string {
  const link = fatura.linkPagamento ?? `https://pagamento.cobrawhats.com/pay/${fatura.id}`;
  const descricao = fatura.descricao ?? "Fatura";
  const dias = fatura.diasAtraso ?? 1;

  switch (tipo) {
    case "aviso_vencimento": {
      const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;
      return gerarMensagemAvisoVencimento(
        fatura.clienteNome,
        fatura.numeroPedido,
        fatura.parcelaAtual,
        fatura.parcelaTotal,
        emissao,
        fatura.valor,
        fatura.vencimento,
        link,
        nomeEmpresa
      );
    }
    case "condicao_pagamento": {
      const numeroPedido = fatura.numeroPedido ?? `#${fatura.id}`;
      const emissao = fatura.emissaoPedido ?? fatura.emissao ?? fatura.vencimento;
      const usarParcelas: ParcelaInfo[] =
        parcelas && parcelas.length > 0
          ? parcelas
          : [
              {
                vencimento: fatura.vencimento,
                valor: fatura.valor,
                numeroPedido: fatura.numeroPedido,
                parcelaAtual: fatura.parcelaAtual,
                parcelaTotal: fatura.parcelaTotal,
              },
            ];
      const total = usarParcelas.reduce((s, p) => s + p.valor, 0);
      return gerarMensagemCondicaoPagamento(
        fatura.clienteNome,
        numeroPedido,
        total,
        emissao,
        usarParcelas,
        nomeEmpresa
      );
    }
    case "preventiva":
      return gerarMensagemPreventiva(fatura.clienteNome, fatura.valor, fatura.vencimento, link, descricao, nomeEmpresa);
    case "dia_vencimento":
      return gerarMensagemDiaVencimento(fatura.clienteNome, fatura.valor, link, descricao, nomeEmpresa);
    case "atraso_curto":
      return gerarMensagemAtrasoCurto(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa);
    case "negociacao":
      return gerarMensagemNegociacao(fatura.clienteNome, fatura.valor, dias, link, descricao, nomeEmpresa);
    case "formal":
      return gerarMensagemFormal(fatura.clienteNome, fatura.valor, dias, descricao, nomeEmpresa);
  }
}

interface FaturaComposerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fatura: Fatura;
  nomeEmpresa?: string;
}

export function FaturaComposerDialog({
  open,
  onOpenChange,
  fatura,
  nomeEmpresa = "Minha Empresa",
}: FaturaComposerDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const registrar = useRegistrarHistoricoMensagem();

  const { data: config } = useGetConfiguracoes();
  const { data: todasFaturas } = useListFaturas({ clienteId: fatura.clienteId });

  const parcelasDoPedido = useMemo((): ParcelaInfo[] => {
    if (!todasFaturas || !fatura.numeroPedido) return [];
    return todasFaturas
      .filter((f) => f.numeroPedido === fatura.numeroPedido)
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
      .map((f) => ({
        vencimento: f.vencimento,
        valor: f.valor,
        numeroPedido: f.numeroPedido,
        parcelaAtual: f.parcelaAtual,
        parcelaTotal: f.parcelaTotal,
      }));
  }, [todasFaturas, fatura.numeroPedido]);

  const empresa = config?.nomeEmpresa ?? nomeEmpresa;

  /** Retorna { texto, usouTemplate } para um tipo */
  function calcMsg(tipo: TipoMensagem): { texto: string; usouTemplate: boolean } {
    const chave = TIPO_TEMPLATE_KEY[tipo] as keyof typeof config;
    const templateSalvo = config ? (config[chave] as string | null | undefined) : null;
    const parcelas = tipo === "condicao_pagamento" ? parcelasDoPedido : undefined;

    if (templateSalvo) {
      return { texto: resolverTemplate(templateSalvo, fatura, empresa, parcelas), usouTemplate: true };
    }
    return { texto: gerarPorTipoFallback(tipo, fatura, empresa, parcelas), usouTemplate: false };
  }

  const calcTipoAuto = (): TipoMensagem => {
    const { tipo } = gerarMensagemParaFatura(fatura, empresa);
    return tipo ?? "atraso_curto";
  };

  const [tipoAuto, setTipoAuto] = useState<TipoMensagem>(calcTipoAuto);
  const [tipoSelecionado, setTipoSelecionado] = useState<TipoMensagem>("condicao_pagamento");
  const [mensagem, setMensagem] = useState(() => calcMsg("condicao_pagamento").texto);
  const [mensagemGerada, setMensagemGerada] = useState(() => calcMsg("condicao_pagamento").texto);
  const [usouTemplate, setUsouTemplate] = useState(() => calcMsg(calcTipoAuto()).usouTemplate);
  const [copied, setCopied] = useState(false);
  const [showSalvarEnvio, setShowSalvarEnvio] = useState(false);
  const [salvandoEnvio, setSalvandoEnvio] = useState(false);

  const createEnvio = useCreateEnvio();

  // Reseta ao abrir o dialog
  useEffect(() => {
    if (!open) return;
    const t = calcTipoAuto();
    const { texto, usouTemplate: ut } = calcMsg("condicao_pagamento");
    setTipoAuto(t);
    setTipoSelecionado("condicao_pagamento");
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
    setCopied(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fatura.id]);

  // Regenera condição pagamento ao carregar parcelas
  useEffect(() => {
    if (!open || tipoSelecionado !== "condicao_pagamento") return;
    const { texto, usouTemplate: ut } = calcMsg("condicao_pagamento");
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parcelasDoPedido, open]);

  // Regenera ao carregar configurações (templates podem ter chegado depois)
  useEffect(() => {
    if (!open || !config) return;
    const { texto, usouTemplate: ut } = calcMsg(tipoSelecionado);
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, open]);

  function handleTipoChange(t: TipoMensagem) {
    const { texto, usouTemplate: ut } = calcMsg(t);
    setTipoSelecionado(t);
    setMensagem(texto);
    setMensagemGerada(texto);
    setUsouTemplate(ut);
  }

  function handleRestaurar() {
    setMensagem(mensagemGerada);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      setShowSalvarEnvio(true);
    } catch {
      toast({ title: "Erro ao copiar", variant: "destructive" });
    }
  }

  async function handleSalvarEnvio() {
    setSalvandoEnvio(true);
    try {
      await createEnvio.mutateAsync({
        data: {
          faturaId: fatura.id,
          clienteNome: fatura.clienteNome,
          telefone: fatura.clienteTelefone ?? "",
          tipoMensagem: tipoSelecionado,
          mensagem,
          status: "simulado",
        },
      });
      queryClient.invalidateQueries({ queryKey: getListEnviosQueryKey() });
      toast({ title: "Salvo!", description: "Registro salvo no Histórico de Envios." });
    } catch {
      toast({ title: "Erro ao salvar", variant: "destructive" });
    } finally {
      setSalvandoEnvio(false);
      setShowSalvarEnvio(false);
    }
  }

  function handleWhatsApp() {
    const phone = (fatura.clienteTelefone ?? "").replace(/\D/g, "");
    if (!phone) {
      toast({
        title: "Telefone não cadastrado",
        description: "Este cliente não possui telefone cadastrado.",
        variant: "destructive",
      });
      return;
    }
    const url = `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(mensagem)}`;
    window.open(url, "cobrawhats_whatsapp");

    registrar.mutate(
      {
        id: fatura.clienteId,
        data: {
          faturaId: fatura.id,
          tipoMensagem: tipoSelecionado,
          mensagem,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListHistoricoMensagensQueryKey(fatura.clienteId) });
        },
      }
    );
  }

  const isEditado = mensagem !== mensagemGerada;

  const statusHint =
    (fatura.diasAtraso ?? 0) > 0
      ? `${fatura.diasAtraso} dia(s) em atraso`
      : (fatura.diasParaVencer ?? null) != null
        ? `vence em ${fatura.diasParaVencer} dia(s)`
        : null;

  const parcelas = parcelasDoPedido;
  const condicaoHint =
    tipoSelecionado === "condicao_pagamento" && fatura.numeroPedido
      ? parcelas.length > 1
        ? `${parcelas.length} parcelas do Pedido ${fatura.numeroPedido}`
        : parcelas.length === 1
          ? `Pedido ${fatura.numeroPedido} — parcela única`
          : null
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-full max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-green-600" />
            Mensagem WhatsApp
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm">
              <span className="font-semibold text-foreground">{fatura.clienteNome}</span>
              <span className="text-muted-foreground">
                {" · "}Fatura #{fatura.id}
              </span>
              {fatura.clienteTelefone && (
                <span className="text-muted-foreground text-xs ml-1">
                  · {fatura.clienteTelefone}
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0 pr-1">
          {/* Seletor de tipo */}
          <div className="space-y-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Tipo de mensagem
              </p>
              {statusHint && (
                <span className="text-xs text-muted-foreground">— {statusHint}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {TIPOS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTipoChange(t)}
                  className={cn(
                    "flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium border transition-all shadow-md active:shadow-inner",
                    tipoSelecionado === t
                      ? TIPO_SELECTED[t]
                      : TIPO_COLORS[t],
                  )}
                >
                  {t === tipoAuto && (
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {TIPO_LABELS[t]}
                </button>
              ))}
            </div>
            {condicaoHint && (
              <p className="text-xs text-emerald-700 flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {condicaoHint}
              </p>
            )}
            {!condicaoHint && statusHint && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Sparkles className="h-3 w-3 inline" />
                Tipo sugerido automaticamente com base no status da fatura
              </p>
            )}
          </div>

          {/* Textarea editável */}
          <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Mensagem
                </p>
                {usouTemplate ? (
                  <span className="inline-flex items-center gap-1 text-xs bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full">
                    <BookTemplate className="h-3 w-3" />
                    Template personalizado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                    Padrão do sistema
                  </span>
                )}
              </div>
              {isEditado && (
                <button
                  type="button"
                  onClick={handleRestaurar}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurar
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

        {/* Ações */}
        <div className="flex gap-2 pt-2 shrink-0 border-t">
          <Button
            onClick={handleCopy}
            variant="outline"
            className="flex-1 gap-2"
          >
            {copied ? (
              <Check className="h-4 w-4 text-green-600" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copied ? "Copiado!" : "Copiar"}
          </Button>
          <Button
            onClick={handleWhatsApp}
            className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white"
          >
            <ExternalLink className="h-4 w-4" />
            Abrir no WhatsApp Web
          </Button>
        </div>
      </DialogContent>

      {/* Dialog de confirmação para salvar no histórico */}
      <Dialog open={showSalvarEnvio} onOpenChange={setShowSalvarEnvio}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Salvar no Histórico de Envios?</DialogTitle>
            <DialogDescription>
              Deseja registrar este envio no Histórico de Envios?
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setShowSalvarEnvio(false)}
              disabled={salvandoEnvio}
            >
              Não
            </Button>
            <Button
              className="flex-1 bg-green-600 hover:bg-green-700 text-white"
              onClick={handleSalvarEnvio}
              disabled={salvandoEnvio}
            >
              {salvandoEnvio ? "Salvando..." : "Sim, salvar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
