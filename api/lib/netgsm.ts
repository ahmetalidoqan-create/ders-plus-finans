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

export type NetgsmCreds = {
  usercode: string;
  password: string;
  msgheader: string;
};

export type NetgsmSendResult =
  | { ok: true; jobId?: string; raw: string }
  | { ok: false; error: string; raw: string; code?: string };

export function getNetgsmCreds(): NetgsmCreds | null {
  const usercode = process.env.NETGSM_USERCODE?.trim() || process.env.NETGSM_USERNAME?.trim();
  const password = process.env.NETGSM_PASSWORD?.trim();
  const msgheader = process.env.NETGSM_MSGHEADER?.trim();
  if (!usercode || !password || !msgheader) return null;
  return { usercode, password, msgheader };
}

export function adminSmsPhonesFromEnv(): string[] {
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

export function normalizeTrMobile(raw: string): string | null {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("90") && digits.length >= 12) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 11) digits = digits.slice(1);
  if (digits.length !== 10 || !digits.startsWith("5")) return null;
  return digits;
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

export async function sendNetgsmSms(
  phones: string[],
  message: string,
  creds: NetgsmCreds,
): Promise<NetgsmSendResult> {
  const rest = await netgsmSendRest(phones, message, creds);
  if (rest.ok || !shouldFallback(rest)) return rest;
  return netgsmSendGet(phones, message, creds);
}
