import type { IncomingMessage, ServerResponse } from "node:http";

const ALLOWED_USERS = new Set(["hatice", "ahmet", "ayse"]);

const NETGSM_ERRORS: Record<string, string> = {
  "20": "Mesaj metni hatalı veya karakter sınırı aşıldı.",
  "30": "Netgsm kullanıcı adı/şifre hatalı veya API izni yok (IP kısıtı olabilir).",
  "40": "Mesaj başlığı (msgheader) Netgsm’de tanımlı değil.",
  "50": "İYS kontrollü gönderim bu hesapta yapılamıyor.",
  "51": "İYS marka bilgisi bulunamadı.",
  "70": "Hatalı sorgu — parametre eksik veya hatalı.",
  "80": "Gönderim sınırı aşıldı.",
  "85": "Aynı numaraya çok sık gönderim (1 dk içinde 20’den fazla).",
};

const SUCCESS_CODES = new Set(["00", "01", "02"]);

type NetgsmCreds = {
  usercode: string;
  password: string;
  msgheader: string;
};

type NetgsmSendResult =
  | { ok: true; jobId?: string; raw: string }
  | { ok: false; error: string; raw: string; code?: string };

type SmsPayload = { phones?: string[]; message?: string; adminMessage?: string };

function headerValue(headers: IncomingMessage["headers"], name: string) {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] || "";
  return String(value || "");
}

function cleanEnv(value: string | undefined) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/[\u0000-\u001F]/g, "")
    .trim();
}

function getNetgsmCreds(): NetgsmCreds | null {
  const usercode = cleanEnv(process.env.NETGSM_USERCODE) || cleanEnv(process.env.NETGSM_USERNAME);
  const password = cleanEnv(process.env.NETGSM_PASSWORD);
  const msgheader = cleanEnv(process.env.NETGSM_MSGHEADER);
  if (!usercode || !password || !msgheader) return null;
  return { usercode, password, msgheader };
}

function normalizeTrMobile(raw: string): string | null {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("90") && digits.length >= 12) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 11) digits = digits.slice(1);
  if (digits.length !== 10 || !digits.startsWith("5")) return null;
  return digits;
}

function adminSmsPhonesFromEnv(): string[] {
  const raw = process.env.NETGSM_ADMIN_PHONES || "05444060508";
  return [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((part) => normalizeTrMobile(part))
        .filter((part): part is string => Boolean(part)),
    ),
  ];
}

function parseNetgsmResult(text: string): NetgsmSendResult {
  const raw = text.trim();
  let code = "";
  let jobId: string | undefined;

  if (raw.startsWith("{") || raw.startsWith("[")) {
    try {
      const json = JSON.parse(raw) as {
        code?: string | number;
        jobid?: string | number;
        jobId?: string | number;
        bulkid?: string | number;
      };
      code = String(json.code ?? "").trim();
      jobId = String(json.jobid ?? json.jobId ?? json.bulkid ?? "").trim() || undefined;
    } catch {
      code = "";
    }
  }

  if (!code) {
    const parts = raw.split(/\s+/);
    code = parts[0] || "";
    jobId = parts[1];
  }

  if (SUCCESS_CODES.has(code)) return { ok: true, jobId, raw };
  const hint = NETGSM_ERRORS[code] || `Netgsm yanıtı: ${raw || "boş"}`;
  return { ok: false, error: hint, raw, code };
}

function shouldFallback(result: NetgsmSendResult) {
  if (result.ok) return false;
  if (result.code === "30" || result.code === "70") return true;
  if (result.code && NETGSM_ERRORS[result.code]) return false;
  const raw = result.raw.toLowerCase();
  return !raw || raw.includes("<html") || raw.includes("not found") || raw.includes("cannot post");
}

async function netgsmSendRest(phones: string[], message: string, creds: NetgsmCreds) {
  const auth = Buffer.from(`${creds.usercode}:${creds.password}`).toString("base64");
  const res = await fetch("https://api.netgsm.com.tr/sms/rest/v2/send", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      msgheader: creds.msgheader,
      encoding: "TR",
      iysfilter: "0",
      appname: "ders-plus-finans",
      messages: phones.map((no) => ({ msg: message, no })),
    }),
  });
  return parseNetgsmResult(await res.text());
}

