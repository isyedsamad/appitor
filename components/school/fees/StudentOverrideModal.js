"use client";

import { useEffect, useState } from "react";
import { Bus, Percent, X, Save } from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";

export default function StudentOverrideModal({
  open,
  onClose,
  branch,
  student,
  sessionId,
  routes,
  profile,
  onSaved,
}) {
  const [transportEnabled, setTransportEnabled] = useState(false);
  const [routeId, setRouteId] = useState("");
  const [transportAmount, setTransportAmount] = useState("");
  const [discountType, setDiscountType] = useState("flat");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTransportEnabled(Boolean(profile?.transport?.enabled));
    setRouteId(profile?.transport?.routeId || "");
    setTransportAmount(profile?.transport?.amount ? String(profile.transport.amount) : "");
    setDiscountType(profile?.discount?.type || "flat");
    setDiscountValue(profile?.discount?.value ? String(profile.discount.value) : "");
    setDiscountReason(profile?.discount?.reason || "");
  }, [open, profile]);

  if (!open || !student) return null;

  const handleRouteChange = (id) => {
    setRouteId(id);
    const found = routes.find(r => r.id === id);
    if (found) setTransportAmount(String(found.amount));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const selectedRoute = routes.find(r => r.id === routeId);
      const nextProfile = {
        transport: {
          enabled: transportEnabled,
          routeId: transportEnabled ? (routeId || null) : null,
          routeName: transportEnabled ? (selectedRoute?.name || null) : null,
          amount: transportEnabled ? Number(transportAmount || 0) : 0,
        },
        discount: {
          type: discountType,
          value: Number(discountValue || 0),
          reason: discountReason,
        },
      };
      await secureAxios.post("/api/school/fees/student-profile", {
        branch,
        studentId: student.id,
        sessionId,
        ...nextProfile,
      });
      toast.success("Student fee overrides saved!");
      onSaved(nextProfile);
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save overrides");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
          <h3 className="font-semibold text-base text-(--text)">Student Fee Overrides</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-4 text-sm">
          <div className="p-3.5 rounded-xl border border-(--border) bg-(--bg)/50 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-2"><Bus size={16} className="text-(--primary)" /> Transport Fee</span>
              <input
                type="checkbox"
                checked={transportEnabled}
                onChange={e => setTransportEnabled(e.target.checked)}
                className="w-4 h-4 accent-(--primary)"
              />
            </div>
            {transportEnabled && (
              <div className="space-y-2.5">
                {routes.length > 0 && (
                  <div>
                    <label className="text-xs text-(--text-muted)">Select Route</label>
                    <select className="input w-full mt-1" value={routeId} onChange={e => handleRouteChange(e.target.value)}>
                      <option value="">Custom Amount</option>
                      {routes.map(r => (
                        <option key={r.id} value={r.id}>{r.name} (₹{r.amount}/mo)</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-xs text-(--text-muted)">Monthly Transport Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    className="input w-full mt-1"
                    placeholder="e.g. 800"
                    value={transportAmount}
                    onChange={e => setTransportAmount(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="p-3.5 rounded-xl border border-(--border) bg-(--bg)/50 space-y-2.5">
            <span className="font-semibold flex items-center gap-2"><Percent size={16} className="text-(--primary)" /> Student Discount / Scholarship</span>
            <div className="grid grid-cols-2 gap-2">
              <select className="input" value={discountType} onChange={e => setDiscountType(e.target.value)}>
                <option value="flat">Flat (₹)</option>
                <option value="percent">Percent (%)</option>
              </select>
              <input
                type="number"
                min="0"
                className="input"
                placeholder="Amount"
                value={discountValue}
                onChange={e => setDiscountValue(e.target.value)}
              />
            </div>
            <input
              className="input w-full"
              placeholder="Reason (e.g. Sibling / Staff Child)"
              value={discountReason}
              onChange={e => setDiscountReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-outline">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary flex items-center gap-1.5">
              <Save size={15} /> {saving ? "Saving..." : "Save Overrides"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
