import { useState, useEffect, useCallback, useRef } from "react";
import { useUpdateFatura, Fatura, getListFaturasQueryKey, getGetDashboardStatsQueryKey, getGetFaturasPorStatusQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerButton } from "@/components/DatePickerButton";
import { Save, X, RotateCcw, CircleCheck, Lock, Unlock, Link as LinkIcon, CalendarClock, AlertTriangle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface FaturaEditDialogProps {
  fatura: Fatura | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function pNum(v: string): number {
  const n = parseFloat(v.replace(",", "."));
  return isNaN(n) ? 0 : n;
}

function numStr(v: number | null | undefined): string {
  if (v == null) return "";
  return String(v);
}

function parseNum(v: string): number | undefined {
  const n = parseFloat(v.replace(",", "."));
  return isNaN(n) ? undefined : n;
}

function parseInt2(v: string): number | undefined {
  const n = parseInt(v, 10);
  return isNaN(n) ? undefined : n;
}

function fmt2(v: number): string {
  return v.toFixed(2);
}

function toBRL(dot: string): string {
  if (!dot && dot !== "0") return "";
  const n = parseFloat(dot.replace(",", "."));
  if (isNaN(n)) return dot;
  return n.toFixed(2).replace(".", ",");
}

function fromBRL(display: string): string {
  const n = parseFloat(display.replace(",", "."));
  return isNaN(n) ? "" : String(n);
}

function BRLInput({
  value,
  onChange,
  className,
  placeholder,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const isFocused = useRef(false);
  const [display, setDisplay] = useState(() => toBRL(value));

  useEffect(() => {
    if (!isFocused.current) {
      setDisplay(toBRL(value));
    }
  }, [value]);

  return (
    <Input
      value={display}
      aria-label={ariaLabel}
      placeholder={placeholder ?? "0,00"}
      className={cn("h-7 text-xs px-2 w-full", className)}
      onFocus={() => { isFocused.current = true; }}
      onBlur={() => {
        isFocused.current = false;
        const n = parseFloat(display.replace(",", "."));
        const formatted = isNaN(n) ? "" : n.toFixed(2).replace(".", ",");
        setDisplay(formatted);
        onChange(isNaN(n) ? "" : String(n));
      }}
      onChange={(e) => {
        let raw = e.target.value.replace(/[^0-9,]/g, "");
        const parts = raw.split(",");
        if (parts.length > 2) raw = parts[0] + "," + parts.slice(1).join("");
        setDisplay(raw);
        onChange(fromBRL(raw));
      }}
    />
  );
}

export function FaturaEditDialog({ fatura, open, onOpenChange }: FaturaEditDialogProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const updateMutation = useUpdateFatura();

  const [form, setForm] = useState({
    descricao: "",
    numeroPedido: "",
    numeroNfe: "",
    emissao: "",
    vencimento: "",
    valor: "",
    descontoR: "",
    abatimentoR: "",
    multaPercent: "",
    multaR: "",
    jurosMensalPercent: "",
    jurosR: "",
    acrescimoR: "",
    pagoR: "",
    dataPagamento: "",
    formaPagamento: "",
    categoria: "",
    observacao: "",
    parcelaAtual: "",
    parcelaTotal: "",
    caixaConta: "",
    detalhePagamento: "",
    carteiraCnab: "",
    nossoNumero: "",
    numeroRemessa: "",
    dataRemessaCnab: "",
    descontoPagoAte: "",
    linkPagamento: "",
    status: "pendente" as "pendente" | "atrasado" | "pago" | "parcial",
  });

  const [pagoRManual, setPagoRManual] = useState(false);
  const [alterarCarteira, setAlterarCarteira] = useState(false);

  const calcTotal = useCallback((f: typeof form): string => {
    if (!f.dataPagamento) return "";
    const val = pNum(f.valor);
    const desc = pNum(f.descontoR);
    const abat = pNum(f.abatimentoR);
    const acres = pNum(f.acrescimoR);
    // Multa e juros só incidem se a data de pagamento é posterior ao vencimento
    const venc = f.vencimento ? new Date(f.vencimento + "T00:00:00") : null;
    const pago = new Date(f.dataPagamento + "T00:00:00");
    const atrasado = venc != null && pago > venc;
    const multa = atrasado ? pNum(f.multaR) : 0;
    const diasAtraso = atrasado && venc
      ? Math.round((pago.getTime() - venc.getTime()) / 86400000)
      : 0;
    const jurosFixo = pNum(f.jurosR);
    const juros = atrasado
      ? jurosFixo > 0
        ? jurosFixo
        : pNum(f.jurosMensalPercent) > 0
          ? val * pNum(f.jurosMensalPercent) / 100 * diasAtraso / 30
          : 0
      : 0;
    return fmt2(Math.max(0, val - desc - abat + multa + juros + acres));
  }, []);

  useEffect(() => {
    if (!fatura) return;
    const val = fatura.valor ?? 0;
    const multaPct = fatura.multaPercent ?? 0;
    // Multa em R$ continua sendo exibida para facilitar a edição, mas juros
    // mensais devem permanecer percentuais para continuarem crescendo com o atraso.
    const multaRVal = (fatura.multaR ?? 0) > 0 ? fatura.multaR! : (multaPct > 0 ? val * multaPct / 100 : 0);
    const baseForm = {
      descricao: fatura.descricao ?? "",
      numeroPedido: fatura.numeroPedido ?? "",
      numeroNfe: fatura.numeroNfe ?? "",
      emissao: fatura.emissao ?? "",
      vencimento: fatura.vencimento ?? "",
      valor: numStr(fatura.valor),
      descontoR: numStr(fatura.descontoR),
      abatimentoR: numStr(fatura.abatimentoR),
      multaPercent: numStr(fatura.multaPercent),
      multaR: fmt2(multaRVal),
      jurosMensalPercent: numStr(fatura.jurosMensalPercent),
      jurosR: (fatura.jurosR ?? 0) > 0 ? fmt2(fatura.jurosR!) : "",
      acrescimoR: numStr(fatura.acrescimoR),
      pagoR: numStr(fatura.pagoR),
      dataPagamento: fatura.dataPagamento ? fatura.dataPagamento.slice(0, 10) : "",
      formaPagamento: fatura.formaPagamento ?? "",
      categoria: fatura.categoria ?? "",
      observacao: fatura.observacao ?? "",
      parcelaAtual: (() => {
        const m = (fatura.descricao ?? "").match(/\bParcela\s+(\d+)\s*\/\s*(\d+)/i);
        return m ? m[1] : (fatura.parcelaAtual != null ? String(fatura.parcelaAtual) : "");
      })(),
      parcelaTotal: (() => {
        const m = (fatura.descricao ?? "").match(/\bParcela\s+(\d+)\s*\/\s*(\d+)/i);
        return m ? m[2] : (fatura.parcelaTotal != null ? String(fatura.parcelaTotal) : "");
      })(),
      caixaConta: fatura.caixaConta ?? fatura.carteiraCnab ?? "",
      detalhePagamento: fatura.detalhePagamento ?? "",
      carteiraCnab: fatura.carteiraCnab ?? "",
      nossoNumero: fatura.nossoNumero ?? "",
      numeroRemessa: fatura.numeroRemessa ?? "",
      dataRemessaCnab: fatura.dataRemessaCnab ?? "",
      descontoPagoAte: fatura.descontoPagoAte ?? "",
      linkPagamento: fatura.linkPagamento ?? "",
      status: fatura.status,
    };
    // Para faturas pagas usa o valor registrado; para as demais sempre recalcula
    // (multa/juros só entram se vencida — regra no calcTotal)
    const pagoRCalculado = calcTotal(baseForm);
    const pagoRFinal = fatura.status === "pago" && (fatura.pagoR ?? 0) > 0
      ? numStr(fatura.pagoR)
      : pagoRCalculado;
    setForm({ ...baseForm, pagoR: pagoRFinal });
    setPagoRManual(false);
    setAlterarCarteira(false);
  }, [fatura, calcTotal]);

  const set = (key: keyof typeof form) => (val: string) =>
    setForm((p) => ({ ...p, [key]: val }));

  const setDescricao = (val: string) => {
    setForm(prev => {
      const match = val.match(/\bParcela\s+(\d+)\s*\/\s*(\d+)/i);
      if (match) {
        return { ...prev, descricao: val, parcelaAtual: match[1], parcelaTotal: match[2] };
      }
      return { ...prev, descricao: val };
    });
  };

  const setMultaPercent = (pct: string) => {
    setForm(prev => {
      const val = pNum(prev.valor);
      // Se % foi zerado/apagado → zera R$ também; caso contrário recalcula
      const multaR = pct ? (val ? fmt2(val * pNum(pct) / 100) : prev.multaR) : "";
      const next = { ...prev, multaPercent: pct, multaR };
      if (!pagoRManual) return { ...next, pagoR: calcTotal(next) };
      return next;
    });
  };

  const setMultaR = (v: string) => {
    setForm(prev => {
      const next = { ...prev, multaR: v };
      if (!pagoRManual) return { ...next, pagoR: calcTotal(next) };
      return next;
    });
  };

  const setJurosMensalPercent = (pct: string) => {
    setForm(prev => {
      // Não preencher jurosR: quando o operador informa uma taxa mensal,
      // o servidor precisa continuar calculando o encargo pelos dias de atraso.
      // Se houver um valor em R$, ele foi informado manualmente e permanece fixo.
      const next = { ...prev, jurosMensalPercent: pct };
      if (!pagoRManual) return { ...next, pagoR: calcTotal(next) };
      return next;
    });
  };

  const setJurosR = (v: string) => {
    setForm(prev => {
      const next = { ...prev, jurosR: v };
      if (!pagoRManual) return { ...next, pagoR: calcTotal(next) };
      return next;
    });
  };

  const makeAutoCalcSetter = (key: "valor" | "descontoR" | "abatimentoR" | "acrescimoR") =>
    (v: string) => {
      setForm(prev => {
        let next = { ...prev, [key]: v };
        // Quando o valor principal muda, recalcula multa e juros em R$ a partir dos %
        if (key === "valor") {
          const novoVal = pNum(v);
          const multaPct = pNum(prev.multaPercent);
          if (multaPct > 0) next = { ...next, multaR: fmt2(novoVal * multaPct / 100) };
        }
        if (!pagoRManual) return { ...next, pagoR: calcTotal(next) };
        return next;
      });
    };

  const recalcular = () => {
    setPagoRManual(false);
    setForm(prev => ({ ...prev, pagoR: calcTotal(prev) }));
  };

  const setDataPagamento = (v: string) => {
    setPagoRManual(false);
    setForm(prev => {
      const status = (v ? "pago" : prev.status === "pago" ? "pendente" : prev.status) as typeof prev.status;
      const next = { ...prev, dataPagamento: v, status };
      return { ...next, pagoR: calcTotal(next) };
    });
  };

  const handleSave = () => {
    if (!fatura) return;
    updateMutation.mutate(
      {
        id: fatura.id,
        data: {
          descricao: form.descricao || undefined,
          numeroPedido: form.numeroPedido || undefined,
          numeroNfe: form.numeroNfe || undefined,
          emissao: form.emissao || undefined,
          vencimento: form.vencimento || undefined,
          valor: parseNum(form.valor),
          // Campos de ajuste: usar pNum para garantir que 0 seja enviado quando o campo
          // está vazio — parseNum("") retorna undefined e a API ignoraria o campo,
          // mantendo o valor antigo no banco mesmo quando o operador apagou.
          descontoR: pNum(form.descontoR),
          abatimentoR: pNum(form.abatimentoR),
          multaPercent: pNum(form.multaPercent),
          multaR: pNum(form.multaR),
          jurosMensalPercent: pNum(form.jurosMensalPercent),
          jurosR: pNum(form.jurosR),
          acrescimoR: pNum(form.acrescimoR),
          pagoR: form.pagoR ? parseNum(form.pagoR) : null,
          dataPagamento: form.dataPagamento || null,
          formaPagamento: form.formaPagamento || null,
          categoria: form.categoria || undefined,
          observacao: form.observacao || undefined,
          parcelaAtual: parseInt2(form.parcelaAtual),
          parcelaTotal: parseInt2(form.parcelaTotal),
          caixaConta: form.caixaConta || undefined,
          detalhePagamento: form.detalhePagamento || undefined,
          carteiraCnab: form.carteiraCnab || undefined,
          nossoNumero: form.nossoNumero || undefined,
          numeroRemessa: form.numeroRemessa || undefined,
          dataRemessaCnab: form.dataRemessaCnab || undefined,
          descontoPagoAte: form.descontoPagoAte || undefined,
          linkPagamento: form.linkPagamento || undefined,
          status: form.status,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListFaturasQueryKey() });
          qc.invalidateQueries({ queryKey: getGetDashboardStatsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetFaturasPorStatusQueryKey() });
          if (fatura?.pedidookPedidoId) {
            toast({
              title: "Cobrança salva (alteração temporária).",
              description: "Esta alteração será sobrescrita na próxima sincronização com o PedidoOk. Para uma mudança permanente, atualize o pedido no PedidoOk.",
            });
          } else {
            toast({ title: "Cobrança salva com sucesso." });
          }
          onOpenChange(false);
        },
        onError: () => {
          toast({ title: "Erro ao salvar cobrança.", variant: "destructive" });
        },
      }
    );
  };

  if (!fatura) return null;

  const valorCalc = calcTotal(form);
  const isOverridden = pagoRManual && form.pagoR !== valorCalc;

  // Valor atualizado: quanto seria cobrado se pago hoje (com multa/juros se vencida)
  const valorAtualizado = (() => {
    const base  = pNum(form.valor);
    const desc  = pNum(form.descontoR);
    const abat  = pNum(form.abatimentoR);
    const acres = pNum(form.acrescimoR);

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const venc = form.vencimento ? new Date(form.vencimento + "T00:00:00") : null;
    const estaVencida = venc !== null && venc < hoje;
    const diasAtraso  = estaVencida && venc
      ? Math.round((hoje.getTime() - venc.getTime()) / 86400000)
      : 0;

    let multa = 0;
    let juros  = 0;
    if (estaVencida) {
      const multaRVal = pNum(form.multaR);
      multa = multaRVal > 0 ? multaRVal : (pNum(form.multaPercent) > 0 ? base * pNum(form.multaPercent) / 100 : 0);
      const jurosRVal = pNum(form.jurosR);
      juros  = jurosRVal > 0
        ? jurosRVal
        : (pNum(form.jurosMensalPercent) > 0 ? base * pNum(form.jurosMensalPercent) / 100 * diasAtraso / 30 : 0);
    }

    const efetivo = Math.max(Math.round((base - desc - abat + multa + juros + acres) * 100) / 100, 0);
    return { valor: efetivo, estaVencida, diasAtraso };
  })();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-4 py-2 border-b bg-muted/40">
          <DialogTitle className="text-sm font-semibold">Cadastro da Cobrança</DialogTitle>
        </DialogHeader>

        <div className="flex gap-2 px-4 py-2 border-b bg-background">
          <Button size="sm" className="h-7 px-3 gap-1.5 text-xs" onClick={handleSave} disabled={updateMutation.isPending}>
            <Save className="h-3.5 w-3.5" />
            Salvar
          </Button>
          <Button size="sm" variant="outline" className="h-7 px-3 gap-1.5 text-xs" onClick={() => onOpenChange(false)}>
            <X className="h-3.5 w-3.5" />
            Cancelar
          </Button>
        </div>

        {fatura.pedidookPedidoId && (
          <div className="flex items-start gap-2 px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-500" />
            <p className="text-[11px] leading-relaxed">
              <span className="font-semibold">Alteração temporária.</span> Esta cobrança é sincronizada pelo PedidoOk. Qualquer edição feita aqui será sobrescrita na próxima sincronização diária.{" "}
              <span className="font-medium">Para uma alteração permanente, atualize o pedido diretamente no PedidoOk.</span>
            </p>
          </div>
        )}

        <Tabs defaultValue="cobranca">
          <TabsList className="w-full justify-start rounded-none border-b px-4 h-8 bg-background gap-0">
            <TabsTrigger value="cobranca" className="text-xs h-7 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:shadow-none">Cobrança</TabsTrigger>
            <TabsTrigger value="cnab" className="text-xs h-7 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:shadow-none">Carteira de Cobrança CNAB</TabsTrigger>
          </TabsList>

          <TabsContent value="cobranca" className="p-4 space-y-3 max-h-[72vh] overflow-y-auto">
            {/* Cliente */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">Cliente *</Label>
              <div className="flex items-center gap-2 px-2 py-1.5 border rounded-md bg-muted/30 text-xs">
                {fatura.clienteNome}
              </div>
            </div>

            {/* Pedido */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">Pedido</Label>
              <Input value={form.numeroPedido} onChange={(e) => set("numeroPedido")(e.target.value)} className="h-7 text-xs px-2" placeholder="Número do pedido" />
            </div>

            {/* NF-e */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">NF-e</Label>
              <Input value={form.numeroNfe} onChange={(e) => set("numeroNfe")(e.target.value)} className="h-7 text-xs px-2" placeholder="Número da nota fiscal" />
            </div>

            {/* Referente + Parcela */}
            <div className="flex gap-2 items-end">
              <div className="flex flex-col gap-0.5 flex-1">
                <Label className="text-[11px] text-muted-foreground">
                  Referente ({form.descricao.length}/100)
                </Label>
                <Input
                  value={form.descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  maxLength={100}
                  className="h-7 text-xs px-2"
                  placeholder="Descrição / referente"
                />
              </div>
              <div className="flex flex-col gap-0.5 shrink-0">
                <Label className="text-[11px] text-muted-foreground">Parcela</Label>
                <div className="flex items-center gap-1">
                  <Input
                    value={form.parcelaAtual}
                    onChange={(e) => set("parcelaAtual")(e.target.value.replace(/\D/g, ""))}
                    className="h-7 text-xs px-2 w-12 text-center"
                    placeholder="1"
                  />
                  <span className="text-xs text-muted-foreground">/</span>
                  <Input
                    value={form.parcelaTotal}
                    onChange={(e) => set("parcelaTotal")(e.target.value.replace(/\D/g, ""))}
                    className="h-7 text-xs px-2 w-12 text-center"
                    placeholder="1"
                  />
                </div>
              </div>
            </div>

            {/* Datas + Valor */}
            <div className="grid grid-cols-4 gap-2">
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Emissão *</Label>
                <DatePickerButton value={form.emissao} onChange={set("emissao")} placeholder="Emissão" />
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Vencimento *</Label>
                <DatePickerButton value={form.vencimento} onChange={set("vencimento")} placeholder="Vencimento" />
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Valor do documento *</Label>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground shrink-0">R$</span>
                  <BRLInput value={form.valor} onChange={makeAutoCalcSetter("valor")} />
                </div>
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className={cn("text-[11px]", valorAtualizado.estaVencida ? "text-orange-600 dark:text-orange-400 flex items-center gap-1" : "text-muted-foreground")}>
                  {valorAtualizado.estaVencida && <CalendarClock className="h-3 w-3 shrink-0" />}
                  Valor atualizado
                  {valorAtualizado.estaVencida && (
                    <span className="font-normal">({valorAtualizado.diasAtraso}d)</span>
                  )}
                </Label>
                <div className={cn(
                  "flex items-center gap-1 h-7 rounded-md border px-2 text-xs",
                  valorAtualizado.estaVencida
                    ? "bg-orange-50 border-orange-300 text-orange-800 dark:bg-orange-950/30 dark:border-orange-700 dark:text-orange-300 font-semibold"
                    : "bg-muted/50 border-border text-muted-foreground"
                )}>
                  <span className="shrink-0">R$</span>
                  <span>{valorAtualizado.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>

            {/* Descontos / Acréscimos */}
            <div className="border rounded-md p-3 space-y-2">
              {/* Desconto + Abatimento */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(-) Desconto</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground shrink-0">R$</span>
                    <BRLInput value={form.descontoR} onChange={makeAutoCalcSetter("descontoR")} />
                  </div>
                </div>
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(-) Abatimento</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground shrink-0">R$</span>
                    <BRLInput value={form.abatimentoR} onChange={makeAutoCalcSetter("abatimentoR")} />
                  </div>
                </div>
              </div>

              {/* Multa + Juros Mensal */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(+) Multa</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground shrink-0">%</span>
                    <Input
                      value={form.multaPercent}
                      onChange={(e) => setMultaPercent(e.target.value)}
                      className="h-7 text-xs px-2 w-20"
                      placeholder="0"
                    />
                    <span className="text-xs text-muted-foreground shrink-0">R$</span>
                    <BRLInput value={form.multaR} onChange={setMultaR} />
                  </div>
                </div>
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(+) Juros por atraso</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground shrink-0">% a.m.</span>
                    <Input
                      aria-label="Juros mensal (%)"
                      value={form.jurosMensalPercent}
                      onChange={(e) => setJurosMensalPercent(e.target.value)}
                      className="h-7 text-xs px-2 w-20"
                      placeholder="0"
                    />
                    <span className="text-[10px] text-muted-foreground shrink-0">ou R$ fixos</span>
                    <BRLInput
                      value={form.jurosR}
                      onChange={setJurosR}
                      aria-label="Juros fixo (R$)"
                    />
                  </div>
                  <p className="text-[10px] leading-tight text-muted-foreground">
                    Deixe o campo R$ fixos vazio para a taxa mensal crescer conforme os dias de atraso.
                  </p>
                </div>
              </div>

              {/* Acréscimo + Valor a Receber */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(+) Acréscimo</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground shrink-0">R$</span>
                    <BRLInput value={form.acrescimoR} onChange={makeAutoCalcSetter("acrescimoR")} />
                  </div>
                </div>

                {/* (=) Valor a Receber */}
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                    (=) Valor a Receber
                    {isOverridden && (
                      <button
                        type="button"
                        onClick={recalcular}
                        title={`Recalcular (calculado: R$ ${toBRL(valorCalc)})`}
                        className="ml-1 text-amber-500 hover:text-amber-600"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground shrink-0">R$</span>
                    <BRLInput
                      value={form.pagoR}
                      onChange={(v) => { setPagoRManual(true); set("pagoR")(v); }}
                      className={cn(
                        "font-medium",
                        !isOverridden && "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
                      )}
                    />
                  </div>
                  {isOverridden && (
                    <span className="text-[10px] text-amber-500">calculado: R$ {toBRL(valorCalc)}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Registro de Pagamento */}
            <div className="border rounded-md p-3 space-y-2">
              <div className="flex items-center gap-1.5 mb-1">
                <CircleCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-[11px] font-medium text-emerald-700">Registro de Pagamento</span>
                {form.dataPagamento && (
                  <span className="ml-auto text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">Pago</span>
                )}
              </div>

              {/* Data de Pagamento + Forma de Pagamento */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">
                    Data de Pagamento
                  </Label>
                  <DatePickerButton
                    value={form.dataPagamento}
                    onChange={setDataPagamento}
                    placeholder="Selecionar data"
                    clearable
                  />
                  {form.dataPagamento && (
                    <span className="text-[10px] text-emerald-600">Status será salvo como Pago</span>
                  )}
                  {!form.dataPagamento && fatura.dataPagamento && (
                    <span className="text-[10px] text-amber-500">Limpar desmarcará como pago</span>
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">Forma de Pagamento</Label>
                  <div className="flex items-center gap-1">
                    <Select value={form.formaPagamento} onValueChange={set("formaPagamento")}>
                      <SelectTrigger className="h-7 text-xs flex-1">
                        <SelectValue placeholder="Selecionar..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PIX" className="text-xs">PIX</SelectItem>
                        <SelectItem value="Boleto" className="text-xs">Boleto</SelectItem>
                        <SelectItem value="Cartão" className="text-xs">Cartão</SelectItem>
                        <SelectItem value="Transferência" className="text-xs">Transferência</SelectItem>
                        <SelectItem value="Dinheiro" className="text-xs">Dinheiro</SelectItem>
                        <SelectItem value="Cheque" className="text-xs">Cheque</SelectItem>
                      </SelectContent>
                    </Select>
                    {form.formaPagamento && (
                      <button
                        type="button"
                        onClick={() => set("formaPagamento")("")}
                        title="Limpar forma de pagamento"
                        className="h-7 w-7 flex items-center justify-center rounded border border-input bg-background hover:bg-destructive/10 hover:border-destructive/40 hover:text-destructive text-muted-foreground transition-colors shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Link de Pagamento */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                <LinkIcon className="h-3 w-3" /> Link de Pagamento (PIX / Boleto)
              </Label>
              <Input
                value={form.linkPagamento}
                onChange={(e) => set("linkPagamento")(e.target.value)}
                className="h-7 !text-xs px-2 font-mono"
                placeholder="https://... (preenchido automaticamente ao vincular PIX)"
              />
              {form.linkPagamento && (
                <span className="text-[10px] text-green-600">
                  ✓ Este link será usado no template Boleto/CNAB
                </span>
              )}
            </div>

            {/* Caixa/Conta + Categoria */}
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Caixa/Conta Corrente</Label>
                <Input
                  value={form.caixaConta}
                  onChange={(e) => set("caixaConta")(e.target.value)}
                  className="h-7 !text-xs px-2"
                  placeholder="Ex: Caixa, Bradesco..."
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Categoria</Label>
                <Input value={form.categoria} onChange={(e) => set("categoria")(e.target.value)} className="h-7 text-xs px-2" placeholder="Categoria" />
              </div>
            </div>

            {/* Detalhe do pagamento */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">
                Detalhe do Pagamento ({form.detalhePagamento.length}/100)
              </Label>
              <Input
                value={form.detalhePagamento}
                onChange={(e) => set("detalhePagamento")(e.target.value)}
                maxLength={100}
                className="h-7 text-xs px-2"
                placeholder="Detalhe do pagamento..."
              />
            </div>

            {/* Observação */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">
                Observação ({form.observacao.length}/2000)
              </Label>
              <Textarea
                value={form.observacao}
                onChange={(e) => set("observacao")(e.target.value)}
                maxLength={2000}
                rows={3}
                className="text-xs resize-none"
                placeholder="Observações..."
              />
            </div>
          </TabsContent>

          <TabsContent value="cnab" className="p-4 space-y-4">
            {/* Carteira de Cobrança CNAB */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Carteira de Cobrança CNAB
              </Label>
              <div className="flex items-center gap-2">
                <div className="flex-1 relative">
                  <Input
                    value={form.carteiraCnab}
                    onChange={(e) => set("carteiraCnab")(e.target.value)}
                    disabled={!alterarCarteira}
                    className="text-xs pr-8"
                    placeholder="Ex: 403 - BANCO CORA | CNAB: API | 64.829.793/0001-39"
                  />
                  {form.carteiraCnab && alterarCarteira && (
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => set("carteiraCnab")("")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Checkbox
                    id="alterar-carteira"
                    checked={alterarCarteira}
                    onCheckedChange={(v) => setAlterarCarteira(!!v)}
                  />
                  <Label htmlFor="alterar-carteira" className="text-xs cursor-pointer whitespace-nowrap">
                    Alterar a Carteira de Cobrança CNAB
                  </Label>
                </div>
              </div>
            </div>

            {/* Número do Documento + Desconto se pago até */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Número do Documento</Label>
                <div className="relative">
                  <Input
                    value={form.numeroPedido}
                    onChange={(e) => set("numeroPedido")(e.target.value)}
                    className="text-xs pr-8"
                    placeholder="Ex: 2071"
                  />
                  {form.numeroPedido && (
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => set("numeroPedido")("")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Conceder desconto se pago até</Label>
                <Input
                  type="date"
                  value={form.descontoPagoAte}
                  onChange={(e) => set("descontoPagoAte")(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            {/* Nosso Número + Número da Remessa + Data Remessa */}
            <div className="rounded-md border bg-muted/30 p-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Nosso Número</Label>
                  <Input
                    value={form.nossoNumero}
                    onChange={(e) => set("nossoNumero")(e.target.value)}
                    className="text-xs"
                    placeholder="Ex: 48297930182572444"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Número da Remessa</Label>
                  <Input
                    value={form.numeroRemessa}
                    onChange={(e) => set("numeroRemessa")(e.target.value)}
                    className="text-xs"
                    placeholder="—"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Data da geração da Remessa CNAB</Label>
                <Input
                  value={form.dataRemessaCnab}
                  onChange={(e) => set("dataRemessaCnab")(e.target.value)}
                  className="text-xs"
                  placeholder="Ex: 28/04/2026 08:44:04"
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
