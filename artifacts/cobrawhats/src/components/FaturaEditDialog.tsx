import { useState, useEffect } from "react";
import { useUpdateFatura, useListClientes, Fatura } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerButton } from "@/components/DatePickerButton";
import { Save, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface FaturaEditDialogProps {
  fatura: Fatura | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function numStr(v: number | null | undefined): string {
  if (v == null) return "";
  return String(v);
}

function parseNum(v: string): number | undefined {
  const n = parseFloat(v.replace(",", "."));
  return isNaN(n) ? undefined : n;
}

function NumericInput({ label, prefix, value, onChange }: {
  label: string;
  prefix?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <div className="flex items-center gap-1">
        {prefix && <span className="text-xs text-muted-foreground shrink-0">{prefix}</span>}
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 text-xs px-2 w-full"
        />
      </div>
    </div>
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
    status: "pendente" as "pendente" | "atrasado" | "pago",
  });

  useEffect(() => {
    if (!fatura) return;
    setForm({
      descricao: fatura.descricao ?? "",
      numeroPedido: fatura.numeroPedido ?? "",
      numeroNfe: fatura.numeroNfe ?? "",
      emissao: fatura.emissao ?? "",
      vencimento: fatura.vencimento ?? "",
      valor: numStr(fatura.valor),
      descontoR: numStr(fatura.descontoR),
      abatimentoR: numStr(fatura.abatimentoR),
      multaPercent: numStr(fatura.multaPercent),
      multaR: numStr(fatura.multaR),
      jurosMensalPercent: numStr(fatura.jurosMensalPercent),
      jurosR: numStr(fatura.jurosR),
      acrescimoR: numStr(fatura.acrescimoR),
      pagoR: numStr(fatura.pagoR),
      dataPagamento: fatura.dataPagamento ? fatura.dataPagamento.slice(0, 10) : "",
      formaPagamento: fatura.formaPagamento ?? "",
      categoria: fatura.categoria ?? "",
      observacao: fatura.observacao ?? "",
      status: fatura.status,
    });
  }, [fatura]);

  const set = (key: keyof typeof form) => (val: string) =>
    setForm((p) => ({ ...p, [key]: val }));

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
          descontoR: parseNum(form.descontoR),
          abatimentoR: parseNum(form.abatimentoR),
          multaPercent: parseNum(form.multaPercent),
          multaR: parseNum(form.multaR),
          jurosMensalPercent: parseNum(form.jurosMensalPercent),
          jurosR: parseNum(form.jurosR),
          acrescimoR: parseNum(form.acrescimoR),
          pagoR: parseNum(form.pagoR),
          dataPagamento: form.dataPagamento || undefined,
          formaPagamento: form.formaPagamento || undefined,
          categoria: form.categoria || undefined,
          observacao: form.observacao || undefined,
          status: form.status,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["listFaturas"] });
          toast({ title: "Cobrança salva com sucesso." });
          onOpenChange(false);
        },
        onError: () => {
          toast({ title: "Erro ao salvar cobrança.", variant: "destructive" });
        },
      }
    );
  };

  if (!fatura) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="px-4 py-2 border-b bg-muted/40">
          <DialogTitle className="text-sm font-semibold">Cadastro da Cobrança</DialogTitle>
        </DialogHeader>

        {/* Action buttons */}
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

            {/* Referente */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">
                Referente ({form.descricao.length}/100)
              </Label>
              <Input
                value={form.descricao}
                onChange={(e) => set("descricao")(e.target.value)}
                maxLength={100}
                className="h-7 text-xs px-2"
                placeholder="Descrição / referente"
              />
            </div>

            {/* Datas + Valor */}
            <div className="grid grid-cols-3 gap-2">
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
                  <span className="text-xs text-muted-foreground">R$</span>
                  <Input value={form.valor} onChange={(e) => set("valor")(e.target.value)} className="h-7 text-xs px-2" />
                </div>
              </div>
            </div>

            {/* Descontos / Acréscimos */}
            <div className="border rounded-md p-3 space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <NumericInput label="(-) Desconto" prefix="R$" value={form.descontoR} onChange={set("descontoR")} />
                <NumericInput label="(-) Abatimento" prefix="R$" value={form.abatimentoR} onChange={set("abatimentoR")} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(+) Multa</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">%</span>
                    <Input value={form.multaPercent} onChange={(e) => set("multaPercent")(e.target.value)} className="h-7 text-xs px-2 w-20" />
                    <span className="text-xs text-muted-foreground">R$</span>
                    <Input value={form.multaR} onChange={(e) => set("multaR")(e.target.value)} className="h-7 text-xs px-2 flex-1" />
                  </div>
                </div>
                <div className="flex flex-col gap-0.5">
                  <Label className="text-[11px] text-muted-foreground">(+) Juros Mensal</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">%</span>
                    <Input value={form.jurosMensalPercent} onChange={(e) => set("jurosMensalPercent")(e.target.value)} className="h-7 text-xs px-2 w-20" />
                    <span className="text-xs text-muted-foreground">R$</span>
                    <Input value={form.jurosR} onChange={(e) => set("jurosR")(e.target.value)} className="h-7 text-xs px-2 flex-1" />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumericInput label="(+) Acréscimo" prefix="R$" value={form.acrescimoR} onChange={set("acrescimoR")} />
                <NumericInput label="(=) Valor Recebido" prefix="R$" value={form.pagoR} onChange={set("pagoR")} />
              </div>
            </div>

            {/* Pagamento */}
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Pagamento</Label>
                <DatePickerButton value={form.dataPagamento} onChange={set("dataPagamento")} placeholder="Data pgto." />
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Forma de Pagamento</Label>
                <Select value={form.formaPagamento} onValueChange={set("formaPagamento")}>
                  <SelectTrigger className="h-7 text-xs">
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
              </div>
              <div className="flex flex-col gap-0.5">
                <Label className="text-[11px] text-muted-foreground">Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm(p => ({ ...p, status: v as "pendente" | "atrasado" | "pago" }))}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pendente" className="text-xs">Pendente</SelectItem>
                    <SelectItem value="atrasado" className="text-xs">Atrasado</SelectItem>
                    <SelectItem value="pago" className="text-xs">Pago</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Categoria */}
            <div className="flex flex-col gap-0.5">
              <Label className="text-[11px] text-muted-foreground">Categoria</Label>
              <Input value={form.categoria} onChange={(e) => set("categoria")(e.target.value)} className="h-7 text-xs px-2" placeholder="Categoria" />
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

          <TabsContent value="cnab" className="p-4">
            <p className="text-xs text-muted-foreground">Configurações de carteira CNAB não disponíveis nesta versão.</p>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
