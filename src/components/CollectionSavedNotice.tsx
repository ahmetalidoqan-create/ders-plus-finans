import { CheckCircle2 } from "lucide-react";
import type { PaymentSmsResult } from "@/lib/sms";

type Props = {
  result: PaymentSmsResult | null;
  onClose: () => void;
};

export function CollectionSavedNotice({ result, onClose }: Props) {
  const message = !result
    ? "Tahsilat bilgisi kaydedildi ve SMS gönderiliyor…"
    : result.ok
      ? "Tahsilat bilgisi kaydedildi ve SMS gönderildi."
      : result.phones.length === 0
        ? "Tahsilat bilgisi kaydedildi. SMS gönderilecek numara bulunamadı."
        : "Tahsilat bilgisi kaydedildi. SMS gönderilemedi.";

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center text-center">
        <CheckCircle2 size={36} className="text-emerald-500" />
        <p className="mt-3 text-base font-semibold text-slate-900">{message}</p>
        {result && !result.ok && result.error ? (
          <p className="mt-2 text-xs text-red-600">{result.error}</p>
        ) : null}
      </div>
      <div className="flex justify-center">
        <button type="button" className="btn-primary min-w-28" onClick={onClose}>
          Kapat
        </button>
      </div>
    </div>
  );
}
