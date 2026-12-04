import { formatMoney } from "@/lib/format";
import { normalizeTrMobile } from "@/lib/phone";
import { publicMakbuzUrl } from "@/lib/receipt";
import { sendAdminCollectionPush } from "@/lib/push";
import type { Student } from "@/types";

export type PaymentSmsResult = {
  phones: string[];
  ok: boolean;
  error?: string;
};

export function parentPhonesOf(student: Student) {
  const phones = [student.parentPhone, student.phone]
    .map((value) => normalizeTrMobile(value || ""))
    .filter((value): value is string => Boolean(value));
  return [...new Set(phones)];
}

export function parentPaymentSmsCopy(studentName: string, makbuzUrl?: string) {
  if (makbuzUrl) {
    return `Ders Plus: ${studentName} için ödemeniz alınmıştır, teşekkür ederiz. Makbuzu buradan inceleyebilirsiniz: ${makbuzUrl}`;
  }
  return `Ders Plus: ${studentName} için ödemeniz alınmıştır, teşekkür ederiz.`;
}

export function paymentReceivedSmsCopy(input: {
  studentName: string;
  amount: number;
  installmentNo: number | null;
  collectedBy: string;
}) {
  const part =
    input.installmentNo && input.installmentNo > 0 ? `${input.installmentNo}. taksit` : "ödeme";
  return `Ders Plus: ${input.studentName} · ${part} · ${formatMoney(input.amount)} tahsil edildi · ${input.collectedBy}`;
}

export async function sendSmsNotify(input: {
  phones: string[];
  message: string;
  adminMessage?: string;
  username?: string;
}): Promise<{ ok: boolean; sent?: number; error?: string }> {
  const phones = [...new Set(input.phones.filter(Boolean))];
  if (phones.length === 0 && !input.adminMessage) {
    return { ok: false, error: "SMS için geçerli telefon yok." };
  }
  try {
    const res = await fetch("/api/notifications/sms", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-dersplus-user": input.username?.trim() || "",
      },
      body: JSON.stringify({
        phones,
        message: input.message,
        adminMessage: input.adminMessage,
      }),
    });
    const data = (await res.json()) as { error?: string; sent?: number };
    if (!res.ok) return { ok: false, error: data.error || "SMS gönderilemedi." };
    return { ok: true, sent: data.sent ?? phones.length };
  } catch {
    return { ok: false, error: "SMS gönderilemedi." };
  }
}

export async function notifyCollectionSms(input: {
  student: Student;
  amount: number;
  installmentNo?: number | null;
  collectedBy?: string;
  username?: string;
  makbuzUrl?: string;
}): Promise<PaymentSmsResult> {
  const phones = parentPhonesOf(input.student);
  const collectedBy = input.collectedBy?.trim() || "Finans";
  const sms = await sendSmsNotify({
    phones,
    message: parentPaymentSmsCopy(input.student.fullName, input.makbuzUrl),
    username: input.username,
  }).catch(() => ({ ok: false as const, error: "SMS gönderilemedi." }));
  await sendAdminCollectionPush({
    studentName: input.student.fullName,
    studentId: input.student.id,
    amount: input.amount,
    installmentNo: input.installmentNo ?? null,
    collectedBy,
    username: input.username,
  }).catch(() => undefined);

  if (phones.length === 0) {
    return { phones, ok: false, error: sms.error || "Gönderilecek kayıtlı numara bulunamadı." };
  }
  return { phones, ok: Boolean(sms.ok), error: sms.error };
}

export async function notifyCollectionAfterReceipt(input: {
  student: Student;
  amount: number;
  installmentNo?: number | null;
  collectedBy?: string;
  username?: string;
  saveReceipt: () => Promise<string | void>;
}): Promise<PaymentSmsResult> {
  let makbuzUrl = "";
  try {
    const id = await input.saveReceipt();
    if (id) makbuzUrl = publicMakbuzUrl(id);
  } catch {
    /* makbuz kaydı olmasa da SMS gitsin */
  }
  return notifyCollectionSms({ ...input, makbuzUrl });
}
