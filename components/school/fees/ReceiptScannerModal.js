"use client";

import { useState } from "react";
import {
  Upload,
  ScanLine,
  X,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Loader2,
} from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { compressReceiptImage } from "@/lib/school/fees/receiptImageUtil";
import { toast } from "react-toastify";

export default function ReceiptScannerModal({
  open,
  onClose,
  branch,
  monthRows,
  oneTimeRows,
  flexibleHeads,
  onApplyScanned,
}) {
  const [previewUrl, setPreviewUrl] = useState(null);
  const [statusStep, setStatusStep] = useState("");
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [unmatchedMappings, setUnmatchedMappings] = useState({});

  if (!open) return null;

  const resetState = () => {
    setPreviewUrl(null);
    setStatusStep("");
    setScanning(false);
    setResult(null);
    setUnmatchedMappings({});
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setResult(null);
    setUnmatchedMappings({});
    setScanning(true);

    try {
      setStatusStep("Optimizing image...");
      const compressed = await compressReceiptImage(file);
      setPreviewUrl(compressed.previewUrl);

      setStatusStep("Reading receipt & matching school fee heads...");
      const pendingMonths = monthRows
        .filter((m) => m.due > 0)
        .map((m) => ({ key: m.key, label: m.label, due: m.due }));

      const oneTimeDues = oneTimeRows
        .filter((o) => o.due > 0)
        .map((o) => ({ periodKey: o.periodKey, headName: o.headName, due: o.due }));

      const flexContext = flexibleHeads.map((h) => ({ id: h.id, name: h.name }));

      const res = await secureAxios.post("/api/school/fees/scan-receipt", {
        branch,
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
        context: {
          pendingMonths,
          oneTimeDues,
          flexibleHeads: flexContext,
        },
      });

      setResult(res.data.data);
      toast.success("Receipt scanned! Please review before saving.");
    } catch (err) {
      const msg =
        err?.response?.data?.message || err?.message || "Failed to scan receipt.";
      toast.error(msg);
    } finally {
      setScanning(false);
      setStatusStep("");
    }
  };

  const handleApply = () => {
    if (!result) return;

    const mappedExtras = [];
    (result.unmatchedItems || []).forEach((item, idx) => {
      const targetHeadId = unmatchedMappings[idx];
      if (targetHeadId) {
        const head = flexibleHeads.find((h) => h.id === targetHeadId);
        if (head) {
          mappedExtras.push({
            headId: head.id,
            headName: head.name,
            amount: item.amount,
          });
        }
      }
    });

    onApplyScanned({
      ...result,
      matchedFlexible: [...(result.matchedFlexible || []), ...mappedExtras],
    });
    handleClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-(--primary)" />
            <h3 className="font-semibold text-base text-(--text)">
              Scan Fee Receipt (Auto-Fill)
            </h3>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-(--border) hover:border-(--primary) rounded-xl p-6 cursor-pointer bg-(--bg)/50 transition">
            <Upload size={24} className="text-(--primary)" />
            <span className="text-sm font-medium text-(--text)">
              Upload or Snap Fee Receipt Image
            </span>
            <span className="text-xs text-(--text-muted)">
              Supports printed or handwritten receipts (JPG, PNG, WEBP)
            </span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleFileChange}
              disabled={scanning}
            />
          </label>

          {scanning && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-(--primary-soft) border border-(--primary)/20 text-(--primary) text-sm font-medium">
              <Loader2 size={18} className="animate-spin shrink-0" />
              <span>{statusStep || "Scanning receipt..."}</span>
            </div>
          )}

          {previewUrl && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="border border-(--border) rounded-xl overflow-hidden bg-(--bg)">
                <img
                  src={previewUrl}
                  alt="Receipt preview"
                  className="w-full max-h-72 object-contain"
                />
              </div>

              {result && (
                <div className="space-y-3 text-sm">
                  <div className="p-3 rounded-xl bg-(--bg) border border-(--border) space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-(--text-muted)">Detected Amount</span>
                      <span className="font-semibold">₹ {result.paidAmount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-(--text-muted)">Payment Mode</span>
                      <span className="font-medium uppercase">{result.payType}</span>
                    </div>
                    {result.receiptRef && (
                      <div className="flex justify-between">
                        <span className="text-(--text-muted)">Receipt Ref</span>
                        <span className="font-medium">{result.receiptRef}</span>
                      </div>
                    )}
                    {result.date && (
                      <div className="flex justify-between">
                        <span className="text-(--text-muted)">Date</span>
                        <span className="font-medium">{result.date}</span>
                      </div>
                    )}
                  </div>

                  {(result.matchedMonths?.length > 0 ||
                    result.matchedOneTime?.length > 0 ||
                    result.matchedFlexible?.length > 0) && (
                    <div className="p-3 rounded-xl bg-(--status-p-bg) border border-(--status-p-border) text-(--status-p-text) space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold text-xs uppercase">
                        <CheckCircle2 size={14} /> Matched School Fees
                      </div>
                      {result.matchedMonths?.map((m) => (
                        <div key={m.key} className="flex justify-between text-xs">
                          <span>{m.label}</span>
                          <span>₹ {m.amount}</span>
                        </div>
                      ))}
                      {result.matchedOneTime?.map((o) => (
                        <div key={o.periodKey} className="flex justify-between text-xs">
                          <span>{o.headName}</span>
                          <span>₹ {o.amount}</span>
                        </div>
                      ))}
                      {result.matchedFlexible?.map((f, i) => (
                        <div key={`${f.headId}-${i}`} className="flex justify-between text-xs">
                          <span>{f.headName}</span>
                          <span>₹ {f.amount}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {result.unmatchedItems?.length > 0 && (
                    <div className="p-3 rounded-xl bg-(--status-a-bg) border border-(--status-a-border) text-(--status-a-text) space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-xs uppercase">
                        <AlertTriangle size={14} /> Not Found in School Fee Heads
                      </div>
                      {result.unmatchedItems.map((u, idx) => (
                        <div key={idx} className="space-y-1 text-xs">
                          <div className="flex justify-between font-medium">
                            <span>{u.rawName}</span>
                            <span>₹ {u.amount}</span>
                          </div>
                          <select
                            className="input w-full text-xs py-1"
                            value={unmatchedMappings[idx] || ""}
                            onChange={(e) =>
                              setUnmatchedMappings((prev) => ({
                                ...prev,
                                [idx]: e.target.value,
                              }))
                            }
                          >
                            <option value="">Skip or map to existing head...</option>
                            {flexibleHeads.map((h) => (
                              <option key={h.id} value={h.id}>
                                Map to: {h.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-(--border) bg-(--bg)">
          <button className="btn-outline" onClick={handleClose}>
            Cancel
          </button>
          <button
            className="btn-primary flex items-center gap-1.5"
            disabled={!result || scanning}
            onClick={handleApply}
          >
            <ScanLine size={16} /> Apply to Fee Form
          </button>
        </div>
      </div>
    </div>
  );
}
