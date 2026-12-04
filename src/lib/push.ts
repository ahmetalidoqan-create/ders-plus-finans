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
      headers: {
        "Content-Type": "application/json",
        "x-dersplus-user": input.username?.trim() || "",
      },
      body: JSON.stringify({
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
