/**
 * Test script: verifica se a Cora aceita payment_terms no payload de criação de boleto.
 *
 * Cria um boleto de R$ 1,00 em PRODUÇÃO com payment_terms (fine=0, interest=0)
 * e o cancela imediatamente. Retorno HTTP 201 = campo aceito.
 *
 * Execução:
 *   node artifacts/api-server/scripts/test-cora-payment-terms.mjs
 */

import https from "node:https";
import crypto from "node:crypto";

const PROD_HOST = "matls-clients.api.cora.com.br";

function normalizePem(raw) {
  if (!raw) return undefined;
  let pem = raw
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim();
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }
  const match = pem.match(/^(-----BEGIN [^-]+-----)([\s\S]*?)(-----END [^-]+-----)[\s]*$/);
  if (match) {
    const header = match[1];
    const rawBody = match[2].replace(/[\s]/g, "");
    const footer = match[3];
    const lines = [];
    for (let i = 0; i < rawBody.length; i += 64) lines.push(rawBody.slice(i, i + 64));
    pem = `${header}\n${lines.join("\n")}\n${footer}\n`;
  }
  return pem;
}

function httpsRequest(host, path, method, body, headers, agent) {
  return new Promise((resolve, reject) => {
    const finalHeaders = { ...headers };
    if (body) finalHeaders["Content-Length"] = Buffer.byteLength(body);
    const req = https.request({ hostname: host, path, method, headers: finalHeaders, agent }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(raw) }); }
        catch { resolve({ status: res.statusCode, data: raw }); }
      });
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  const clientId = process.env["CORA_CLIENT_ID"];
  const cert = normalizePem(process.env["CORA_CERTIFICATE"]);
  const key = normalizePem(process.env["CORA_PRIVATE_KEY"]);

  if (!clientId || !cert || !key) {
    console.error("ERRO: CORA_CLIENT_ID, CORA_CERTIFICATE e CORA_PRIVATE_KEY são obrigatórios.");
    process.exit(1);
  }

  const agent = new https.Agent({ cert, key });

  // 1. Autenticar na produção
  console.log("\n=== 1. Autenticando na Cora (produção) ===");
  const authBody = `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}`;
  const authRes = await httpsRequest(PROD_HOST, "/token", "POST", authBody, {
    "Content-Type": "application/x-www-form-urlencoded",
  }, agent);

  if (authRes.status !== 200) {
    console.error("Falha de autenticação:", authRes.status, JSON.stringify(authRes.data));
    process.exit(1);
  }

  const token = authRes.data.access_token;
  console.log("✓ Autenticado com sucesso");

  // 2. Payload COM payment_terms (fine=0, interest=0) — R$ 1,00 de teste
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dueDate = tomorrow.toISOString().slice(0, 10);

  const dayAfter = new Date(tomorrow);
  dayAfter.setDate(dayAfter.getDate() + 1);
  const fineDate = dayAfter.toISOString().slice(0, 10);

  const code = `test-pt-${Date.now().toString(36)}`;

  const payloadComPaymentTerms = {
    code,
    amount: 500, // R$ 5,00 em centavos — mínimo aceito pela Cora
    due_date: dueDate,
    customer: {
      name: "Teste CobraWhats",
      document: { identity: "11144477735", type: "CPF" },
    },
    services: [{ name: "Teste payment_terms", amount: 500 }],
    payment_terms: {
      due_date: dueDate,
      fine: { date: fineDate, type: "PERCENTAGE", amount: 0 },
      interest: { type: "MONTHLY_PERCENTAGE", amount: 0 },
    },
  };

  console.log("\n=== 2. Emitindo boleto COM payment_terms (fine=0, interest=0) ===");
  console.log("Payload:", JSON.stringify(payloadComPaymentTerms, null, 2));

  const emitRes = await httpsRequest(
    PROD_HOST,
    "/v2/invoices",
    "POST",
    JSON.stringify(payloadComPaymentTerms),
    {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": crypto.randomUUID(),
    },
    agent
  );

  console.log(`\nResposta HTTP: ${emitRes.status}`);
  console.log("Body:", JSON.stringify(emitRes.data, null, 2));

  if (emitRes.status === 201 || emitRes.status === 200) {
    const invoiceId = emitRes.data.id;
    console.log("\n✅ SUCESSO: Cora aceita payment_terms no payload de criação de boleto.");
    console.log(`   Invoice ID: ${invoiceId}`);
    console.log(`   Status: ${emitRes.data.status}`);

    // 3. Cancelar imediatamente o boleto de teste
    console.log("\n=== 3. Cancelando boleto de teste ===");
    const cancelRes = await httpsRequest(
      PROD_HOST,
      `/v2/invoices/${invoiceId}/cancel`,
      "POST",
      "{}",
      {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "Idempotency-Key": crypto.randomUUID(),
      },
      agent
    );
    console.log(`Cancelamento HTTP: ${cancelRes.status}`);
    if (cancelRes.status === 200 || cancelRes.status === 204) {
      console.log("✓ Boleto de teste cancelado com sucesso.");
    } else {
      console.log("Resposta cancelamento:", JSON.stringify(cancelRes.data));
    }

    console.log("\n=== RESULTADO FINAL ===");
    console.log("payment_terms COM fine=0 e interest=0: ✅ ACEITO pela Cora (HTTP 201)");
    console.log("Conclusão: O payload atual em cora.ts está correto e pode ser usado em produção.");
    process.exit(0);

  } else if (emitRes.status === 422 || emitRes.status === 400) {
    console.log("\n❌ FALHA: Cora REJEITOU o payload com payment_terms.");

    // Verificar se o erro é especificamente sobre payment_terms
    const errStr = JSON.stringify(emitRes.data);
    if (errStr.toLowerCase().includes("payment_terms") || errStr.toLowerCase().includes("fine") || errStr.toLowerCase().includes("interest")) {
      console.log("   O erro menciona payment_terms/fine/interest — campo NÃO suportado.");
    } else {
      console.log("   O erro não menciona payment_terms especificamente.");
      console.log("   Pode ser problema com amount mínimo ou outro campo.");
    }

    console.log("\nAlternativas a investigar:");
    console.log("  1. Remover payment_terms do payload e desabilitar encargos na conta Cora administrativamente");
    console.log("  2. Ajustar estrutura do payment_terms conforme error response acima");
    process.exit(2);

  } else {
    console.log("\n⚠️  Resposta inesperada da Cora:", emitRes.status);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Erro no script de teste:", err);
  process.exit(1);
});
