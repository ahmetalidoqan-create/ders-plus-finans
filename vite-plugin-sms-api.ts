import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { POST } from "./api/notifications/sms.ts";

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function attachSmsApi(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/notifications/sms", (req, res, next) => {
    if (req.method !== "POST") {
      next();
      return;
    }
    void handle(req, res);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  try {
    const body = await readBody(req);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (!value) continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    const request = new Request("http://localhost/api/notifications/sms", {
      method: "POST",
      headers,
      body,
    });
    const response = await POST(request);
    const text = await response.text();
    res.statusCode = response.status;
    res.setHeader("Content-Type", response.headers.get("Content-Type") || "application/json; charset=utf-8");
    res.end(text);
  } catch {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "SMS gönderilemedi." }));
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
