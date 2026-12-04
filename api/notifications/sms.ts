import {
  adminSmsPhonesFromEnv,
  getNetgsmCreds,
  normalizeTrMobile,
  sendNetgsmSms,
} from "../lib/netgsm.ts";

export const config = { runtime: "nodejs" };

const ALLOWED_USERS = new Set(["hatice", "ahmet"]);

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
