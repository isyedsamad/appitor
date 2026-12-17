"use client";

import { useEffect, useState } from "react";
import { MessageSquare, X, Send, Coins, AlertTriangle, Loader2, CheckCircle } from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";

export default function WhatsAppSendModal({
  open,
  onClose,
  branch,
  triggerKey,
  title = "Send WhatsApp Message",
  targetType = "student",
  studentIds = [],
  employeeIds = [],
  items = [],
  classId = "",
  sectionId = "",
  initialParams = {},
  perStudentParams = {},
  paramFields = [],
  headerText = "",
  buttonText = "",
  sampleText = "",
  extraSection = null,
  manualCheck = false,
  onSuccess,
}) {
  const [params, setParams] = useState({});
  const [previewInfo, setPreviewInfo] = useState(null);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const initialParamsKey = JSON.stringify(initialParams || {});
  const studentIdsKey = JSON.stringify(studentIds || []);

  useEffect(() => {
    if (!open) return;
    setParams(initialParams || {});
  }, [open, initialParamsKey]);

  useEffect(() => {
    if (!open || !manualCheck) return;
    setPreviewInfo(null);
  }, [open, manualCheck, studentIdsKey]);

  const runDryCheck = async () => {
    if (!branch || !triggerKey) return;
    setChecking(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/send", {
        branch,
        triggerKey,
        targetType,
        studentIds,
        employeeIds,
        items,
        classId,
        sectionId,
        dryRun: true,
      });
      setPreviewInfo(res.data);
    } catch {
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setPreviewInfo(null);
    setSendResult(null);
    setIdempotencyKey(crypto.randomUUID());
    if (!manualCheck && branch && triggerKey) {
      runDryCheck();
    }
  }, [open, branch, manualCheck]);

  if (!open) return null;

  const renderPreview = () => {
    if (!sampleText) return null;
    let txt = sampleText;
    paramFields.forEach((f, idx) => {
      const val = params[f.key] || `{${f.label}}`;
      txt = txt.replace(`{{${f.index || idx + 1}}}`, val);
    });
    return txt.split(/(\*[^*]+\*)/g).map((part, i) =>
      part.startsWith("*") && part.endsWith("*") && part.length > 2
        ? <strong key={i} className="font-semibold">{part.slice(1, -1)}</strong>
        : <span key={i}>{part}</span>
    );
  };

  const handleSend = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/send", {
        branch,
        triggerKey,
        targetType,
        studentIds,
        classId,
        sectionId,
        params,
        perStudentParams,
        dryRun: false,
        idempotencyKey,
      });
      onSuccess?.(res.data);
      setSendResult(res.data);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send WhatsApp");
    } finally {
      setSending(false);
    }
  };

  if (sendResult) {
    const allFailed = sendResult.sentCount === 0;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
        <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
          <div className={`p-5 border-b text-center space-y-1.5 ${allFailed ? "bg-amber-500/10 border-amber-500/20" : "bg-emerald-500/10 border-emerald-500/20"}`}>
            {allFailed ? (
              <AlertTriangle size={40} className="text-amber-600 mx-auto" />
            ) : (
              <CheckCircle size={40} className="text-emerald-600 mx-auto" />
            )}
            <h3 className="font-bold text-lg text-(--text) -mb-0">
              {allFailed ? "WhatsApp Dispatch Failed" : "WhatsApp Sent Successfully!"}
            </h3>
            <p className="text-xs font-medium text-(--text-muted)">{new Date().toLocaleString()}</p>
          </div>
          <div className="p-5 space-y-4 text-sm">
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-(--bg) border border-(--border)">
              <div>
                <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Messages Sent</p>
                <p className="font-bold text-lg text-emerald-600 tabular-nums">{sendResult.sentCount == 0 ? 0 : sendResult.sentCount.toString().padStart(2, '0') || 0}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Points Remaining</p>
                <p className="font-bold text-lg text-(--text) tabular-nums">{Number(sendResult.remainingPoints == 0 ? 0 : sendResult.remainingPoints.toString().padStart(2, '0') || 0).toLocaleString()} pts</p>
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-(--text-muted) font-medium">Points Used</span>
                <span className="font-semibold text-(--text)">{sendResult.pointsUsed == 0 ? 0 : sendResult.pointsUsed.toString().padStart(2, '0') || 0} pts</span>
              </div>
              <div className="flex justify-between">
                <span className="text-(--text-muted) font-medium">Failed (Auto-Refunded)</span>
                <span className={`font-semibold ${sendResult.failedCount > 0 ? "text-red-500" : "text-(--text)"}`}>{sendResult.failedCount == 0 ? 0 : sendResult.failedCount.toString().padStart(2, '0') || 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-(--text-muted) font-medium">Skipped (No Phone)</span>
                <span className="font-medium text-(--text)">{sendResult.skippedNoPhone == 0 ? 0 : sendResult.skippedNoPhone.toString().padStart(2, '0') || 0}</span>
              </div>
              {sendResult.optedOutCount > 0 && (
                <div className="flex justify-between">
                  <span className="text-(--text-muted) font-medium">Opted Out</span>
                  <span className="font-medium text-(--text)">{sendResult.optedOutCount == 0 ? 0 : sendResult.optedOutCount.toString().padStart(2, '0')}</span>
                </div>
              )}
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-(--border) bg-(--bg)">
            <button
              type="button"
              onClick={() => {
                setSendResult(null);
                onClose();
              }}
              className="btn-primary w-full"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
          <div className="flex items-center gap-2">
            <MessageSquare size={18} className="text-emerald-600" />
            <h3 className="font-semibold text-base text-(--text)">{title}</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSend} className="p-5 space-y-4 text-sm">
          {checking ? (
            <div className="flex items-center gap-2 text-xs text-(--text-muted) p-3 rounded-xl bg-(--bg) border border-(--border)">
              <Loader2 size={14} className="animate-spin" /> Checking phone numbers &amp; WhatsApp Points...
            </div>
          ) : previewInfo && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="px-3 py-2 rounded-lg bg-(--bg) border border-(--border)">
                <p className="text-(--text-muted) font-medium">Valid Recipients</p>
                <p className="font-semibold text-sm text-(--text) mt-0.5">
                  {previewInfo.validCount.toString().padStart(2, '0')} Ready
                  {previewInfo.skippedNoPhone > 0 && <span className="text-(--text-muted) font-normal"> · {previewInfo.skippedNoPhone.toString().padStart(2, '0')} No Number</span>}
                </p>
              </div>
              <div className={`px-3 py-2 rounded-lg border ${previewInfo.hasEnoughPoints ? "bg-(--primary)/5 border-(--primary)/50 text-(--primary)" : "bg-(--danger)/10 border-(--danger)/20 text-(--danger)"}`}>
                <p className="flex items-center gap-1 font-medium"><Coins size={12} /> WhatsApp Points</p>
                <p className="font-semibold text-sm mt-0.5">
                  {previewInfo.availablePoints == 0 ? 0 : previewInfo.availablePoints.toString().padStart(2, '0')} Avail · Uses {previewInfo.validCount == 0 ? 0 : previewInfo.validCount.toString().padStart(2, '0')}
                </p>
              </div>
            </div>
          )}

          {previewInfo && !previewInfo.hasEnoughPoints && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-(--danger)/10 border border-(--danger)/20 text-(--danger) text-xs font-medium">
              <AlertTriangle size={15} className="shrink-0" />
              Insufficient WhatsApp Points. Contact Appitor to top up your wallet.
            </div>
          )}

          {paramFields.map(f => (
            <div key={f.key} className="space-y-1">
              <label className="text-xs font-medium text-(--text-muted)">{f.label}</label>
              <input
                required
                className="input w-full h-10 text-sm"
                placeholder={f.placeholder || ""}
                value={params[f.key] || ""}
                onChange={e => setParams(p => ({ ...p, [f.key]: e.target.value }))}
              />
            </div>
          ))}

          {extraSection}

          {sampleText && (
            <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Message Preview</p>
              {headerText && (
                <p className="text-[13px] font-bold text-(--text)">{headerText}</p>
              )}
              <p className="text-xs text-(--text) whitespace-pre-line leading-relaxed">{renderPreview()}</p>
              {buttonText && (
                <div className="mt-2 pt-2 border-t border-emerald-500/20 text-center text-xs font-semibold text-emerald-700">
                  {buttonText}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-outline">Cancel</button>
            {manualCheck && !previewInfo ? (
              <button
                type="button"
                onClick={runDryCheck}
                disabled={checking || studentIds.length === 0}
                className="btn-primary flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {checking && <Loader2 size={14} className="animate-spin" />}
                {checking ? "Checking..." : "Check Valid & Points"}
              </button>
            ) : (
              <button
                type="submit"
                disabled={sending || checking || !previewInfo || !previewInfo.hasEnoughPoints || previewInfo.validCount === 0}
                className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {sending ? "Sending..." : "Send WhatsApp"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
