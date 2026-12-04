import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { handleSmsPost } from "./api/notifications/sms.ts";
import { handlePushGet, handlePushPost } from "./api/notifications/push.ts";

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function headerValue(headers: IncomingMessage["headers"], name: string) {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] || "";
  return String(value || "");
}

function attachSmsApi(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/notifications/sms", (req, res, next) => {
    if (req.method !== "POST") {
      next();
      return;
    }
    void handle(req, res, "sms");
  });
  server.middlewares.use("/api/notifications/push", (req, res, next) => {
    if (req.method === "GET") {
      const result = handlePushGet();
      res.statusCode = result.status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(result.json));
      return;
    }
    if (req.method !== "POST") {
      next();
      return;
    }
    void handle(req, res, "push");
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, kind: "sms" | "push") {
  try {
    const raw = await readBody(req);
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const input = {
      origin: headerValue(req.headers, "origin"),
      referer: headerValue(req.headers, "referer"),
      user: headerValue(req.headers, "x-dersplus-user"),
      payload,
    };
    const result = kind === "sms" ? await handleSmsPost(input) : await handlePushPost(input);
    res.statusCode = result.status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(result.json));
  } catch {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: kind === "sms" ? "SMS gönderilemedi." : "Bildirim gönderilemedi." }));
  }
}

export function smsApiPlugin(): Plugin {
  return {
    name: "dersplus-sms-api",
    configureServer(server) {
      attachSmsApi(server);
    },
    configurePreviewServer(server) {
      attachSmsApi(server);
    },
  };
}
