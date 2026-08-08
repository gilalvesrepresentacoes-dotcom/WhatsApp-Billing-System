/**
 * Cancels a specific Cora invoice by ID.
 * Usage: node artifacts/api-server/scripts/cancel-cora-invoice.mjs <invoiceId>
 */
import https from "node:https";
import crypto from "node:crypto";

const PROD_HOST = "matls-clients.api.cora.com.br";

function normalizePem(raw) {
  if (!raw) return undefined;
  let pem = raw.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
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
  const invoiceId = process.argv[2];
  if (!invoiceId) { console.error("Usage: node cancel-cora-invoice.mjs <invoiceId>"); process.exit(1); }

  const agent = new https.Agent({
    cert: normalizePem(process.env["CORA_CERTIFICATE"]),
    key: normalizePem(process.env["CORA_PRIVATE_KEY"]),
  });

  const authBody = `grant_type=client_credentials&client_id=${encodeURIComponent(process.env["CORA_CLIENT_ID"])}`;
  const authRes = await httpsRequest(PROD_HOST, "/token", "POST", authBody, {
    "Content-Type": "application/x-www-form-urlencoded",
  }, agent);
  if (authRes.status !== 200) { console.error("Auth failed:", authRes.status, authRes.data); process.exit(1); }
  const token = authRes.data.access_token;

  // First, check current status
  const getRes = await httpsRequest(PROD_HOST, `/v2/invoices/${invoiceId}`, "GET", null, {
    Authorization: `Bearer ${token}`,
  }, agent);
  console.log("Current status:", getRes.status, JSON.stringify({ status: getRes.data?.status, id: getRes.data?.id }));

  const cancelRes = await httpsRequest(PROD_HOST, `/v2/invoices/${invoiceId}/cancel`, "POST", "{}", {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    "Idempotency-Key": crypto.randomUUID(),
  }, agent);
  console.log("Cancel response:", cancelRes.status, JSON.stringify(cancelRes.data));
}

main().catch(console.error);
