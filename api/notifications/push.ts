import { createHash as sha256 } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

const ALLOWED_USERS = new Set(["hatice", "ahmet", "ayse"]);
const TARGET_USERS = ["hatice", "ahmet"];
const PUSH_RECEIPT_NO = "PUSH-SUB";
const DEFAULT_VAPID_PUBLIC =
  "BM3Z0TQT5CStAJGGrBxqnQ5SJoZdRs0e8H4H1ZIX1Nu9QjJhEdjxEcj7gnVSiaV6DHE7IVaaRrGFzMp5j4uTWSw";
const SUPABASE_URL = "https://wfvwjyzkneinfifkjirc.supabase.co";
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_wwTnvjwLLnRRG-AiZw5QfQ_6nj6NBam";

type PushPayload = {
  action?: string;
  title?: string;
  body?: string;
  url?: string;
  subscription?: {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
};

type WebPushSub = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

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

function vapidPublicKey() {
  return cleanEnv(process.env.VAPID_PUBLIC_KEY) || DEFAULT_VAPID_PUBLIC;
}

function vapidPrivateKey() {
  return cleanEnv(process.env.VAPID_PRIVATE_KEY);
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

function subId(endpoint: string) {
  return `pushsub-${sha256("sha256").update(endpoint).digest("hex").slice(0, 24)}`;
}

async function supabaseRequest(path: string, init?: RequestInit) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { error: text };
  }
  return { ok: res.ok, status: res.status, json };
}

function parseSub(raw: unknown): WebPushSub | null {
  const row = raw as {
    endpoint?: string;
    p256dh?: string;
    auth?: string;
    description?: string;
  };
  if (row.endpoint && row.p256dh && row.auth) {
    return { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
  }
  try {
    const parsed = JSON.parse(String(row.description ?? "")) as WebPushSub;
    if (parsed.endpoint && parsed.keys?.p256dh && parsed.keys?.auth) return parsed;
  } catch {
    return null;
  }
  return null;
}

async function saveSubscription(username: string, sub: WebPushSub) {
  const id = subId(sub.endpoint);
  const table = await supabaseRequest("push_subscriptions?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id,
      username,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
    }),
  });
  if (table.ok || table.status === 201 || table.status === 409) return true;
  const receipts = await supabaseRequest("receipts?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id,
      receipt_no: PUSH_RECEIPT_NO,
      date: "2000-01-01",
      student_id: null,
      student_name: username,
      classroom: "",
      phone: "",
      parent_phone: "",
      description: JSON.stringify(sub),
      method_label: "push",
      agreement_total: 0,
      paid_this: 0,
      paid_total: 0,
      remaining: 0,
      remaining_installments: 0,
    }),
  });
  return receipts.ok || receipts.status === 201 || receipts.status === 409;
}

function uniqueSubs(items: WebPushSub[]) {
  const seen = new Set<string>();
  const out: WebPushSub[] = [];
  for (const item of items) {
    if (seen.has(item.endpoint)) continue;
    seen.add(item.endpoint);
    out.push(item);
  }
  return out;
}

async function loadTargetSubscriptions(): Promise<WebPushSub[]> {
  const users = TARGET_USERS.map(encodeURIComponent).join(",");
  const table = await supabaseRequest(
    `push_subscriptions?username=in.(${users})&select=endpoint,p256dh,auth`,
  );
  if (table.ok && Array.isArray(table.json) && table.json.length > 0) {
    return uniqueSubs(table.json.map(parseSub).filter((item): item is WebPushSub => Boolean(item)));
  }
  const receipts = await supabaseRequest(
    `receipts?receipt_no=eq.${PUSH_RECEIPT_NO}&student_name=in.(${users})&select=description`,
  );
  if (!receipts.ok || !Array.isArray(receipts.json)) return [];
  return uniqueSubs(receipts.json.map(parseSub).filter((item): item is WebPushSub => Boolean(item)));
}

async function dropDeadSubscription(endpoint: string) {
  const id = subId(endpoint);
  await supabaseRequest(`push_subscriptions?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  await supabaseRequest(`receipts?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
}

async function loadWebPush() {
  const privateKey = vapidPrivateKey();
  if (!privateKey) return null;
  const mod = await import("web-push");
  const webpush = (mod.default ?? mod) as typeof import("web-push");
  webpush.setVapidDetails("mailto:info@dersplus.com", vapidPublicKey(), privateKey);
  return webpush;
}

export function handlePushGet(): { status: number; json: unknown } {
  return { status: 200, json: { publicKey: vapidPublicKey() } };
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
    return { status: 401, json: { error: "Bildirim için giriş yapın." } };
  }

  const payload = (input.payload ?? {}) as PushPayload;
  const action = String(payload.action ?? "notify").trim();

  if (action === "subscribe") {
    if (!TARGET_USERS.includes(user)) {
      return { status: 200, json: { ok: true, skipped: true } };
    }
    const endpoint = String(payload.subscription?.endpoint ?? "").trim();
    const p256dh = String(payload.subscription?.keys?.p256dh ?? "").trim();
    const auth = String(payload.subscription?.keys?.auth ?? "").trim();
    if (!endpoint || !p256dh || !auth) {
      return { status: 400, json: { error: "Abonelik eksik." } };
    }
    const saved = await saveSubscription(user, { endpoint, keys: { p256dh, auth } });
    if (!saved) return { status: 502, json: { error: "Bildirim aboneliği kaydedilemedi." } };
    return { status: 200, json: { ok: true } };
  }

  const title = String(payload.title ?? "").trim();
  const body = String(payload.body ?? "").trim();
  if (!title || !body) {
    return { status: 400, json: { error: "Başlık ve mesaj zorunlu." } };
  }
  const webpush = await loadWebPush();
  if (!webpush) {
    return { status: 503, json: { error: "Bildirim anahtarı yapılandırılmamış." } };
  }

  const targetUrl = String(payload.url ?? "").trim() || "https://finans.dersplusakademi.com";
  const subs = await loadTargetSubscriptions();
  if (subs.length === 0) {
    return { status: 422, json: { error: "Finans uygulamasında bildirim izni henüz verilmedi." } };
  }

  let sent = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        sub,
        JSON.stringify({ title, body, url: targetUrl }),
        { urgency: "high", TTL: 60 * 60 * 12 },
      );
      sent += 1;
    } catch (error) {
      const statusCode = Number((error as { statusCode?: number }).statusCode ?? 0);
      if (statusCode === 404 || statusCode === 410) await dropDeadSubscription(sub.endpoint);
    }
  }

  if (sent === 0) {
    return { status: 422, json: { error: "Bildirim gönderilemedi. Finans uygulamasında bildirim iznini açın." } };
  }
  return { status: 200, json: { ok: true, sent } };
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
      } catch (err) {
        reject(err);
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
  if (req.method === "GET") {
    sendJson(res, 200, handlePushGet().json);
    return;
  }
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
