import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetConfiguracoes, 
  useUpdateConfiguracoes,
  getGetConfiguracoesQueryKey,
  useGetAuthStatus,
  useAlterarSenha,
  useRemoverSenha,
} from "@workspace/api-client-react";
import { clearAuthToken } from "@/components/auth-guard";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Info, AlertTriangle, Save, RotateCcw, Eye, ChevronDown, ChevronUp, DatabaseBackup, ShieldCheck, ShieldOff, Lock } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MensagemDialog } from "@/components/MensagemDialog";
import { cn } from "@/lib/utils";

const VAR_GROUPS = [
  {
    id: "cliente",
    label: "Cliente",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do cliente" },
      { key: "{cnpj}", desc: "CPF / CNPJ" },
      { key: "{codigo}", desc: "Código externo" },
      { key: "{cidade}", desc: "Cidade" },
      { key: "{estado}", desc: "Estado (UF)" },
      { key: "{telefone}", desc: "Telefone" },
    ],
  },
  {
    id: "fatura",
    label: "Fatura",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
    vars: [
      { key: "{valor}", desc: "Valor da fatura (R$)" },
      { key: "{descricao}", desc: "Descrição da fatura" },
      { key: "{link}", desc: "Link de pagamento" },
      { key: "{pedido}", desc: "Número do pedido" },
      { key: "{nfe}", desc: "Número NF-e" },
      { key: "{vendedor}", desc: "Vendedor responsável" },
      { key: "{representada}", desc: "Empresa representada" },
      { key: "{formaPagamento}", desc: "Forma de pagamento" },
      { key: "{categoria}", desc: "Categoria" },
      { key: "{parcelas}", desc: "Parcela atual/total (ex: 2/3)" },
      { key: "{observacao}", desc: "Observação da fatura" },
    ],
  },
  {
    id: "datas",
    label: "Datas",
    color: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100",
    vars: [
      { key: "{vencimento}", desc: "Data de vencimento" },
      { key: "{emissao}", desc: "Data de emissão" },
      { key: "{dias}", desc: "Dias em atraso" },
      { key: "{diasParaVencer}", desc: "Dias até o vencimento" },
    ],
  },
  {
    id: "financeiro",
    label: "Financeiro",
    color: "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100",
    vars: [
      { key: "{multa}", desc: "Multa (R$)" },
      { key: "{multaPercent}", desc: "Percentual de multa" },
      { key: "{juros}", desc: "Juros (R$)" },
      { key: "{jurosMensalPercent}", desc: "Juros mensal (%)" },
      { key: "{acrescimo}", desc: "Acréscimo (R$)" },
      { key: "{abatimento}", desc: "Abatimento (R$)" },
      { key: "{desconto}", desc: "Desconto à vista 10% (R$)" },
      { key: "{parcela}", desc: "Valor de parcela em 3x (R$)" },
      { key: "{valorAtualizado}", desc: "Total com multa e juros (R$)" },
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

const DEFAULTS_TEMPLATE: Record<string, string> = {
  templatePreventiva: `PREVISAO DE VENCIMENTO\n\nOla {nome},\n\nLembramos que sua fatura {descricao} no valor de {valor} vence em {vencimento}.\n\nPague antecipadamente:\n{link}\n\nDica: Pagamento antecipado evita esquecimentos e multas.\n\n---\n{empresa} - Cuidando do seu credito`,
  templateDiaVencimento: `HOJE E O DIA DO VENCIMENTO\n\n{nome}, sua fatura {descricao} de {valor} vence HOJE!\n\nPague agora:\n{link}\n\nAgradecemos pela preferencia!\n\n---\n{empresa}`,
  templateAtrasoCurto: `FATURA EM ATRASO\n\n{nome}, sua fatura {descricao} de {valor} esta ha {dias} dia(s) em atraso.\n\nRegularize agora:\n{link}\n\nMulta atual: {multa} ({multaPercent})\n\nSe ja pagou, desconsidere esta mensagem.\n\n---\n{empresa} - Evite juros`,
  templateNegociacao: `OPORTUNIDADE DE RENEGOCIACAO\n\n{nome}, sua fatura {descricao} de {valor} esta ha {dias} dias em atraso.\n\nPara evitar restricoes no CPF, oferecemos:\n\nOPCAO 1: A vista com 10% OFF - {desconto}\nOPCAO 2: Parcelamento em 3x - {parcela}/mes\n\nRenegocie agora: {link}\n\n---\n{empresa} - Boa fe sempre`,
  templateFormal: `COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) {nome},\n\nSua divida referente a {descricao} no valor original de {valor} esta ha {dias} dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: {valorAtualizado}\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\n{empresa} - Recuperacao de Credito`,
};

const EXEMPLO_VARS: Record<string, string> = {
  nome: "João Silva",
  cnpj: "123.456.789-00",
  codigo: "CLI-2085",
  cidade: "Montes Claros",
  estado: "MG",
  telefone: "5538991234567",
  empresa: "Sabbath Distribuidora Ltda",
  valor: "R$ 1.250,00",
  descricao: "Parcela 2/3 - Fornecimento Mensal",
  link: "https://pagamento.cobrawhats.com/pay/123",
  pedido: "2085",
  nfe: "NF-12345",
  vendedor: "Gil Alves",
  representada: "Sabbath Profissional Moc",
  formaPagamento: "PIX",
  categoria: "Revenda de mercadoria",
  parcelas: "2/3",
  observacao: "Cliente preferencial - aguarda contato",
  vencimento: "15/05/2026",
  emissao: "15/04/2026",
  dias: "5",
  diasParaVencer: "3",
  multa: "R$ 25,00",
  multaPercent: "2%",
  juros: "R$ 12,50",
  jurosMensalPercent: "1%",
  acrescimo: "R$ 5,00",
  abatimento: "R$ 0,00",
  desconto: "R$ 1.125,00",
  parcela: "R$ 416,67",
  valorAtualizado: "R$ 1.287,50",
};

function previewTemplate(template: string): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => EXEMPLO_VARS[key] ?? `{${key}}`);
}

