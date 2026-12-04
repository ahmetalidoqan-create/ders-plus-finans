import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { canUseWebPush, enableFinancePush } from "@/lib/push";

const PUSH_USERS = new Set(["ahmet", "hatice"]);

export function FinancePushPrompt() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const username = user?.email?.trim().toLocaleLowerCase("tr") || "";
  const canReceive = PUSH_USERS.has(username);

  useEffect(() => {
    if (!canReceive || !canUseWebPush()) {
      setVisible(false);
      return;
    }
    if (Notification.permission === "denied") {
      setVisible(true);
      return;
    }
    if (Notification.permission === "granted") {
      void enableFinancePush(username).then((result) => {
        setVisible(!result.ok);
        if (!result.ok) setError(result.error || "");
      });
      return;
    }
    setVisible(true);
  }, [canReceive, username]);

  if (!canReceive || !visible) return null;

  async function enable() {
    setBusy(true);
    setError("");
    const result = await enableFinancePush(username);
    setBusy(false);
    if (result.ok) {
      setVisible(false);
      return;
    }
    setError(result.error || "Bildirim açılamadı.");
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-100 bg-orange-50 px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">Finans bildirimleri kapalı</p>
        <p className="text-xs text-slate-600">
          Tahsilat olunca bu uygulamada bildirim almak için izni açın.
          {typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent)
            ? " iPhone’da önce Ana Ekrana Ekle gerekir."
            : ""}
        </p>
        {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      </div>
      {Notification.permission === "denied" ? null : (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void enable()}>
          <Bell size={15} /> {busy ? "Açılıyor…" : "Bildirimleri aç"}
        </button>
      )}
    </div>
  );
}
