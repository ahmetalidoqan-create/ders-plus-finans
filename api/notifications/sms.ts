export const config = { runtime: "nodejs" };

const ALLOWED_USERS = new Set(["hatice", "ahmet"]);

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

function getNetgsmCreds(): NetgsmCreds | null {
  const usercode = process.env.NETGSM_USERCODE?.trim() || process.env.NETGSM_USERNAME?.trim();
  const password = process.env.NETGSM_PASSWORD?.trim();
  const msgheader = process.env.NETGSM_MSGHEADER?.trim();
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
  const raw = process.env.NETGSM_ADMIN_PHONES ?? "";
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
  url.searchParams.set("gsmno", phones.join(","));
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

function isAllowedRequest(request: Request) {
  if (process.env.VERCEL !== "1") return true;
  const origin = request.headers.get("origin") || "";
  const referer = request.headers.get("referer") || "";
  const allowed = [
    "https://finans.dersplusakademi.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ];
  if (allowed.some((item) => origin === item || referer.startsWith(item))) return true;
  return /^https:\/\/ders-plus-finans[a-z0-9-]*\.vercel\.app$/i.test(origin);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export default async function handler(request: Request) {
  if (request.method === "POST") return POST(request);
  return json({ error: "Method not allowed" }, 405);
}

export async function POST(request: Request) {
  if (!isAllowedRequest(request)) {
    return json({ error: "İstek kaynağı kabul edilmedi." }, 403);
  }

  const user = String(request.headers.get("x-dersplus-user") || "")
    .trim()
    .toLocaleLowerCase("tr");
  if (!ALLOWED_USERS.has(user)) {
    return json({ error: "SMS göndermek için giriş yapın." }, 401);
  }

  const creds = getNetgsmCreds();
  if (!creds) {
    return json(
      {
        error:
          "Netgsm yapılandırılmamış. Vercel’de NETGSM_USERCODE, NETGSM_PASSWORD, NETGSM_MSGHEADER ekleyin.",
      },
      503,
    );
  }

  let payload: { phones?: string[]; message?: string; adminMessage?: string };
  try {
    payload = (await request.json()) as { phones?: string[]; message?: string; adminMessage?: string };
  } catch {
    return json({ error: "Geçersiz istek." }, 400);
  }

  const message = String(payload.message ?? "").trim();
  if (!message) return json({ error: "Mesaj zorunlu." }, 400);
  if ([...message].length > 1000) {
    return json({ error: "Mesaj çok uzun (en fazla ~1000 karakter)." }, 400);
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
    return json({ error: "Geçerli telefon yok." }, 400);
  }

  if (phones.length > 0) {
    const result = await sendNetgsmSms(phones, message, creds);
    if (!result.ok) return json({ error: result.error, sent: 0 }, 502);
  }

  if (adminPhones.length > 0 && adminMessage) {
    await sendNetgsmSms(adminPhones, adminMessage, creds);
  }

  return json({
    ok: true,
    sent: phones.length,
  });
}
