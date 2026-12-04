import { formatPhoneDisplay } from "@/lib/phone";
import type { PaymentSmsResult } from "@/lib/sms";

type Props = {
  result: PaymentSmsResult | null;
};

export function SmsStatus({ result }: Props) {
  return (
    <div className="rounded-xl border border-slate-200 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">SMS</p>
      {!result ? (
        <p className="mt-1 text-sm text-slate-500">Veliye SMS gönderiliyor…</p>
      ) : result.phones.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">Gönderilecek kayıtlı numara bulunamadı.</p>
      ) : (
        <>
          <p className={`mt-1 text-sm ${result.ok ? "text-slate-700" : "text-red-600"}`}>
            {result.ok ? "Şu numaraya gönderildi:" : "Şu numaraya gönderilemedi:"}
          </p>
          <ul className="mt-1 space-y-0.5 text-sm font-semibold text-slate-900">
            {result.phones.map((phone) => (
              <li key={phone}>{formatPhoneDisplay(phone)}</li>
            ))}
          </ul>
          {result.ok || !result.error ? null : <p className="mt-1 text-xs text-red-600">{result.error}</p>}
        </>
      )}
    </div>
  );
}
