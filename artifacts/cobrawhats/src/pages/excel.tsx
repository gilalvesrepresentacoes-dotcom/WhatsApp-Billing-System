import { useState, useCallback } from "react";
import * as XLSX from "xlsx";
import { useQueryClient } from "@tanstack/react-query";
import {
  useImportarExcel,
  ImportarExcelResult,
  useImportarLiquidadas,
  ImportarLiquidadasResult,
  useListarHistoricoImportacoes,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  UploadCloud, FileSpreadsheet, CheckCircle2, AlertCircle, X,
  TableProperties, RefreshCw, ChevronDown, History, FileText,
  CircleDollarSign, AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";

// ── Shared upload component ──────────────────────────────────────────────────

interface UploadAreaProps {
  file: File | null;
  dragActive: boolean;
  isPending: boolean;
  onDrag: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
  onUpload: () => void;
  inputId: string;
}

function UploadArea({
  file, dragActive, isPending, onDrag, onDrop, onChange, onRemove, onUpload, inputId,
}: UploadAreaProps) {
  const isXls = file?.name.toLowerCase().endsWith(".xls") && !file?.name.toLowerCase().endsWith(".xlsx");

  return (
    <div
      className={cn(
        "border-2 border-dashed rounded-xl p-12 text-center flex flex-col items-center justify-center transition-colors cursor-pointer",
        dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/50",
        file ? "bg-muted/30 border-solid border-muted-foreground/30" : ""
      )}
      onDragEnter={onDrag}
      onDragLeave={onDrag}
      onDragOver={onDrag}
      onDrop={onDrop}
      onClick={() => !file && document.getElementById(inputId)?.click()}
    >
      <input
        id={inputId}
        type="file"
        className="hidden"
        accept=".xlsx, .xls, .csv"
        onChange={onChange}
      />

      {file ? (
        <div className="flex flex-col items-center gap-4 w-full">
          <div className="h-16 w-16 bg-primary/10 rounded-full flex items-center justify-center">
            <FileSpreadsheet className="h-8 w-8 text-primary" />
          </div>
          <div className="text-center">
            <p className="font-medium text-lg">{file.name}</p>
            <p className="text-sm text-muted-foreground">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
            {isXls && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-700 text-xs font-medium px-2.5 py-1 dark:bg-amber-900/30 dark:text-amber-400">
                <RefreshCw className="h-3 w-3" />
                Será convertido para .xlsx
              </div>
            )}
          </div>
          <div className="flex gap-3 mt-4">
            <Button variant="outline" onClick={(e) => { e.stopPropagation(); onRemove(); }}>
              <X className="mr-2 h-4 w-4" /> Remover
            </Button>
            <Button
              onClick={(e) => { e.stopPropagation(); onUpload(); }}
              disabled={isPending}
            >
              <UploadCloud className="mr-2 h-4 w-4" />
              {isPending ? "Processando..." : "Importar Agora"}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="h-16 w-16 bg-muted rounded-full flex items-center justify-center mb-4">
            <UploadCloud className="h-8 w-8 text-muted-foreground" />
          </div>
          <p className="text-lg font-medium mb-1">Clique ou arraste um arquivo</p>
          <p className="text-sm text-muted-foreground max-w-sm">
            Suporta <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong> com até 5MB. Arquivos .xls são convertidos automaticamente.
          </p>
          <Button variant="outline" className="mt-6 pointer-events-none">
            Selecionar Arquivo
          </Button>
        </>
      )}
    </div>
  );
}

// ── Helper: read and normalise file to base64 xlsx ───────────────────────────

function prepareFile(
  file: File,
  onReady: (dados: string, nomeArquivo: string) => void,
  onError: () => void,
) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const arrayBuffer = e.target?.result as ArrayBuffer;
    if (!arrayBuffer) { onError(); return; }

    const workbook = XLSX.read(new Uint8Array(arrayBuffer), { type: "array", cellDates: true });

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      for (const addr of Object.keys(sheet)) {
        if (addr.startsWith("!")) continue;
        const cell = sheet[addr] as XLSX.CellObject;
        if (cell.t === "d" || (cell.t === "n" && cell.z && XLSX.SSF.is_date(String(cell.z)))) {
          cell.z = "dd/mm/yyyy";
        }
      }
    }

    const xlsxBase64 = XLSX.write(workbook, { bookType: "xlsx", type: "base64" }) as string;
    const nomeArquivo = file.name.replace(/\.xls$/i, ".xlsx");
    onReady(xlsxBase64, nomeArquivo);
  };
  reader.readAsArrayBuffer(file);
}

