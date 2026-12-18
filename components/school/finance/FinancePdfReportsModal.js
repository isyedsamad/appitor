"use client";

import { useEffect, useState } from "react";
import {
  X,
  FileText,
  Calendar,
  Receipt,
  Wallet,
  BarChart3,
  Layers,
  Loader2,
  Download,
} from "lucide-react";
import { collection, doc, getDoc, getDocs, orderBy, query, Timestamp, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";
import { formatDate, formatMonth, formatMonthMMYYYYToYYYYMM } from "@/lib/dateUtils";
import { buildMonthsForSession } from "@/lib/school/fees/monthUtil";
import {
  generateDayBookReportPdf,
  generateReceiptRegisterPdf,
  generateExpenseRegisterPdf,
  generateUnifiedFinanceReportPdf,
} from "@/lib/exports/finance/financeReportPdfCore";

export default function FinancePdfReportsModal({
  open,
  onClose,
  initialDate,
  initialMonth,
  initialSessionId,
  prefetchedDayBook = null,
  prefetchedFinance = null,
}) {
  const { schoolUser, sessionList, currentSession } = useSchool();
  const { branch, branchInfo } = useBranch();

  const todayIso = new Date().toISOString().split("T")[0];
  const [dateIso, setDateIso] = useState(todayIso);
  const [monthKey, setMonthKey] = useState(formatMonth());
  const [sessionId, setSessionId] = useState(currentSession || "");
  const [generatingKey, setGeneratingKey] = useState("");

  useEffect(() => {
    if (!open) return;
    if (initialDate) {
      const d = initialDate instanceof Date ? initialDate : new Date(initialDate);
      if (!isNaN(d.getTime())) setDateIso(d.toISOString().split("T")[0]);
    }
    if (initialMonth) setMonthKey(initialMonth);
    if (initialSessionId) setSessionId(initialSessionId);
    else if (currentSession && !sessionId) setSessionId(currentSession);
  }, [open, initialDate, initialMonth, initialSessionId, currentSession]);

  if (!open) return null;

  const schoolName = schoolUser?.schoolName || "Appitor School";

  const handleGenerate = async (key) => {
    if (!branch || !schoolUser?.schoolId || generatingKey) return;
    setGeneratingKey(key);
    try {
      if (key === "daybook") {
        const dObj = new Date(dateIso);
        const dayId = formatDate(dObj);
        let data = null;
        if (prefetchedDayBook && initialDate) {
          const initId = formatDate(initialDate instanceof Date ? initialDate : new Date(initialDate));
          if (initId === dayId) data = prefetchedDayBook;
        }
        if (!data) {
          const snap = await getDoc(
            doc(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "day_book", "items", dayId)
          );
          data = snap.exists() ? snap.data() : null;
        }
        if (!data) {
          toast.info(`No Day Book transactions recorded for ${dayId}`);
          return;
        }
        generateDayBookReportPdf({ schoolName, branchInfo, dayData: data, selectedDate: dObj });
      } else if (key === "receipts") {
        const d = new Date(dateIso);
        const start = new Date(d.setHours(0, 0, 0, 0));
        const end = new Date(d.setHours(23, 59, 59, 999));
        const snap = await getDocs(
          query(
            collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "payments", "items"),
            where("createdAt", ">=", Timestamp.fromDate(start)),
            where("createdAt", "<=", Timestamp.fromDate(end)),
            orderBy("createdAt", "desc")
          )
        );
        const receipts = snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        if (receipts.length === 0) {
          toast.info(`No fee receipts found for ${formatDate(new Date(dateIso))}`);
          return;
        }
        generateReceiptRegisterPdf({
          schoolName,
          branchInfo,
          receipts,
          dateLabel: formatDate(new Date(dateIso)),
        });
      } else if (key === "expenses") {
        if (!sessionId) {
          toast.info("Please select an Academic Session");
          return;
        }
        const res = await secureAxios.get(`/api/school/finance/expenses?branch=${branch}&sessionId=${sessionId}`);
        const expenses = res.data?.expenses || [];
        if (expenses.length === 0) {
          toast.info(`No expenses recorded for Session ${sessionId}`);
          return;
        }
        generateExpenseRegisterPdf({
          schoolName,
          branchInfo,
          expenses,
          periodLabel: `Session ${sessionId}`,
        });
      } else if (key === "monthly") {
        let data = null;
        if (prefetchedFinance?.mode === "month" && prefetchedFinance?.label === monthKey && prefetchedFinance?.summary) {
          data = prefetchedFinance.summary;
        }
        if (!data) {
          const snap = await getDoc(
            doc(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "month_book", "items", monthKey)
          );
          data = snap.exists() ? snap.data() : null;
        }
        if (!data) {
          toast.info(`No financial records found for ${monthKey}`);
          return;
        }
        generateUnifiedFinanceReportPdf({
          schoolName,
          branchInfo,
          summary: data,
          trend: [
            {
              label: monthKey,
              collections: data.collections || { total: 0 },
              refunds: data.refunds || { total: 0 },
              expenses: data.expenses || { total: 0, payroll: 0 },
              net: data.net || 0,
            },
          ],
          mode: "month",
          label: monthKey,
        });
      } else if (key === "session") {
        if (!sessionId) {
          toast.info("Please select an Academic Session");
          return;
        }
        let summaryData = null;
        let trendRows = [];
        if (prefetchedFinance?.mode === "session" && prefetchedFinance?.label === sessionId && prefetchedFinance?.summary) {
          summaryData = prefetchedFinance.summary;
          trendRows = prefetchedFinance.trend || [];
        } else {
          const session = sessionList?.find(s => s.id === sessionId);
          const months = buildMonthsForSession(session);
          const results = await Promise.all(
            months.map(async m => {
              const id = `${m.key.split("-")[1]}-${m.key.split("-")[0]}`;
              const snap = await getDoc(
                doc(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "month_book", "items", id)
              );
              if (!snap.exists()) return null;
              const d = snap.data();
              return {
                label: m.label,
                collections: d.collections || { total: 0 },
                refunds: d.refunds || { total: 0 },
                expenses: d.expenses || { total: 0, payroll: 0 },
                net: d.net || 0,
              };
            })
          );
          trendRows = results.filter(Boolean);
          if (trendRows.length === 0) {
            toast.info(`No financial records found for Session ${sessionId}`);
            return;
          }
          summaryData = trendRows.reduce(
            (a, b) => ({
              collections: (a.collections || 0) + (b.collections?.total || 0),
              refunds: (a.refunds || 0) + (b.refunds?.total || 0),
              expenses: (a.expenses || 0) + (b.expenses?.total || 0),
              payroll: (a.payroll || 0) + (b.expenses?.payroll || 0),
              net: (a.net || 0) + (b.net || 0),
            }),
            { collections: 0, refunds: 0, expenses: 0, payroll: 0, net: 0 }
          );
        }
        generateUnifiedFinanceReportPdf({
          schoolName,
          branchInfo,
          summary: summaryData,
          trend: trendRows,
          mode: "session",
          label: sessionId,
        });
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || "Failed to generate PDF report");
    } finally {
      setGeneratingKey("");
    }
  };

  const reportOptions = [
    {
      key: "daybook",
      title: "Daily Summary (Day Book)",
      desc: "Collections by payment mode, refunds, expenses & net closing balance.",
      tag: "Daily",
      icon: Calendar,
      tone: "text-emerald-600 bg-emerald-500/10 border-emerald-500/25",
      badge: "bg-emerald-500/15 text-emerald-700",
    },
    {
      key: "receipts",
      title: "Daily Receipt Register",
      desc: "Receipt-by-receipt log with student App ID, mode, ref no & cashier.",
      tag: "Daily",
      icon: Receipt,
      tone: "text-blue-600 bg-blue-500/10 border-blue-500/25",
      badge: "bg-blue-500/15 text-blue-700",
    },
    {
      key: "expenses",
      title: "Expense Voucher Register",
      desc: "All expense entries, categories, payment modes & top spend summary.",
      tag: "Session",
      icon: Wallet,
      tone: "text-amber-600 bg-amber-500/10 border-amber-500/25",
      badge: "bg-amber-500/15 text-amber-700",
    },
    {
      key: "monthly",
      title: "Monthly Financial Statement",
      desc: "Month collections, refunds, expenses & full payment mode distribution.",
      tag: "Monthly",
      icon: BarChart3,
      tone: "text-(--primary) bg-(--primary-soft) border-(--primary)/25",
      badge: "bg-(--primary-soft) text-(--primary)",
    },
    {
      key: "session",
      title: "Annual Session Statement (CA Audit)",
      desc: "Month-by-month ledger for the session with grand totals & surplus.",
      tag: "Yearly",
      icon: Layers,
      tone: "text-indigo-600 bg-indigo-500/10 border-indigo-500/25",
      badge: "bg-indigo-500/15 text-indigo-700",
    },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-2xl bg-(--bg-card) border border-(--border) rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-5 py-3.5 border-b border-(--border) bg-(--bg) flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-(--primary-soft) border border-(--primary)/25 text-(--primary) flex items-center justify-center shrink-0">
              <FileText size={17} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-(--text)">Download Financial PDF Reports</h2>
              <p className="text-xs font-medium text-(--text-muted)">
                Standard colored reports ready for management review &amp; submission
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-(--border) bg-(--bg-card) text-(--text-muted) hover:text-(--text) transition cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-(--bg) border border-(--border)">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-(--text-muted)">Report Date</label>
              <input
                type="date"
                className="input w-full h-9 text-xs font-medium"
                value={dateIso}
                onChange={e => setDateIso(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-(--text-muted)">Report Month</label>
              <input
                type="month"
                className="input w-full h-9 text-xs font-medium"
                value={monthKey ? formatMonthMMYYYYToYYYYMM(monthKey) : ""}
                onChange={e => {
                  if (e.target.value) setMonthKey(formatMonth(new Date(e.target.value)));
                }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-(--text-muted)">Academic Session</label>
              <select
                className="input w-full h-9 text-xs font-medium"
                value={sessionId}
                onChange={e => setSessionId(e.target.value)}
              >
                <option value="">Select Session</option>
                {(sessionList || []).map(s => (
                  <option key={s.id} value={s.id}>{s.id}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-(--border) rounded-xl border border-(--border) bg-(--bg-card) overflow-hidden">
            {reportOptions.map(opt => {
              const Icon = opt.icon;
              const isBusy = generatingKey === opt.key;
              return (
                <div
                  key={opt.key}
                  className="px-4 py-3 hover:bg-(--bg)/50 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${opt.tone}`}>
                      <Icon size={17} />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-(--text)">{opt.title}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${opt.badge}`}>
                          {opt.tag}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-(--text-muted)">{opt.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(generatingKey)}
                    onClick={() => handleGenerate(opt.key)}
                    className="btn-primary h-8 px-3.5 text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                    {isBusy ? "Generating..." : "Download PDF"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-2.5 border-t border-(--border) bg-(--bg) flex items-center justify-between text-xs font-medium text-(--text-muted)">
          <span>Standard Colored Report Format</span>
          <span className="font-medium text-(--text)">Powered by Appitor</span>
        </div>
      </div>
    </div>
  );
}
