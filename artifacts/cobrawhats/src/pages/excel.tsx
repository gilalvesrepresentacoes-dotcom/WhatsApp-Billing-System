import { useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useImportarExcel, ImportarExcelResult } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { UploadCloud, FileSpreadsheet, CheckCircle2, AlertCircle, X, Download } from "lucide-react";
import { cn } from "@/lib/utils";

export default function ExcelImport() {
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportarExcelResult | null>(null);

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const importarExcel = useImportarExcel();

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.name.endsWith('.xlsx') || droppedFile.name.endsWith('.xls') || droppedFile.name.endsWith('.csv')) {
        setFile(droppedFile);
        setResult(null);
      } else {
        toast({ title: "Arquivo inválido", description: "Por favor, selecione um arquivo Excel (.xlsx, .xls) ou CSV.", variant: "destructive" });
      }
    }
  }, [toast]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setResult(null);
    }
  };

  const handleUpload = () => {
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const base64Data = e.target?.result?.toString().split(',')[1];
      if (!base64Data) {
        toast({ title: "Erro", description: "Falha ao ler o arquivo.", variant: "destructive" });
        return;
      }

      importarExcel.mutate(
        { data: { dados: base64Data, nomeArquivo: file.name } },
        {
          onSuccess: (data) => {
            setResult(data);
            queryClient.invalidateQueries(); // Invalidate all queries to refresh dashboard, list, etc.
            if (data.erros.length === 0) {
              toast({ title: "Importação concluída", description: `${data.importados} registros importados com sucesso.` });
            } else {
              toast({ title: "Importação parcial", description: "Ocorreram alguns erros durante a importação." });
            }
          },
          onError: () => {
            toast({ title: "Erro de importação", description: "Falha ao processar o arquivo no servidor.", variant: "destructive" });
          }
        }
      );
    };
    reader.readAsDataURL(file);
  };

  const resetForm = () => {
    setFile(null);
    setResult(null);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-3xl mx-auto">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Importar Dados</h2>
        <p className="text-muted-foreground">Importe clientes e faturas em lote usando planilhas Excel.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upload de Planilha</CardTitle>
          <CardDescription>
            Arraste um arquivo .xlsx ou .csv com as colunas: nome, telefone, valor, vencimento.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!result ? (
            <div 
              className={cn(
                "border-2 border-dashed rounded-xl p-12 text-center flex flex-col items-center justify-center transition-colors cursor-pointer",
                dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/50",
                file ? "bg-muted/30 border-solid border-muted-foreground/30" : ""
              )}
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => !file && document.getElementById("file-upload")?.click()}
            >
              <input
                id="file-upload"
                type="file"
                className="hidden"
                accept=".xlsx, .xls, .csv"
                onChange={handleChange}
              />
              
              {file ? (
                <div className="flex flex-col items-center gap-4 w-full">
                  <div className="h-16 w-16 bg-primary/10 rounded-full flex items-center justify-center">
                    <FileSpreadsheet className="h-8 w-8 text-primary" />
                  </div>
                  <div className="text-center">
                    <p className="font-medium text-lg">{file.name}</p>
                    <p className="text-sm text-muted-foreground">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                  </div>
                  <div className="flex gap-3 mt-4">
                    <Button variant="outline" onClick={(e) => { e.stopPropagation(); resetForm(); }} data-testid="button-remover-arquivo">
                      <X className="mr-2 h-4 w-4" /> Remover
                    </Button>
                    <Button 
                      onClick={(e) => { e.stopPropagation(); handleUpload(); }} 
                      disabled={importarExcel.isPending}
                      data-testid="button-iniciar-importacao"
                    >
                      <UploadCloud className="mr-2 h-4 w-4" /> 
                      {importarExcel.isPending ? "Processando..." : "Importar Agora"}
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
                    Suporta arquivos Excel (.xlsx) e CSV com até 5MB.
                  </p>
                  <Button variant="outline" className="mt-6 pointer-events-none">
                    Selecionar Arquivo
                  </Button>
                </>
              )}
            </div>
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
                      {result.erros.map((erro, i) => (
                        <li key={i}>{erro}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </CardContent>
        {result && (
          <CardFooter className="bg-muted/50 justify-between">
            <Button variant="ghost" asChild>
              <a href="/modelo-importacao.xlsx" download>
                <Download className="mr-2 h-4 w-4" /> Baixar Modelo
              </a>
            </Button>
            <Button onClick={resetForm} data-testid="button-nova-importacao">
              Importar Outro Arquivo
            </Button>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Estrutura Esperada</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Coluna</th>
                  <th className="px-4 py-2 text-left font-medium">Obrigatório</th>
                  <th className="px-4 py-2 text-left font-medium">Formato / Exemplo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-4 py-2 font-mono">nome</td>
                  <td className="px-4 py-2 text-primary font-medium">Sim</td>
                  <td className="px-4 py-2 text-muted-foreground">João da Silva</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-mono">telefone</td>
                  <td className="px-4 py-2 text-primary font-medium">Sim</td>
                  <td className="px-4 py-2 text-muted-foreground">11999999999 (apenas números)</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-mono">valor</td>
                  <td className="px-4 py-2 text-primary font-medium">Sim</td>
                  <td className="px-4 py-2 text-muted-foreground">150.50 (número decimal)</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-mono">vencimento</td>
                  <td className="px-4 py-2 text-primary font-medium">Sim</td>
                  <td className="px-4 py-2 text-muted-foreground">DD/MM/YYYY ou AAAA-MM-DD</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-mono">descricao</td>
                  <td className="px-4 py-2 text-muted-foreground">Não</td>
                  <td className="px-4 py-2 text-muted-foreground">Serviços de Manutenção</td>
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