// ── Tab: Importar Contas a Receber ───────────────────────────────────────────

function TabReceber() {
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportarExcelResult | null>(null);
  const [estruturaAberta, setEstruturaAberta] = useState(false);

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const importarExcel = useImportarExcel();

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) {
      const f = e.dataTransfer.files[0];
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) { setFile(f); setResult(null); }
      else toast({ title: "Arquivo inválido", description: "Selecione .xlsx, .xls ou .csv.", variant: "destructive" });
    }
  }, [toast]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) { setFile(e.target.files[0]); setResult(null); }
  };

  const isXls = file?.name.toLowerCase().endsWith(".xls") && !file?.name.toLowerCase().endsWith(".xlsx");

  const handleUpload = () => {
    if (!file) return;
    if (isXls) toast({ title: "Arquivo convertido", description: "O formato .xls foi convertido para .xlsx automaticamente." });

    prepareFile(
      file,
      (dados, nomeArquivo) => {
        importarExcel.mutate(
          { data: { dados, nomeArquivo } },
          {
            onSuccess: (data) => {
              setResult(data);
              queryClient.invalidateQueries();
              if (data.erros.length === 0)
                toast({ title: "Importação concluída", description: `${data.importados} registros importados com sucesso.` });
              else
                toast({ title: "Importação parcial", description: "Ocorreram alguns erros durante a importação." });
            },
            onError: () => toast({ title: "Erro de importação", description: "Falha ao processar o arquivo no servidor.", variant: "destructive" }),
          }
        );
      },
      () => toast({ title: "Erro", description: "Falha ao ler o arquivo.", variant: "destructive" }),
    );
  };

  const handleDownloadModelo = () => {
    const sample = [{
      "Código cliente": "CLI-001", "Nome cliente": "Mercado Central Ltda",
      "CNPJ cliente": "12.345.678/0001-99", "Telefone": "11999990001",
      "Logradouro": "Rua das Flores", "Número": "123", "Complemento": "Sala 4",
      "Bairro": "Centro", "Cidade": "São Paulo", "Estado": "SP", "CEP": "01310-100",
      "Ponto de referência": "Próximo ao mercado", "Latitude": "-23.5505", "Longitude": "-46.6333",
      "Emissão": "01/05/2025", "Vencimento": "31/05/2025",
      "Referente": "Fornecimento — Maio/2025", "Valor R$": "1500,00",
      "Data pagamento": "", "Pago R$": "", "Desconto R$": "", "Abatimento R$": "",
      "Multa R$": "", "Multa%": "", "Juros R$": "", "Juros Mensal %": "", "Acréscimo R$": "",
      "Forma de pagamento": "Boleto", "Categoria": "Mensalidade",
      "Número do pedido": "PED-2025-001", "Emissão do pedido": "28/04/2025",
      "Número da NF-e": "NFe-00001", "Vendedor": "Ana Costa",
      "Representada": "Distribuidora XYZ", "Observação": "Texto livre opcional", "Carteira CNAB": "109",
    }];
    const ws = XLSX.utils.json_to_sheet(sample);
    ws["!cols"] = Object.keys(sample[0]).map((k) => ({ wch: Math.max(k.length + 2, 14) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Modelo");
    XLSX.writeFile(wb, "modelo_importacao.xlsx");
    toast({ title: "Modelo baixado", description: "Abra o arquivo e preencha com seus dados." });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Upload de Planilha</CardTitle>
            <CardDescription>
              Aceita <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong>. Cria ou atualiza clientes e faturas.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={handleDownloadModelo} className="shrink-0 mt-0.5">
            <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
          </Button>
        </CardHeader>
        <CardContent>
          {!result ? (
            <UploadArea
              file={file} dragActive={dragActive} isPending={importarExcel.isPending}
              onDrag={handleDrag} onDrop={handleDrop} onChange={handleChange}
              onRemove={() => { setFile(null); setResult(null); }} onUpload={handleUpload}
              inputId="file-upload-receber"
            />
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-center py-6">
                <div className="text-center">
                  <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600 mb-4 dark:bg-green-900/30 dark:text-green-500">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h3 className="text-2xl font-semibold">Processamento Concluído</h3>
                  <p className="text-muted-foreground mt-1">O arquivo {file?.name} foi processado.</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-muted p-4 rounded-lg flex flex-col items-center justify-center">
                  <span className="text-3xl font-bold text-primary">{result.importados}</span>
                  <span className="text-sm text-muted-foreground">Linhas Importadas</span>
                </div>
                <div className="bg-muted p-4 rounded-lg flex flex-col items-center justify-center">
                  <span className={cn("text-3xl font-bold", result.erros.length > 0 ? "text-destructive" : "text-muted-foreground")}>
                    {result.erros.length}
                  </span>
                  <span className="text-sm text-muted-foreground">Erros Encontrados</span>
                </div>
              </div>
              {result.erros.length > 0 && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Foram encontrados {result.erros.length} erros no arquivo</AlertTitle>
                  <AlertDescription className="mt-2 max-h-40 overflow-y-auto">
                    <ul className="list-disc pl-5 space-y-1 text-xs">
                      {result.erros.map((erro, i) => <li key={i}>{erro}</li>)}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </CardContent>
        {result && (
          <CardFooter className="bg-muted/50 justify-between">
            <Button variant="ghost" onClick={handleDownloadModelo}>
              <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
            </Button>
            <Button onClick={() => { setFile(null); setResult(null); }}>Importar Outro Arquivo</Button>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader className="cursor-pointer select-none" onClick={() => setEstruturaAberta(v => !v)}>
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Estrutura Esperada</CardTitle>
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", estruturaAberta && "rotate-180")} />
          </div>
          <CardDescription className="text-xs">
            Todos os campos são lidos pelo nome exato da coluna no cabeçalho da planilha.
            Clientes existentes são atualizados quando o <span className="font-mono font-medium">Código cliente</span> ou o telefone já cadastrado coincidem.
          </CardDescription>
        </CardHeader>
        {estruturaAberta && (
          <CardContent>
            <div className="rounded-md border overflow-hidden text-sm">
              <table className="w-full">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Coluna na planilha</th>
                    <th className="px-4 py-2 text-left font-medium">Obrigatório</th>
                    <th className="px-4 py-2 text-left font-medium">Formato / Exemplo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr className="bg-muted/40">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Dados do Cliente</td>
                  </tr>
                  {[
                    ["Código cliente", "Não", "CLI-001 — chave de atualização do cadastro"],
                    ["Nome cliente", "Sim", "Mercado Central Ltda"],
                    ["Telefone", "Sim", "11999999999 (com ou sem +55)"],
                    ["CNPJ cliente", "Não", "12.345.678/0001-99"],
                    ["Logradouro", "Não", "Rua das Flores"],
                    ["Número", "Não", "123"],
                    ["Complemento", "Não", "Sala 4"],
                    ["Bairro", "Não", "Centro"],
                    ["Cidade", "Não", "São Paulo"],
                    ["Estado", "Não", "SP"],
                    ["CEP", "Não", "01310-100"],
                    ["Ponto de referência", "Não", "Próximo ao mercado"],
                    ["Latitude", "Não", "-23.5505"],
                    ["Longitude", "Não", "-46.6333"],
                  ].map(([col, req, ex]) => (
                    <tr key={col}>
                      <td className="px-4 py-2 font-mono text-xs">{col}</td>
                      <td className={`px-4 py-2 font-medium ${req === "Sim" ? "text-primary" : "text-muted-foreground"}`}>{req}</td>
                      <td className="px-4 py-2 text-muted-foreground text-xs">{ex}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Dados da Fatura</td>
                  </tr>
                  {[
                    ["Vencimento", "Sim", "DD/MM/AAAA ou AAAA-MM-DD"],
                    ["Valor R$", "Sim", "1.500,00 ou 1500.00"],
                    ["Referente", "Não", "Serviços de manutenção — vira a descrição"],
                    ["Emissão", "Não", "DD/MM/AAAA"],
                    ["Data pagamento", "Não", "DD/MM/AAAA — marca como Pago automaticamente"],
                    ["Pago R$", "Não", "1.500,00"],
                    ["Desconto R$", "Não", "50,00"],
                    ["Abatimento R$", "Não", "20,00"],
                    ["Multa R$", "Não", "30,00"],
                    ["Multa%", "Não", "2,00"],
                    ["Juros R$", "Não", "15,00"],
                    ["Juros Mensal %", "Não", "1,00"],
                    ["Acréscimo R$", "Não", "10,00"],
                    ["Forma de pagamento", "Não", "Boleto, PIX, Cartão…"],
                    ["Categoria", "Não", "Mensalidade"],
                    ["Número do pedido", "Não", "PED-2024-001"],
                    ["Emissão do pedido", "Não", "DD/MM/AAAA"],
                    ["Número da NF-e", "Não", "NFe-00001"],
                    ["Vendedor", "Não", "Ana Costa"],
                    ["Representada", "Não", "Distribuidora XYZ"],
                    ["Observação", "Não", "Texto livre"],
                    ["Carteira CNAB", "Não", "109"],
                  ].map(([col, req, ex]) => (
                    <tr key={col}>
                      <td className="px-4 py-2 font-mono text-xs">{col}</td>
                      <td className={`px-4 py-2 font-medium ${req === "Sim" ? "text-primary" : "text-muted-foreground"}`}>{req}</td>
                      <td className="px-4 py-2 text-muted-foreground text-xs">{ex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}

// ── Tab: Importar Contas Liquidadas ──────────────────────────────────────────

function TabLiquidadas() {
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportarLiquidadasResult | null>(null);
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const importarLiquidadas = useImportarLiquidadas();

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) {
      const f = e.dataTransfer.files[0];
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) { setFile(f); setResult(null); }
      else toast({ title: "Arquivo inválido", description: "Selecione .xlsx, .xls ou .csv.", variant: "destructive" });
    }
  }, [toast]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) { setFile(e.target.files[0]); setResult(null); }
  };

  const isXls = file?.name.toLowerCase().endsWith(".xls") && !file?.name.toLowerCase().endsWith(".xlsx");

  const handleUpload = () => {
    if (!file) return;
    if (isXls) toast({ title: "Arquivo convertido", description: "O formato .xls foi convertido para .xlsx automaticamente." });

    prepareFile(
      file,
      (dados, nomeArquivo) => {
        importarLiquidadas.mutate(
          { data: { dados, nomeArquivo } },
          {
            onSuccess: (data) => {
              setResult(data);
              queryClient.invalidateQueries();
                      const totalProblemas = data.naoencontradas.length + data.erros.length;
              const totalIgnoradas = data.ignoradas?.length ?? 0;
              if (totalProblemas === 0 && totalIgnoradas === 0)
                toast({ title: "Baixa concluída", description: `${data.liquidadas} fatura(s) atualizadas.` });
              else
                toast({ title: "Baixa parcial", description: `${data.liquidadas} baixadas. ${totalProblemas + totalIgnoradas} item(s) com atenção.` });
            },
            onError: () => toast({ title: "Erro de importação", description: "Falha ao processar o arquivo no servidor.", variant: "destructive" }),
          }
        );
      },
      () => toast({ title: "Erro", description: "Falha ao ler o arquivo.", variant: "destructive" }),
    );
  };

  const handleDownloadModelo = () => {
    const sample = [{
      "Código cliente": "CLI-001",
      "Nome cliente": "Mercado Central Ltda",
      "Telefone": "11999990001",
      "CNPJ cliente": "12.345.678/0001-99",
      "Código Cobrança": "COB-2025-001-1/3",
      "Vencimento": "31/05/2025",
      "Valor R$": "1500,00",
      "Parcela": "1",
      "Referente": "",
      "Emissão": "01/05/2025",
      "Data pagamento": "05/06/2025",
      "Pago R$": "1500,00",
      "Desconto R$": "",
      "Abatimento R$": "",
      "Multa R$": "",
      "Multa%": "",
      "Juros R$": "",
      "Juros Mensal %": "",
      "Acréscimo R$": "",
      "Forma de pagamento": "PIX",
      "Categoria": "Mensalidade",
      "Número do pedido": "PED-2025-001",
      "Emissão do pedido": "",
    }];
    const ws = XLSX.utils.json_to_sheet(sample);
    ws["!cols"] = Object.keys(sample[0]).map((k) => ({ wch: Math.max(k.length + 2, 14) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Modelo");
    XLSX.writeFile(wb, "modelo_liquidadas.xlsx");
    toast({ title: "Modelo baixado", description: "Preencha com as informações de pagamento." });
  };

  const totalIgnoradas = result?.ignoradas?.length ?? 0;
  const totalProblemas = result ? result.naoencontradas.length + result.erros.length + totalIgnoradas : 0;

  return (
    <div className="space-y-4">
      <Alert className="border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-100">
        <CircleDollarSign className="h-4 w-4 !text-blue-600 dark:!text-blue-400" />
        <AlertTitle className="text-blue-800 dark:text-blue-300">Somente baixa de faturas existentes</AlertTitle>
        <AlertDescription className="text-blue-700 dark:text-blue-400 text-xs mt-1">
          Esta importação <strong>não cria</strong> novas faturas. Ela localiza faturas existentes e registra o pagamento.
          Linhas <strong>sem Data pagamento</strong> são ignoradas. Linhas com <strong>Referente</strong> preenchido
          vão para "não encontradas". A busca usa em cascata:
          (1) <strong>Código Cobrança</strong> exato;
          (2) base do Código Cobrança + Vencimento + Valor;
          (3) Código cliente + Nº pedido + Vencimento + Valor.
          O campo <strong>Parcela</strong> desambigua múltiplas faturas com os mesmos critérios.
          Pagamentos parciais (Pago R$ &lt; Valor R$) geram status <strong>Parcial</strong>.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Upload de Planilha de Pagamentos</CardTitle>
            <CardDescription>
              Aceita <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong>. Localiza e baixa as faturas existentes.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={handleDownloadModelo} className="shrink-0 mt-0.5">
            <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
          </Button>
        </CardHeader>
        <CardContent>
          {!result ? (
            <UploadArea
              file={file} dragActive={dragActive} isPending={importarLiquidadas.isPending}
              onDrag={handleDrag} onDrop={handleDrop} onChange={handleChange}
              onRemove={() => { setFile(null); setResult(null); }} onUpload={handleUpload}
              inputId="file-upload-liquidadas"
            />
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-center py-6">
                <div className="text-center">
                  <div className={cn(
                    "inline-flex h-16 w-16 items-center justify-center rounded-full mb-4",
                    totalProblemas === 0
                      ? "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-500"
                      : "bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400"
                  )}>
                    {totalProblemas === 0
                      ? <CheckCircle2 className="h-8 w-8" />
                      : <AlertTriangle className="h-8 w-8" />
                    }
                  </div>
                  <h3 className="text-2xl font-semibold">Processamento Concluído</h3>
                  <p className="text-muted-foreground mt-1">O arquivo {file?.name} foi processado.</p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg flex flex-col items-center justify-center border border-green-200 dark:border-green-800">
                  <span className="text-3xl font-bold text-green-700 dark:text-green-400">{result.liquidadas}</span>
                  <span className="text-sm text-green-600 dark:text-green-500 font-medium text-center">Atualizadas</span>
                </div>
                <div className="bg-muted p-4 rounded-lg flex flex-col items-center justify-center">
                  <span className={cn("text-3xl font-bold", result.naoencontradas.length > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>
                    {result.naoencontradas.length}
                  </span>
                  <span className="text-sm text-muted-foreground text-center">Não Encontradas</span>
                </div>
                <div className="bg-muted p-4 rounded-lg flex flex-col items-center justify-center">
                  <span className={cn("text-3xl font-bold", totalIgnoradas > 0 ? "text-yellow-600 dark:text-yellow-400" : "text-muted-foreground")}>
                    {totalIgnoradas}
                  </span>
                  <span className="text-sm text-muted-foreground text-center">Ignoradas</span>
                </div>
                <div className="bg-muted p-4 rounded-lg flex flex-col items-center justify-center">
                  <span className={cn("text-3xl font-bold", result.erros.length > 0 ? "text-destructive" : "text-muted-foreground")}>
                    {result.erros.length}
                  </span>
                  <span className="text-sm text-muted-foreground text-center">Erros</span>
                </div>
              </div>

              {(result.naoencontradas.length > 0 || totalIgnoradas > 0 || result.erros.length > 0) && (
                <div className="space-y-3">
                  {result.naoencontradas.length > 0 && (
                    <Alert className="border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20">
                      <AlertTriangle className="h-4 w-4 !text-amber-600 dark:!text-amber-400" />
                      <AlertTitle className="text-amber-800 dark:text-amber-300">
                        {result.naoencontradas.length} fatura(s) não encontrada(s) no sistema
                      </AlertTitle>
                      <AlertDescription className="mt-2 max-h-40 overflow-y-auto">
                        <ul className="list-disc pl-5 space-y-1 text-xs text-amber-700 dark:text-amber-400">
                          {result.naoencontradas.map((msg, i) => <li key={i}>{msg}</li>)}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}
                  {totalIgnoradas > 0 && (
                    <Alert className="border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950/20">
                      <AlertTriangle className="h-4 w-4 !text-yellow-600 dark:!text-yellow-400" />
                      <AlertTitle className="text-yellow-800 dark:text-yellow-300">
                        {totalIgnoradas} linha(s) ignorada(s) — sem data de pagamento
                      </AlertTitle>
                      <AlertDescription className="mt-2 max-h-40 overflow-y-auto">
                        <ul className="list-disc pl-5 space-y-1 text-xs text-yellow-700 dark:text-yellow-400">
                          {(result.ignoradas ?? []).map((msg, i) => <li key={i}>{msg}</li>)}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}
                  {result.erros.length > 0 && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Foram encontrados {result.erros.length} erros no arquivo</AlertTitle>
                      <AlertDescription className="mt-2 max-h-40 overflow-y-auto">
                        <ul className="list-disc pl-5 space-y-1 text-xs">
                          {result.erros.map((erro, i) => <li key={i}>{erro}</li>)}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
        {result && (
          <CardFooter className="bg-muted/50 justify-between">
            <Button variant="ghost" onClick={handleDownloadModelo}>
              <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
            </Button>
            <Button onClick={() => { setFile(null); setResult(null); }}>Importar Outro Arquivo</Button>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader className="cursor-pointer select-none" onClick={() => setDetalhesAbertos(v => !v)}>
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Campos Reconhecidos</CardTitle>
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", detalhesAbertos && "rotate-180")} />
          </div>
          <CardDescription className="text-xs">
            A fatura é localizada em ordem de prioridade: (1) <span className="font-mono font-medium">Número do pedido</span> — sozinho ou combinado com o cliente;
            (2) <span className="font-mono font-medium">Vencimento</span> + <span className="font-mono font-medium">Valor R$</span> + cliente.
            Quando o Número do pedido for informado, Vencimento e Valor tornam-se opcionais.
          </CardDescription>
        </CardHeader>
        {detalhesAbertos && (
          <CardContent>
            <div className="rounded-md border overflow-hidden text-sm">
              <table className="w-full">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Coluna na planilha</th>
                    <th className="px-4 py-2 text-left font-medium">Obrigatório</th>
                    <th className="px-4 py-2 text-left font-medium">Descrição</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr className="bg-muted/40">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Identificação do Cliente</td>
                  </tr>
                  {[
                    ["Código cliente", "Não", "CLI-001 — chave de busca prioritária"],
                    ["Nome cliente", "Não", "Mercado Central Ltda"],
                    ["Telefone", "Não", "11999999999 (com ou sem +55)"],
                    ["CNPJ cliente", "Não", "12.345.678/0001-99"],
                  ].map(([col, req, ex]) => (
                    <tr key={col}>
                      <td className="px-4 py-2 font-mono text-xs">{col}</td>
                      <td className={`px-4 py-2 font-medium ${req === "Sim" ? "text-primary" : "text-muted-foreground"}`}>{req}</td>
                      <td className="px-4 py-2 text-muted-foreground text-xs">{ex}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Localização da Fatura</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-mono text-xs">Número do pedido</td>
                    <td className="px-4 py-2 font-medium text-blue-600 dark:text-blue-400">Prioritário</td>
                    <td className="px-4 py-2 text-muted-foreground text-xs">PED-2024-001 — localiza a fatura diretamente; dispensa Vencimento e Valor</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-mono text-xs">Parcela</td>
                    <td className="px-4 py-2 font-medium text-blue-600 dark:text-blue-400">Prioritário</td>
                    <td className="px-4 py-2 text-muted-foreground text-xs">1, 2, 3… — desambigua quando o cliente tem múltiplas parcelas no mesmo vencimento</td>
                  </tr>
                  {[
                    ["Vencimento", "Sim*", "DD/MM/AAAA ou AAAA-MM-DD — obrigatório se sem Nº pedido"],
                    ["Valor R$", "Sim*", "1.500,00 ou 1500.00 — obrigatório se sem Nº pedido"],
                  ].map(([col, req, ex]) => (
                    <tr key={col}>
                      <td className="px-4 py-2 font-mono text-xs">{col}</td>
                      <td className="px-4 py-2 font-medium text-amber-600 dark:text-amber-400">{req}</td>
                      <td className="px-4 py-2 text-muted-foreground text-xs">{ex}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Informações de Pagamento</td>
                  </tr>
                  {[
                    ["Data pagamento", "Não", "DD/MM/AAAA — usa hoje se omitido"],
                    ["Pago R$", "Não", "1.500,00"],
                    ["Desconto R$", "Não", "50,00"],
                    ["Abatimento R$", "Não", "20,00"],
                    ["Multa R$", "Não", "30,00"],
                    ["Multa%", "Não", "2,00"],
                    ["Juros R$", "Não", "15,00"],
                    ["Juros Mensal %", "Não", "1,00"],
                    ["Acréscimo R$", "Não", "10,00"],
                    ["Forma de pagamento", "Não", "Boleto, PIX, Cartão…"],
                    ["Categoria", "Não", "Mensalidade"],
                    ["Número do pedido", "Não", "PED-2024-001"],
                    ["Emissão do pedido", "Não", "DD/MM/AAAA"],
                    ["Referente", "Não", "Atualiza a descrição da fatura"],
                  ].map(([col, req, ex]) => (
                    <tr key={col}>
                      <td className="px-4 py-2 font-mono text-xs">{col}</td>
                      <td className={`px-4 py-2 font-medium ${req === "Sim" ? "text-primary" : "text-muted-foreground"}`}>{req}</td>
                      <td className="px-4 py-2 text-muted-foreground text-xs">{ex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function ExcelImport() {
  const { data: historico } = useListarHistoricoImportacoes();

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-3xl mx-auto overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Importar Excel</h2>
        <p className="text-muted-foreground">Importe clientes e faturas, ou registre pagamentos em lote usando planilhas Excel.</p>
      </div>

      <Tabs defaultValue="receber">
        <TabsList className="w-full">
          <TabsTrigger value="receber" className="flex-1">
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Contas a Receber
          </TabsTrigger>
          <TabsTrigger value="liquidadas" className="flex-1">
            <CircleDollarSign className="mr-2 h-4 w-4" />
            Contas Liquidadas
          </TabsTrigger>
        </TabsList>

        <TabsContent value="receber" className="mt-4">
          <TabReceber />
        </TabsContent>

        <TabsContent value="liquidadas" className="mt-4">
          <TabLiquidadas />
        </TabsContent>
      </Tabs>

      {historico && historico.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="text-sm">Histórico de Importações</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="rounded-b-md overflow-hidden text-sm">
              <table className="w-full">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Arquivo</th>
                    <th className="px-4 py-2 text-left font-medium">Data da Importação</th>
                    <th className="px-4 py-2 text-left font-medium">Emissão Inicial</th>
                    <th className="px-4 py-2 text-left font-medium">Emissão Final</th>
                    <th className="px-4 py-2 text-right font-medium">Faturas</th>
                    <th className="px-4 py-2 text-right font-medium">Erros</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {historico.map((h) => (
                    <tr key={h.id} className="hover:bg-muted/40 transition-colors">
                      <td className="px-4 py-2 max-w-[180px] truncate">
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{h.nomeArquivo ?? "—"}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2 text-xs">{formatDate(h.dataImportacao)}</td>
                      <td className="px-4 py-2 text-xs">{h.emissaoInicial ? formatDate(h.emissaoInicial) : "—"}</td>
                      <td className="px-4 py-2 text-xs">{h.emissaoFinal ? formatDate(h.emissaoFinal) : "—"}</td>
                      <td className="px-4 py-2 text-right">
                        <span className="text-xs font-medium text-primary">{h.totalFaturas}</span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        {h.totalErros > 0
                          ? <span className="text-xs font-medium text-destructive">{h.totalErros}</span>
                          : <span className="text-xs text-muted-foreground">0</span>
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
