import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ReceiptSheet } from "@/components/receipt/ReceiptSheet";
import type { ReceiptData } from "@/lib/receipt";
import { loadReceiptFromSupabase } from "@/lib/supabaseRepo";

export function PublicMakbuzPage() {
  const { token } = useParams<{ token: string }>();
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const next = token ? await loadReceiptFromSupabase(token) : null;
        if (cancelled) return;
        setReceipt(next);
        if (!next) setError("Makbuz bulunamadı.");
      } catch {
        if (!cancelled) setError("Makbuz yüklenemedi.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm text-slate-500">Makbuz yükleniyor…</p>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <p className="text-lg font-bold text-slate-900">Makbuz bulunamadı</p>
          <p className="mt-2 text-sm text-slate-500">{error || "Link geçersiz olabilir."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen justify-center overflow-x-auto bg-gradient-to-b from-slate-100 to-white px-4 py-8">
      <ReceiptSheet data={receipt} />
    </div>
  );
}