const TEMPLATE_LABELS: Record<string, string> = {
  templatePreventiva: "Preventiva",
  templateDiaVencimento: "Dia do Vencimento",
  templateAtrasoCurto: "Atraso Curto",
  templateNegociacao: "Negociação",
  templateFormal: "Formal",
};

const TEMPLATE_COLORS: Record<string, string> = {
  templatePreventiva: "bg-blue-100 text-blue-800",
  templateDiaVencimento: "bg-amber-100 text-amber-800",
  templateAtrasoCurto: "bg-orange-100 text-orange-800",
  templateNegociacao: "bg-purple-100 text-purple-800",
  templateFormal: "bg-red-100 text-red-800",
};

const configSchema = z.object({
  nomeEmpresa: z.string().min(2, "Nome da empresa é obrigatório"),
  whatsappApiUrl: z.string().url("URL inválida").optional().or(z.literal("")),
  whatsappToken: z.string().optional().or(z.literal("")),
  numeroWhatsapp: z.string().optional().or(z.literal("")),
  horarioEnvio1: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  horarioEnvio2: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  ativo: z.boolean(),
  templatePreventiva: z.string().optional().or(z.literal("")),
  templateDiaVencimento: z.string().optional().or(z.literal("")),
  templateAtrasoCurto: z.string().optional().or(z.literal("")),
  templateNegociacao: z.string().optional().or(z.literal("")),
  templateFormal: z.string().optional().or(z.literal("")),
  backupAtivo: z.boolean(),
  backupHorario: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  backupRetencaoDias: z.coerce.number().int().min(1).max(365),
});

type ConfigFormValues = z.infer<typeof configSchema>;
type TemplateKey = "templatePreventiva" | "templateDiaVencimento" | "templateAtrasoCurto" | "templateNegociacao" | "templateFormal";

