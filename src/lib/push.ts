import { formatMoney } from "@/lib/format";

export function paymentReceivedPushCopy(input: {
  studentName: string;
  amount: number;
  installmentNo: number | null;
  collectedBy: string;
}) {
  const part =
    input.installmentNo && input.installmentNo > 0 ? `${input.installmentNo}. taksit` : "ödeme";
  return {
    title: "Ödeme alındı",
    body: `${input.studentName} · ${part} · ${formatMoney(input.amount)} · ${input.collectedBy}`,
  };
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

async function pushHeaders(username: string) {
  return {
    "Content-Type": "application/json",
    "x-dersplus-user": username.trim(),
  };
}

export async function sendAdminCollectionPush(input: {
  studentName: string;
  studentId: string;
  amount: number;
  installmentNo?: number | null;
  collectedBy?: string;
  username?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const copy = paymentReceivedPushCopy({
    studentName: input.studentName,
    amount: input.amount,
    installmentNo: input.installmentNo ?? null,
    collectedBy: input.collectedBy?.trim() || "Finans",
  });
  try {
    const res = await fetch("/api/notifications/push", {
      method: "POST",
      headers: await pushHeaders(input.username || ""),
      body: JSON.stringify({
        action: "notify",
        title: copy.title,
        body: copy.body,
        url: `https://finans.dersplusakademi.com/ogrenciler/${encodeURIComponent(input.studentId)}`,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) return { ok: false, error: data.error || "Bildirim gönderilemedi." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Bildirim gönderilemedi." };
  }
}

export function canUseWebPush() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function enableFinancePush(username: string): Promise<{ ok: boolean; error?: string }> {
  if (!canUseWebPush()) {
    return { ok: false, error: "Bu tarayıcı finans bildirimini desteklemiyor." };
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, error: "Bildirim izni verilmedi." };
  }
  const keyRes = await fetch("/api/notifications/push");
  const keyData = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
  const publicKey =
    keyData.publicKey ||
    "BM3Z0TQT5CStAJGGrBxqnQ5SJoZdRs0e8H4H1ZIX1Nu9QjJhEdjxEcj7gnVSiaV6DHE7IVaaRrGFzMp5j4uTWSw";
  if (!publicKey) return { ok: false, error: "Bildirim anahtarı alınamadı." };

  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));
  const res = await fetch("/api/notifications/push", {
    method: "POST",
    headers: await pushHeaders(username),
    body: JSON.stringify({ action: "subscribe", subscription }),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) return { ok: false, error: data.error || "Bildirim kaydı yapılamadı." };
  return { ok: true };
}
