"use client";

import { useEffect, useState } from "react";
import { Coins, X } from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";

export default function WhatsAppPointsModal({ branch, onClose, onSuccess }) {
  const [mode, setMode] = useState("add");
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  useEffect(() => {
    if (!branch) return;
    setMode("add");
    setPoints("");
    setNote("");
    setIdempotencyKey(crypto.randomUUID());
  }, [branch]);

  if (!branch) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (points === "") return;
    setSubmitting(true);
    try {
      await secureAxios.post("/api/admin/schools/whatsapp-points", {
        schoolId: branch.schoolId,
        branchId: branch.id,
        mode,
        points: Number(points),
        note,
        idempotencyKey,
      });
      toast.success("Branch WhatsApp Points updated!", { theme: "colored" });
      onClose();
      onSuccess?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update points", { theme: "colored" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] bg-[var(--bg)]">
          <div className="flex items-center gap-2">
            <Coins size={18} className="text-emerald-600" />
            <h3 className="font-bold text-sm text-[var(--text)]">WhatsApp Points — {branch.name}</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-[var(--text-muted)]">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex justify-between items-center text-xs font-semibold text-emerald-700">
            <span>Current Branch Balance</span>
            <span className="text-base">{Number(branch.whatsappPoints || 0).toLocaleString()} pts</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "add", label: "Add (+)" },
              { id: "deduct", label: "Deduct (-)" },
              { id: "set", label: "Set Exact" },
            ].map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`py-2 rounded-lg text-xs font-semibold border transition ${mode === m.id ? "bg-emerald-600 text-white border-emerald-600" : "border-[var(--border)] text-[var(--text-muted)]"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <input
            type="number"
            min="0"
            required
            className="input w-full h-10"
            placeholder="Points (e.g. 500)"
            value={points}
            onChange={e => setPoints(e.target.value)}
          />
          <input
            className="input w-full h-10 text-xs"
            placeholder="Note (e.g. Monthly 500 pts recharge)"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-outline" disabled={submitting}>Cancel</button>
            <button type="submit" disabled={submitting} className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600">
              {submitting ? "Updating..." : "Update Points"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
