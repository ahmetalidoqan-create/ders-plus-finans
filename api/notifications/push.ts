import type { IncomingMessage, ServerResponse } from "node:http";

const ALLOWED_USERS = new Set(["hatice", "ahmet"]);
const PANEL_PUSH_URL = "https://panel.dersplusakademi.com/api/notifications/finance-push";

type PushPayload = { title?: string; body?: string; url?: string };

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

export async function handlePushPost(input: {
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
    return { status: 401, json: { error: "Bildirim göndermek için giriş yapın." } };
  }

  const secret = cleanEnv(process.env.FINANS_PUSH_SECRET);
  if (!secret) {
    return { status: 503, json: { error: "Bildirim yapılandırılmamış." } };
  }

  const payload = (input.payload ?? {}) as PushPayload;
  const title = String(payload.title ?? "").trim();
  const body = String(payload.body ?? "").trim();
  if (!title || !body) {
    return { status: 400, json: { error: "Başlık ve mesaj zorunlu." } };
  }

  const targetUrl = String(payload.url ?? "").trim() || "https://finans.dersplusakademi.com";
  try {
    const res = await fetch(PANEL_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-finans-push-secret": secret,
      },
      body: JSON.stringify({ title, body, url: targetUrl }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; id?: string };
    if (!res.ok) {
      return { status: res.status, json: { error: data.error || "Bildirim gönderilemedi." } };
    }
    return { status: 200, json: { ok: true, id: data.id } };
  } catch {
    return { status: 502, json: { error: "Bildirim gönderilemedi." } };
  }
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

  const result = await handlePushPost({
    origin: headerValue(req.headers, "origin"),
    referer: headerValue(req.headers, "referer"),
    user: headerValue(req.headers, "x-dersplus-user"),
    payload,
  });
  sendJson(res, result.status, result.json);
}
