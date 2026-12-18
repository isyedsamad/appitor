"use client";

import { useEffect, useState } from "react";
import { MessageSquare, RefreshCw, Save, CheckCircle2 } from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";
import { useSuperAdmin } from "@/context/SuperAdminContext";

export default function AdminWhatsAppTemplatesPage() {
  const { setLoading } = useSuperAdmin();
  const [templates, setTemplates] = useState([]);
  const [fetching, setFetching] = useState(true);

  const loadTemplates = async () => {
    setFetching(true);
    try {
      const res = await secureAxios.get("/api/admin/whatsapp/templates");
      setTemplates(res.data.templates || []);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load templates");
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const handleSave = async (t) => {
    setLoading(true);
    try {
      await secureAxios.post("/api/admin/whatsapp/templates", {
        triggerKey: t.key,
        metaName: t.metaName,
        languageCode: t.languageCode,
        enabled: t.enabled,
        bodyText: t.bodyText,
      });
      toast.success(`Saved global template: ${t.label}`);
      await loadTemplates();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Save failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSyncMeta = async () => {
    setLoading(true);
    try {
      await secureAxios.post("/api/admin/whatsapp/templates", { action: "sync_meta" });
      toast.success("Synced template statuses from Meta!");
      await loadTemplates();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Meta sync failed");
    } finally {
      setLoading(false);
    }
  };

  const formatFilledExample = (t) => {
    let txt = t.bodyText || "";
    (t.params || []).forEach((p, idx) => {
      const val = t.examples?.[p] || `{${p}}`;
      txt = txt.replace(`{{${idx + 1}}}`, val);
    });
    return txt;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600">
            <MessageSquare size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-(--text)">Global WhatsApp Templates</h1>
            <p className="text-xs text-(--text-muted)">
              Configure Meta templates once for all schools. Schools only choose the message type and recipients.
            </p>
          </div>
        </div>
        <button onClick={handleSyncMeta} className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 flex items-center gap-2 text-xs">
          <RefreshCw size={14} /> Sync Status from Meta
        </button>
      </div>

      <div className="space-y-4">
        {fetching && templates.length === 0 ? (
          <div className="p-10 text-center text-sm text-(--text-muted)">Loading global templates...</div>
        ) : templates.map(t => (
          <div key={t.key} className="bg-(--bg-card) border border-(--border) rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-(--primary-soft) text-(--primary)">
                  {t.category}
                </span>
                <h3 className="font-semibold text-base text-(--text)">{t.label}</h3>
                <span className="text-xs text-(--text-muted)">({t.key})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-md ${t.metaStatus === "APPROVED" ? "bg-emerald-500/10 text-emerald-600" : "bg-(--bg) border border-(--border) text-(--text-muted)"}`}>
                  {t.metaStatus === "APPROVED" && <CheckCircle2 size={12} className="inline mr-1" />}
                  {t.metaStatus}
                </span>
                <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={t.enabled}
                    onChange={e => setTemplates(prev => prev.map(x => x.key === t.key ? { ...x, enabled: e.target.checked } : x))}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Enabled
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-1.5">
                <p className="font-semibold uppercase tracking-wider text-(--text-muted)">
                  Template Format (Variables: {t.params.map((p, i) => `{{${i + 1}}}=${p}`).join(", ")})
                </p>
                <textarea
                  rows={3}
                  className="input w-full text-xs leading-relaxed"
                  value={t.bodyText}
                  onChange={e => setTemplates(prev => prev.map(x => x.key === t.key ? { ...x, bodyText: e.target.value } : x))}
                />
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1.5">
                <p className="font-semibold uppercase tracking-wider text-emerald-700">Live Example Preview</p>
                <p className="text-sm text-(--text) whitespace-pre-line leading-relaxed">{formatFilledExample(t)}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3 pt-1">
              <div className="flex-1 min-w-56 space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Meta Template Name</label>
                <input
                  className="input w-full h-9 text-xs"
                  placeholder="e.g. appitor_absent_alert"
                  value={t.metaName}
                  onChange={e => setTemplates(prev => prev.map(x => x.key === t.key ? { ...x, metaName: e.target.value } : x))}
                />
              </div>
              <div className="w-28 space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Language</label>
                <input
                  className="input w-full h-9 text-xs"
                  value={t.languageCode}
                  onChange={e => setTemplates(prev => prev.map(x => x.key === t.key ? { ...x, languageCode: e.target.value } : x))}
                />
              </div>
              <button
                type="button"
                onClick={() => handleSave(t)}
                className="btn-primary h-9 px-4 text-xs flex items-center gap-1.5"
              >
                <Save size={14} /> Save Template
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
