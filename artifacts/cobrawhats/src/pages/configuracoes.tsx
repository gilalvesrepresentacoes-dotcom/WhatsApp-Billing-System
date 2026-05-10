import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetConfiguracoes, 
  useUpdateConfiguracoes,
  getGetConfiguracoesQueryKey
} from "@workspace/api-client-react";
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
import { Info, AlertTriangle, Save, RotateCcw, Eye } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MensagemDialog } from "@/components/MensagemDialog";

const VARS_POR_TIPO: Record<string, { label: string; vars: string[]; cor: string }> = {
  templatePreventiva: {
    label: "Preventiva",
    cor: "bg-blue-100 text-blue-800",
    vars: ["{nome}", "{valor}", "{vencimento}", "{link}", "{descricao}", "{empresa}"],
  },
  templateDiaVencimento: {
    label: "Dia do Vencimento",
    cor: "bg-amber-100 text-amber-800",
    vars: ["{nome}", "{valor}", "{link}", "{descricao}", "{empresa}"],
  },
  templateAtrasoCurto: {
    label: "Atraso Curto",
    cor: "bg-orange-100 text-orange-800",
    vars: ["{nome}", "{valor}", "{dias}", "{link}", "{descricao}", "{empresa}", "{multa}"],
  },
  templateNegociacao: {
    label: "Negociação",
    cor: "bg-purple-100 text-purple-800",
    vars: ["{nome}", "{valor}", "{dias}", "{link}", "{descricao}", "{empresa}", "{desconto}", "{parcela}"],
  },
  templateFormal: {
    label: "Formal",
    cor: "bg-red-100 text-red-800",
    vars: ["{nome}", "{valor}", "{dias}", "{descricao}", "{empresa}", "{valorAtualizado}"],
  },
};

const DEFAULTS_TEMPLATE: Record<string, string> = {
  templatePreventiva: `PREVISAO DE VENCIMENTO\n\nOla {nome},\n\nLembramos que sua fatura {descricao} no valor de {valor} vence em {vencimento}.\n\nPague antecipadamente:\n{link}\n\nDica: Pagamento antecipado evita esquecimentos e multas.\n\n---\n{empresa} - Cuidando do seu credito`,
  templateDiaVencimento: `HOJE E O DIA DO VENCIMENTO\n\n{nome}, sua fatura {descricao} de {valor} vence HOJE!\n\nPague agora:\n{link}\n\nAgradecemos pela preferencia!\n\n---\n{empresa}`,
  templateAtrasoCurto: `FATURA EM ATRASO\n\n{nome}, sua fatura {descricao} de {valor} esta ha {dias} dia(s) em atraso.\n\nRegularize agora:\n{link}\n\nMulta atual: {multa} (2%)\n\nSe ja pagou, desconsidere esta mensagem.\n\n---\n{empresa} - Evite juros`,
  templateNegociacao: `OPORTUNIDADE DE RENEGOCIACAO\n\n{nome}, sua fatura {descricao} de {valor} esta ha {dias} dias em atraso.\n\nPara evitar restricoes no CPF, oferecemos:\n\nOPCAO 1: A vista com 10% OFF - {desconto}\nOPCAO 2: Parcelamento em 3x - {parcela}/mes\n\nRenegocie agora: {link}\n\n---\n{empresa} - Boa fe sempre`,
  templateFormal: `COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) {nome},\n\nSua divida referente a {descricao} no valor original de {valor} esta ha {dias} dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: {valorAtualizado}\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\n{empresa} - Recuperacao de Credito`,
};

const EXEMPLO_VARS: Record<string, string> = {
  nome: "João Silva",
  valor: "R$ 1.250,00",
  vencimento: "15/05/2026",
  link: "https://pagamento.cobrawhats.com/pay/123",
  descricao: "Fornecimento Mensal",
  empresa: "Minha Empresa Ltda",
  dias: "3",
  multa: "R$ 25,00",
  desconto: "R$ 1.125,00",
  parcela: "R$ 416,67",
  valorAtualizado: "R$ 1.437,50",
};

function previewTemplate(template: string): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => EXEMPLO_VARS[key] ?? `{${key}}`);
}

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
});

type ConfigFormValues = z.infer<typeof configSchema>;

type TemplateKey = "templatePreventiva" | "templateDiaVencimento" | "templateAtrasoCurto" | "templateNegociacao" | "templateFormal";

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
  const meta = VARS_POR_TIPO[fieldKey];
  const currentText = value || DEFAULTS_TEMPLATE[fieldKey];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-1">
          {meta.vars.map((v) => (
            <code
              key={v}
              className="text-xs bg-muted px-1 py-0.5 rounded cursor-pointer hover:bg-primary/10 hover:text-primary transition-colors"
              onClick={() => onChange((value || DEFAULTS_TEMPLATE[fieldKey]) + v)}
              title={`Inserir ${v}`}
            >
              {v}
            </code>
          ))}
        </div>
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
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={DEFAULTS_TEMPLATE[fieldKey]}
        rows={7}
        className="font-mono text-xs resize-y"
      />
      <p className="text-xs text-muted-foreground">
        Deixe em branco para usar o template padrão. Clique nas variáveis acima para inserir no cursor.
      </p>

      <MensagemDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        titulo={`Pré-visualização — ${meta.label}`}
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
                    <FormDescription>Será usado como remetente nas mensagens.</FormDescription>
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
                  As mensagens só serão enviadas se os clientes tiverem optado por recebê-las.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Templates de Mensagem</CardTitle>
              <CardDescription>
                Personalize o texto de cada tipo de mensagem. Use variáveis entre chaves para inserir dados dinâmicos. Clique em "Visualizar" para conferir o resultado com dados de exemplo.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="templatePreventiva">
                <TabsList className="flex flex-wrap h-auto gap-1 mb-4">
                  {TEMPLATE_KEYS.map((key) => {
                    const meta = VARS_POR_TIPO[key];
                    const hasCustom = !!form.watch(key);
                    return (
                      <TabsTrigger key={key} value={key} className="gap-1.5 text-xs">
                        {meta.label}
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
                        <Badge variant="secondary" className={VARS_POR_TIPO[key].cor}>
                          {VARS_POR_TIPO[key].label}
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
        </form>
      </Form>
    </div>
  );
}
