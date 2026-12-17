"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { BadgeCheck, Download, FileWarning, Loader2 } from "lucide-react";
import { formatDateSlash } from "@/lib/dateUtils";
import { generateReceiptPDF } from "@/lib/exports/fees/receiptPdf";

export default function PublicReceiptPage() {
  const { code } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!code) return;
    let active = true;
    setLoading(true);
    fetch(`/api/public/receipt/${encodeURIComponent(code)}`)
      .then(async res => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || "Receipt not found");
        if (active) setData(json);
      })
      .catch(err => {
        if (active) setError(err.message || "Receipt not found");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  const formatPeriodLabel = (pKey, item = null) => {
    if (!pKey) return item?.label || item?.name || "Extra";
    if (pKey.startsWith("one_time-") || pKey.startsWith("one-time-") || pKey.startsWith("onetime-")) {
      return "One-Time";
    }
    if (pKey.startsWith("yearly-")) return "Yearly";
    if (pKey.startsWith("term-")) return `Term #${pKey.split("-").pop()}`;
    if (pKey.startsWith("occasional-")) {
      const parts = pKey.split("-");
      const ym = parts.slice(-2);
      if (ym.length === 2 && ym[0].length === 4) {
        const dt = new Date(`${ym[0]}-${ym[1]}-01`);
        const ml = dt.toLocaleString("en-US", { month: "short", year: "numeric" });
        return `Occasional (${ml})`;
      }
      return "Occasional";
    }
    if (/^\d{4}-\d{2}$/.test(pKey)) {
      const dt = new Date(`${pKey}-01T00:00:00`);
      if (!isNaN(dt.getTime())) {
        return dt.toLocaleString("en-US", { month: "long", year: "numeric" });
      }
    }
    return item?.label || item?.name || "Extra";
  };

  const handleDownloadPdf = () => {
    if (!data) return;
    const { receipt, student, branchInfo, school } = data;
    generateReceiptPDF({
      receipt: {
        ...receipt,
        createdAt: { toDate: () => new Date(receipt.createdAt) },
      },
      student,
      branchInfo,
      options: { size: "1/2", copies: 1 },
      schoolUser: { schoolName: school.name },
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-(--bg) flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-(--text-muted)">
          <Loader2 size={28} className="animate-spin text-emerald-600" />
          <p className="text-sm font-medium">Loading receipt...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-red-100 dark:bg-red-950/40 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-(--bg-card) rounded-xl shadow-xl overflow-hidden">
          <div className="p-6 border-b border-red-500/20 bg-red-500/10 text-center space-y-1.5">
            <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/25 text-red-600 flex items-center justify-center mx-auto">
              <FileWarning size={24} />
            </div>
            <h1 className="text-lg font-bold text-(--text) mb-0">Receipt Not Found</h1>
            <p className="text-xs font-medium text-(--text-muted)">
              This receipt link is invalid, expired, or no longer available.
            </p>
          </div>
          <div className="p-5 space-y-4 text-center">
            <div className="p-3.5 rounded-lg bg-(--bg) font-medium border border-(--border) text-xs text-(--text-muted) leading-relaxed">
              Please open the latest link sent on WhatsApp or contact your school office for a copy of your fee receipt.
            </div>
            <p className="text-[11px] text-(--text-muted) font-medium">Powered by Appitor</p>
          </div>
        </div>
      </div>
    );
  }

  const { school, branchInfo, student, receipt } = data;
  const createdDt = new Date(receipt.createdAt);
  const dateText = `${formatDateSlash(createdDt)} · ${createdDt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  const classSection = `${student.className || ""} ${student.sectionName && student.sectionName !== "-" ? student.sectionName : ""}`.trim() || "-";

  return (
    <div className="min-h-screen bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg bg-(--bg-card) rounded-xl shadow-xl overflow-hidden">
        <div className="px-4 pt-5.5 pb-4 sm:p-5 border-b border-emerald-500/20 bg-emerald-500/10 text-center space-y-1">
          <BadgeCheck size={34} className="text-emerald-600 mx-auto" />
          <h1 className="font-bold text-lg text-(--text) mb-0">Payment Receipt</h1>
          <p className="text-xs font-semibold text-(--text) mb-0">
            {school.name}{branchInfo.name ? ` · ${branchInfo.name}` : ""}
          </p>
          <p className="text-xs font-mono font-semibold text-emerald-700 break-all">{receipt.receiptNo}</p>
        </div>

        <div className="p-4 sm:p-5 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-2 p-3.5 rounded-lg bg-(--bg) border border-(--border)">
            <div>
              <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Amount Paid</p>
              <p className="font-bold text-xl text-emerald-600 tabular-nums">
                ₹{Number(receipt.paidAmount || 0).toLocaleString()}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Mode</p>
              <p className="font-bold text-sm text-(--text) uppercase">{receipt.paymentMode || "CASH"}</p>
            </div>
          </div>

          <div className="p-3.5 sm:p-4 rounded-lg bg-(--bg) border border-(--border) flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-(--text-muted)">Student</p>
              <p className="text-base font-bold text-(--text) capitalize wrap-break-word -mb-0.5">{student.name}</p>
              <p className="text-xs font-mono font-bold text-(--primary)">{student.appId}</p>
            </div>
            <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-(--border) shrink-0">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-(--text-muted)">Class &amp; Section</p>
              <span className="inline-block px-2 py-0.5 rounded-sm bg-(--primary-soft) text-(--primary) text-xs sm:text-sm font-bold whitespace-nowrap">
                {classSection}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-(--bg) border border-(--border) space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-(--text-muted) font-medium">Date &amp; Time</span>
              <span className="font-semibold text-(--text)">{dateText}</span>
            </div>
            {receipt.paymentRefNo && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-(--text-muted) font-medium">
                  {receipt.paymentMode === "cheque" ? "Cheque Number" : receipt.paymentMode === "netbanking" ? "Bank Ref / UTR" : receipt.paymentMode === "card" ? "Card Txn ID" : "UPI Txn ID"}
                </span>
                <span className="font-mono font-semibold text-(--text)">{receipt.paymentRefNo}</span>
              </div>
            )}
            {receipt.collectedBy && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-(--text-muted) font-semibold">Collected By</span>
                <span className="px-2.5 py-0.5 rounded-sm bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 font-bold text-xs">
                  {receipt.collectedBy}
                </span>
              </div>
            )}
            {receipt.refundedAmount > 0 && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-(--border) text-red-600">
                <span className="font-medium">Refunded</span>
                <span className="font-bold">₹{Number(receipt.refundedAmount).toLocaleString()}</span>
              </div>
            )}
          </div>

          {receipt.items?.length > 0 && (
            <div className="p-3.5 rounded-lg bg-(--bg) border border-(--border) space-y-2 text-xs">
              <p className="text-[10px] uppercase tracking-wide font-semibold text-(--text-muted)">
                Included in this Receipt
              </p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {receipt.items.flatMap((it, idx) => {
                  const periodTag = formatPeriodLabel(it.period, it);
                  const itemPaid = Number(it.amount ?? 0);
                  if (it.headsSnapshot?.length > 0) {
                    const totalItemFee = it.headsSnapshot.reduce((s, h) => s + Number(h.amount || 0), 0);
                    return it.headsSnapshot.map((h, hi) => {
                      const headPaidVal = totalItemFee > 0 ? (Number(h.amount || 0) / totalItemFee) * itemPaid : itemPaid;
                      return (
                        <div key={`${idx}-${hi}`} className="flex items-center justify-between gap-2">
                          <span className="text-(--text) font-medium">
                            {h.headName || "Fee"} ({periodTag})
                          </span>
                          <span className="font-semibold text-(--text) tabular-nums">
                            ₹{Math.round(headPaidVal).toLocaleString()}
                          </span>
                        </div>
                      );
                    });
                  }
                  const extraName = it.label || it.name || "Extra Fee";
                  return (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-(--text) font-medium">
                        {extraName}
                        {it.period && periodTag !== extraName ? ` (${periodTag})` : ""}
                      </span>
                      <span className="font-semibold text-(--text) tabular-nums">
                        ₹{itemPaid.toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="btn-primary w-full py-2.5 mb-2 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download size={16} /> Download PDF Receipt
          </button>

          <p className="text-center text-[11px] font-medium text-(--text-muted)">
            Powered by Appitor
          </p>
        </div>
      </div>
    </div>
  );
}