async function netgsmSendGet(phones: string[], message: string, creds: NetgsmCreds) {
  const url = new URL("https://api.netgsm.com.tr/sms/send/get");
  url.searchParams.set("usercode", creds.usercode);
  url.searchParams.set("password", creds.password);
  url.searchParams.set("gsmno", phones.map((no) => (no.startsWith("90") ? no : `90${no}`)).join(","));
  url.searchParams.set("message", message);
  url.searchParams.set("msgheader", creds.msgheader);
  url.searchParams.set("encoding", "TR");
  url.searchParams.set("filter", "0");
  const res = await fetch(url.toString(), { method: "GET" });
  return parseNetgsmResult(await res.text());
}

async function sendNetgsmSms(phones: string[], message: string, creds: NetgsmCreds) {
  const rest = await netgsmSendRest(phones, message, creds);
  if (rest.ok || !shouldFallback(rest)) return rest;
  return netgsmSendGet(phones, message, creds);
}

function isAllowedOrigin(origin: string, referer: string) {
  if (process.env.VERCEL !== "1") return true;
  const allowed = [
    "https://finans.dersplusakademi.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ];
  if (allowed.some((item) => origin === item || referer.startsWith(item))) return true;
  return /^https:\/\/ders-plus-finans[a-z0-9-]*\.vercel\.app$/i.test(origin);
}

export async function handleSmsPost(input: {
  origin: string;
  referer: string;
  user: string;
  payload: unknown;
}): Promise<{ status: number; json: unknown }> {
  if (!isAllowedOrigin(input.origin, input.referer)) {
    return { status: 403, json: { error: "İstek kaynağı kabul edilmedi." } };
  }

  const user = input.user.trim().toLocaleLowerCase("tr");
  if (!ALLOWED_USERS.has(user)) {
    return { status: 401, json: { error: "SMS göndermek için giriş yapın." } };
  }

  const creds = getNetgsmCreds();
  if (!creds) {
    return {
      status: 503,
      json: {
        error:
          "Netgsm yapılandırılmamış. Vercel’de NETGSM_USERCODE, NETGSM_PASSWORD, NETGSM_MSGHEADER ekleyin.",
      },
    };
  }

  const payload = (input.payload ?? {}) as SmsPayload;
  const message = String(payload.message ?? "").trim();
  if (!message) return { status: 400, json: { error: "Mesaj zorunlu." } };
  if ([...message].length > 1000) {
    return { status: 400, json: { error: "Mesaj çok uzun (en fazla ~1000 karakter)." } };
  }

  const phones = [
    ...new Set(
      (payload.phones ?? [])
        .map((item) => normalizeTrMobile(String(item)))
        .filter((item): item is string => Boolean(item)),
    ),
  ];

  const adminMessage = String(payload.adminMessage ?? "").trim();
  const adminPhones = adminMessage ? adminSmsPhonesFromEnv() : [];

  if (phones.length === 0 && adminPhones.length === 0) {
    return { status: 400, json: { error: "Geçerli telefon yok." } };
  }

  let parentResult: NetgsmSendResult | null = null;
  if (phones.length > 0) {
    parentResult = await sendNetgsmSms(phones, message, creds);
  }

  if (adminPhones.length > 0 && adminMessage) {
    await sendNetgsmSms(adminPhones, adminMessage, creds);
  }

  if (parentResult && !parentResult.ok) {
    return { status: 502, json: { error: parentResult.error, sent: 0 } };
  }

  return { status: 200, json: { ok: true, sent: phones.length } };
}

function readJsonBody(req: IncomingMessage & { body?: unknown }) {
  return new Promise<unknown>((resolve, reject) => {
    if (req.body !== undefined) {
      resolve(req.body);
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, json: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(json));
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Geçersiz istek." });
    return;
  }

  const result = await handleSmsPost({
    origin: headerValue(req.headers, "origin"),
    referer: headerValue(req.headers, "referer"),
    user: headerValue(req.headers, "x-dersplus-user"),
    payload,
  });
  sendJson(res, result.status, result.json);
}