function VarGroupPicker({ onInsert }: { onInsert: (v: string) => void }) {
  const [openGroup, setOpenGroup] = useState<string | null>("cliente");

  return (
    <div className="border rounded-md divide-y text-xs">
      {VAR_GROUPS.map((group) => (
        <div key={group.id}>
          <button
            type="button"
            className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-muted/50 transition-colors font-medium text-muted-foreground"
            onClick={() => setOpenGroup(openGroup === group.id ? null : group.id)}
          >
            <span>{group.label}</span>
            {openGroup === group.id
              ? <ChevronUp className="w-3 h-3" />
              : <ChevronDown className="w-3 h-3" />
            }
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

function TemplateEditor({
  fieldKey,
  value,
  onChange,
}: {
  fieldKey: TemplateKey;
  value: string;
  onChange: (v: string) => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const currentText = value || DEFAULTS_TEMPLATE[fieldKey];

  const insertAtCursor = (varStr: string) => {
    const textarea = textareaRef.current;
    const base = value || DEFAULTS_TEMPLATE[fieldKey];
    if (!textarea) {
      onChange(base + varStr);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newVal = base.substring(0, start) + varStr + base.substring(end);
    onChange(newVal);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + varStr.length, start + varStr.length);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs text-muted-foreground">
          Clique em uma variável para inserir no cursor. Passe o mouse para ver a descrição.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-xs h-7 shrink-0"
          onClick={() => setPreviewOpen(true)}
        >
          <Eye className="h-3.5 w-3.5" />
          Visualizar
        </Button>
      </div>

      <VarGroupPicker onInsert={insertAtCursor} />

      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={DEFAULTS_TEMPLATE[fieldKey]}
        rows={8}
        className="font-mono text-xs resize-y"
      />
      <p className="text-xs text-muted-foreground">
        Deixe em branco para usar o template padrão.
      </p>

      <MensagemDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        titulo={`Pré-visualização — ${TEMPLATE_LABELS[fieldKey]}`}
        destinatario="João Silva"
        telefone="5511987654321"
        mensagem={previewTemplate(currentText)}
      />
    </div>
  );
}

export default function Configuracoes() {
  const { data: config, isLoading } = useGetConfiguracoes();
  const updateConfig = useUpdateConfiguracoes();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const initialized = useRef(false);

  const form = useForm<ConfigFormValues>({
    resolver: zodResolver(configSchema),
    defaultValues: {
      nomeEmpresa: "",
      whatsappApiUrl: "",
      whatsappToken: "",
      numeroWhatsapp: "",
      horarioEnvio1: "09:00",
      horarioEnvio2: "15:00",
      ativo: false,
      templatePreventiva: "",
      templateDiaVencimento: "",
      templateAtrasoCurto: "",
      templateNegociacao: "",
      templateFormal: "",
      backupAtivo: true,
      backupHorario: "06:00",
      backupRetencaoDias: 30,
    },
  });

  useEffect(() => {
    if (config && !initialized.current) {
      initialized.current = true;
      form.reset({
        nomeEmpresa: config.nomeEmpresa,
        whatsappApiUrl: config.whatsappApiUrl || "",
        whatsappToken: config.whatsappToken || "",
        numeroWhatsapp: config.numeroWhatsapp || "",
        horarioEnvio1: config.horarioEnvio1,
        horarioEnvio2: config.horarioEnvio2,
        ativo: config.ativo,
        templatePreventiva: config.templatePreventiva || "",
        templateDiaVencimento: config.templateDiaVencimento || "",
        templateAtrasoCurto: config.templateAtrasoCurto || "",
        templateNegociacao: config.templateNegociacao || "",
        templateFormal: config.templateFormal || "",
        backupAtivo: config.backupAtivo ?? true,
        backupHorario: config.backupHorario ?? "06:00",
        backupRetencaoDias: config.backupRetencaoDias ?? 30,
      });
    }
  }, [config, form]);

  const onSubmit = (values: ConfigFormValues) => {
    const data = {
      ...values,
      templatePreventiva: values.templatePreventiva || undefined,
      templateDiaVencimento: values.templateDiaVencimento || undefined,
      templateAtrasoCurto: values.templateAtrasoCurto || undefined,
      templateNegociacao: values.templateNegociacao || undefined,
      templateFormal: values.templateFormal || undefined,
    };
    updateConfig.mutate(
      { data },
      {
        onSuccess: () => {
          toast({ title: "Configurações salvas", description: "As alterações foram aplicadas com sucesso." });
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
        },
        onError: () => {
          toast({ title: "Erro", description: "Não foi possível salvar as configurações.", variant: "destructive" });
        }
      }
    );
  };

  const hasToken = !!form.watch("whatsappToken");

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <Skeleton className="h-10 w-48 mb-2" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Card>
          <CardHeader><Skeleton className="h-6 w-32" /></CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  const TEMPLATE_KEYS: TemplateKey[] = [
    "templatePreventiva",
    "templateDiaVencimento",
    "templateAtrasoCurto",
    "templateNegociacao",
    "templateFormal",
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Configurações</h2>
        <p className="text-muted-foreground">Gerencie as preferências da empresa, integração com WhatsApp e templates de mensagem.</p>
      </div>

      {!hasToken && (
        <Alert variant="default" className="bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Modo de Simulação Ativo</AlertTitle>
          <AlertDescription>
            O Token do WhatsApp não está configurado. O sistema funcionará em modo de simulação (nenhuma mensagem real será enviada).
          </AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Geral</CardTitle>
              <CardDescription>Informações básicas da sua empresa.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="nomeEmpresa"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome da Empresa</FormLabel>
                    <FormControl>
                      <Input placeholder="Minha Empresa LTDA" {...field} data-testid="input-config-nome" />
                    </FormControl>
                    <FormDescription>Será usado como remetente nas mensagens ({"{empresa}"}).</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="horarioEnvio1"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário de Envio 1 (Manhã)</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} data-testid="input-config-hora1" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="horarioEnvio2"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário de Envio 2 (Tarde)</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} data-testid="input-config-hora2" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="ativo"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm mt-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Automação Ativa</FormLabel>
                      <FormDescription>
                        Ativa ou desativa o envio automático de mensagens nos horários configurados.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-config-ativo"
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Integração WhatsApp API</CardTitle>
              <CardDescription>Credenciais para envio real de mensagens.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="whatsappToken"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Token de Acesso</FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="Token Bearer da API do WhatsApp" {...field} data-testid="input-config-token" />
                    </FormControl>
                    <FormDescription>Deixe em branco para usar o Modo de Simulação.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="whatsappApiUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL da API</FormLabel>
                      <FormControl>
                        <Input placeholder="https://api.whatsapp.com/v1/..." {...field} data-testid="input-config-url" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="numeroWhatsapp"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone Number ID</FormLabel>
                      <FormControl>
                        <Input placeholder="ID do número remetente" {...field} data-testid="input-config-phoneid" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="bg-muted p-4 rounded-md flex items-start gap-3 text-sm text-muted-foreground mt-4">
                <Info className="h-5 w-5 text-primary flex-shrink-0" />
                <p>
                  Para configurar o envio real, você precisa de uma conta de desenvolvedor do Meta (Facebook) e acesso à WhatsApp Business API.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Templates de Mensagem</CardTitle>
              <CardDescription>
                Personalize cada tipo de mensagem. Clique nas variáveis para inserir no cursor. Hover para ver a descrição.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="templatePreventiva">
                <TabsList className="flex flex-wrap h-auto gap-1 mb-4">
                  {TEMPLATE_KEYS.map((key) => {
                    const hasCustom = !!form.watch(key);
                    return (
                      <TabsTrigger key={key} value={key} className="gap-1.5 text-xs">
                        {TEMPLATE_LABELS[key]}
                        {hasCustom && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" title="Customizado" />
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>

                {TEMPLATE_KEYS.map((key) => (
                  <TabsContent key={key} value={key}>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="secondary" className={TEMPLATE_COLORS[key]}>
                          {TEMPLATE_LABELS[key]}
                        </Badge>
                        {form.watch(key) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="gap-1.5 text-xs h-7 text-muted-foreground hover:text-foreground"
                            onClick={() => form.setValue(key, "")}
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restaurar padrão
                          </Button>
                        )}
                      </div>
                      <FormField
                        control={form.control}
                        name={key}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <TemplateEditor
                                fieldKey={key}
                                value={field.value ?? ""}
                                onChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            </CardContent>
            <CardFooter className="border-t bg-muted/50 px-6 py-4">
              <Button type="submit" disabled={updateConfig.isPending} className="ml-auto" data-testid="button-salvar-config">
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Salvando..." : "Salvar Configurações"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DatabaseBackup className="h-5 w-5 text-primary" />
                Backup Automático
              </CardTitle>
              <CardDescription>
                Configure o backup diário automático dos seus dados. O backup também é criado na primeira vez que o app é acessado no dia.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="backupAtivo"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Backup Automático Ativo</FormLabel>
                      <FormDescription>
                        Cria um backup automaticamente no horário configurado e na primeira abertura do dia.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="backupHorario"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário do Backup Agendado</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} />
                      </FormControl>
                      <FormDescription>O servidor criará um backup neste horário, se ativo.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="backupRetencaoDias"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Retenção (dias)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={1}
                          max={365}
                          {...field}
                          onChange={(e) => field.onChange(Number(e.target.value))}
                        />
                      </FormControl>
                      <FormDescription>Backups mais antigos que este período serão excluídos automaticamente.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="bg-muted p-4 rounded-md flex items-start gap-3 text-sm text-muted-foreground">
                <Info className="h-5 w-5 text-primary flex-shrink-0" />
                <p>
                  Os backups armazenam todos os clientes e faturas em formato JSON. Acesse a página <strong>Backups</strong> para ver o histórico, baixar ou excluir backups.
                </p>
              </div>
            </CardContent>
            <CardFooter className="border-t bg-muted/50 px-6 py-4">
              <Button type="submit" disabled={updateConfig.isPending} className="ml-auto">
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Salvando..." : "Salvar Configurações"}
              </Button>
            </CardFooter>
          </Card>
        </form>
      </Form>

      <SecurityCard />
    </div>
  );
}

function SecurityCard() {
  const { toast } = useToast();
  const { data: authStatus, refetch: refetchStatus } = useGetAuthStatus();
  const senhaConfigurada = authStatus?.senhaConfigurada ?? false;

  const [senhaAtual, setSenhaAtual] = useState("");
  const [senhaNova, setSenhaNova] = useState("");
  const [senhaConfirma, setSenhaConfirma] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [senhaAtualRemover, setSenhaAtualRemover] = useState("");

  const alterarSenha = useAlterarSenha({
    mutation: {
      onSuccess: () => {
        toast({ title: "Senha configurada", description: "A senha de acesso foi salva com sucesso." });
        setSenhaAtual(""); setSenhaNova(""); setSenhaConfirma("");
        refetchStatus();
      },
      onError: (err: unknown) => {
        const msg = (err as { data?: { error?: string } })?.data?.error ?? "Erro ao salvar senha.";
        toast({ title: "Erro", description: msg, variant: "destructive" });
      },
    },
  });

  const removerSenha = useRemoverSenha({
    mutation: {
      onSuccess: () => {
        toast({ title: "Senha removida", description: "O acesso ao sistema ficará livre." });
        setSenhaAtualRemover("");
        clearAuthToken();
        refetchStatus();
      },
      onError: (err: unknown) => {
        const msg = (err as { data?: { error?: string } })?.data?.error ?? "Erro ao remover senha.";
        toast({ title: "Erro", description: msg, variant: "destructive" });
      },
    },
  });

  function handleSalvarSenha(e: React.FormEvent) {
    e.preventDefault();
    if (senhaNova.length < 4) {
      toast({ title: "Senha muito curta", description: "A senha deve ter pelo menos 4 caracteres.", variant: "destructive" });
      return;
    }
    if (senhaNova !== senhaConfirma) {
      toast({ title: "Senhas diferentes", description: "A nova senha e a confirmação não coincidem.", variant: "destructive" });
      return;
    }
    alterarSenha.mutate({ data: { senhaAtual: senhaConfigurada ? senhaAtual : undefined, senhaNova } });
  }

  function handleRemoverSenha(e: React.FormEvent) {
    e.preventDefault();
    removerSenha.mutate({ data: { senhaAtual: senhaAtualRemover } });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-primary" />
          <CardTitle>Segurança</CardTitle>
        </div>
        <CardDescription>
          Proteja o sistema com uma senha de acesso. Sem senha configurada, qualquer pessoa com o link pode acessar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className={`flex items-center gap-2 px-4 py-3 rounded-md text-sm font-medium ${senhaConfigurada ? "bg-green-50 text-green-700 border border-green-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
          {senhaConfigurada ? (
            <><ShieldCheck className="h-4 w-4" /> Sistema protegido por senha</>
          ) : (
            <><ShieldOff className="h-4 w-4" /> Sem proteção — qualquer pessoa com o link pode acessar</>
          )}
        </div>

        <form onSubmit={handleSalvarSenha} className="space-y-4">
          <h3 className="font-medium text-sm">{senhaConfigurada ? "Alterar Senha" : "Definir Senha de Acesso"}</h3>
          {senhaConfigurada && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Senha atual</label>
              <div className="relative">
                <Input
                  type={mostrar ? "text" : "password"}
                  value={senhaAtual}
                  onChange={(e) => setSenhaAtual(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Nova senha</label>
              <div className="relative">
                <Input
                  type={mostrar ? "text" : "password"}
                  value={senhaNova}
                  onChange={(e) => setSenhaNova(e.target.value)}
                  placeholder="Mínimo 4 caracteres"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Confirmar senha</label>
              <Input
                type={mostrar ? "text" : "password"}
                value={senhaConfirma}
                onChange={(e) => setSenhaConfirma(e.target.value)}
                placeholder="Repita a senha"
              />
            </div>
          </div>
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
              <input type="checkbox" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} className="rounded" />
              Mostrar senhas
            </label>
            <Button type="submit" disabled={alterarSenha.isPending} className="bg-green-600 hover:bg-green-700">
              {alterarSenha.isPending ? "Salvando..." : senhaConfigurada ? "Alterar Senha" : "Definir Senha"}
            </Button>
          </div>
        </form>

        {senhaConfigurada && (
          <div className="border-t pt-4 space-y-3">
            <h3 className="font-medium text-sm text-destructive">Remover Proteção</h3>
            <form onSubmit={handleRemoverSenha} className="flex gap-3 items-end">
              <div className="space-y-1.5 flex-1">
                <label className="text-sm font-medium">Senha atual para confirmar</label>
                <Input
                  type="password"
                  value={senhaAtualRemover}
                  onChange={(e) => setSenhaAtualRemover(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" variant="destructive" disabled={removerSenha.isPending}>
                {removerSenha.isPending ? "Removendo..." : "Remover Senha"}
              </Button>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
