import { useEffect, useRef } from "react";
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
import { useToast } from "@/hooks/use-toast";
import { Info, AlertTriangle, Save } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

const configSchema = z.object({
  nomeEmpresa: z.string().min(2, "Nome da empresa é obrigatório"),
  whatsappApiUrl: z.string().url("URL inválida").optional().or(z.literal("")),
  whatsappToken: z.string().optional().or(z.literal("")),
  numeroWhatsapp: z.string().optional().or(z.literal("")),
  horarioEnvio1: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  horarioEnvio2: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  ativo: z.boolean(),
});

type ConfigFormValues = z.infer<typeof configSchema>;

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
      });
    }
  }, [config, form]);

  const onSubmit = (values: ConfigFormValues) => {
    updateConfig.mutate(
      { data: values },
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

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Configurações</h2>
        <p className="text-muted-foreground">Gerencie as preferências da empresa e integração com WhatsApp.</p>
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
