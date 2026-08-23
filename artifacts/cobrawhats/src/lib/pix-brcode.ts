/**
 * Gerador de BR Code PIX (EMV QR Code)
 * Padrão BACEN/EMV — sem dependências externas.
 */

export interface PixBrCodeParams {
  chave: string;
  valor: number;         // valor em R$, ex: 95.72
  nomeRecebedor: string; // max 25 chars
  cidadeRecebedor: string; // max 15 chars
  txid?: string;         // referência da fatura, max 25 chars alfanumeric
  descricao?: string;    // max 72 chars
}

export interface PixChaveParaCobranca {
  valor: string;
}

export interface PixBrCodeComChaveSelecionada {
  pixCode: string;
  chaveIndice: number;
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${id}${len}${value}`;
}

function crc16ccitt(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

function limpar(str: string, max: number): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .trim()
    .substring(0, max);
}

export function gerarPixBrCode(params: PixBrCodeParams): string {
  const { chave, valor, nomeRecebedor, cidadeRecebedor, txid, descricao } = params;

  // 26: Merchant Account Information
  let merchant = tlv("00", "BR.GOV.BCB.PIX");
  merchant += tlv("01", chave);
  if (descricao) merchant += tlv("02", descricao.substring(0, 72));

  // 62: Additional Data Field Template
  const txidClean = (txid ?? "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 25) || "***";
  const addData = tlv("05", txidClean);

  const nome  = limpar(nomeRecebedor,   25) || "RECEBEDOR";
  const cidade = limpar(cidadeRecebedor, 15) || "CIDADE";

  let payload = "";
  payload += tlv("00", "01");              // Payload Format Indicator
  payload += tlv("26", merchant);          // Merchant Account Information
  payload += tlv("52", "0000");            // MCC
  payload += tlv("53", "986");             // BRL
  if (valor > 0) payload += tlv("54", valor.toFixed(2));
  payload += tlv("58", "BR");             // Country Code
  payload += tlv("59", nome);             // Merchant Name
  payload += tlv("60", cidade);           // Merchant City
  payload += tlv("62", addData);          // Additional Data
  payload += "6304";                       // CRC placeholder

  return payload + crc16ccitt(payload);
}

/**
 * Gera um BR Code a partir da chave que o operador selecionou no composer.
 * O índice normalizado retorna ao primeiro item somente quando a lista de
 * chaves mudou e a opção anterior já não existe.
 */
export function gerarPixBrCodeComChaveSelecionada(
  chaves: readonly PixChaveParaCobranca[],
  chaveIndice: number,
  params: Omit<PixBrCodeParams, "chave">,
): PixBrCodeComChaveSelecionada | null {
  if (chaves.length === 0) return null;

  const indiceNormalizado =
    Number.isInteger(chaveIndice) && chaveIndice >= 0 && chaveIndice < chaves.length
      ? chaveIndice
      : 0;
  const chave = chaves[indiceNormalizado];

  return {
    chaveIndice: indiceNormalizado,
    pixCode: gerarPixBrCode({ ...params, chave: chave.valor }),
  };
}

/** Formata o tipo da chave para exibição */
export function labelTipoChave(tipo: string): string {
  const labels: Record<string, string> = {
    cpf:       "CPF",
    cnpj:      "CNPJ",
    email:     "E-mail",
    telefone:  "Telefone",
    aleatoria: "Chave Aleatória (EVP)",
  };
  return labels[tipo] ?? tipo;
}

/** Retorna se um link público pode ser aberto ou enviado com segurança. */
export function isUrlHttpSegura(valor: string | null | undefined): valor is string {
  if (!valor || /\s/.test(valor)) return false;

  try {
    const url = new URL(valor);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Validação básica de formato de chave */
export function validarChavePix(tipo: string, valor: string): string | null {
  const v = valor.trim();
  if (!v) return "Informe o valor da chave.";
  if (tipo === "cpf"  && !/^\d{11}$/.test(v.replace(/\D/g, "")))
    return "CPF deve ter 11 dígitos.";
  if (tipo === "cnpj" && !/^\d{14}$/.test(v.replace(/\D/g, "")))
    return "CNPJ deve ter 14 dígitos.";
  if (tipo === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
    return "E-mail inválido.";
  if (tipo === "telefone" && !/^\+?[\d\s()-]{10,15}$/.test(v))
    return "Telefone inválido (ex: +5511999998888).";
  return null;
}
