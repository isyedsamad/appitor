"use client";

import { useEffect, useMemo, useState } from "react";
import {
  X,
  Send,
  AlertTriangle,
  IndianRupee,
  Receipt,
  Award,
  Loader2,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  Coins,
  SearchX,
} from "lucide-react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";
import { formatDateSlash } from "@/lib/dateUtils";
import { buildMonthsForSession } from "@/lib/school/fees/monthUtil";
import { resolveStudentMonthlyRows } from "@/lib/school/fees/feeResolver";

const TEMPLATE_TABS = [
  { key: "attendance", label: "Low Attendance", icon: AlertTriangle, color: "text-amber-600" },
  { key: "fee_reminder", label: "Fee Reminder", icon: IndianRupee, color: "text-rose-600" },
  { key: "fee_receipt", label: "Fee Receipt", icon: Receipt, color: "text-emerald-600" },
  { key: "exam_result", label: "Exam Result", icon: Award, color: "text-indigo-600" },
];

export default function ChatQuickTemplateModal({
  open,
  onClose,
  chat,
  classLabel = "",
  onTemplateSent,
}) {
  const { schoolUser, sessionList, currentSession, classData } = useSchool();
  const { branch } = useBranch();

  const now = new Date();
  const currentMonthIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const [activeTab, setActiveTab] = useState("attendance");
  const [sending, setSending] = useState(false);

  const [resolvingStudent, setResolvingStudent] = useState(false);
  const [studentDoc, setStudentDoc] = useState(null);

  const [attPeriodType, setAttPeriodType] = useState("month");
  const [attMonthIso, setAttMonthIso] = useState(currentMonthIso);
  const [attSessionId, setAttSessionId] = useState(currentSession || "");
  const [loadingAtt, setLoadingAtt] = useState(false);
  const [attStats, setAttStats] = useState(null);

  const [feeMode, setFeeMode] = useState("amount");
  const [feePeriodType, setFeePeriodType] = useState("month");
  const [feeMonthIso, setFeeMonthIso] = useState(currentMonthIso);
  const [feeSessionId, setFeeSessionId] = useState(currentSession || "");
  const [loadingFee, setLoadingFee] = useState(false);
  const [feeData, setFeeData] = useState(null);

  const [recentReceipts, setRecentReceipts] = useState([]);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [selectedReceiptId, setSelectedReceiptId] = useState("");

  const [examSessionId, setExamSessionId] = useState(currentSession || "");
  const [examTerms, setExamTerms] = useState([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [loadingResult, setLoadingResult] = useState(false);
  const [examResult, setExamResult] = useState(null);
  const [includeScore, setIncludeScore] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (currentSession) {
      setAttSessionId(prev => prev || currentSession);
      setFeeSessionId(prev => prev || currentSession);
      setExamSessionId(prev => prev || currentSession);
    }
  }, [open, currentSession]);

  useEffect(() => {
    if (!open || !branch || !schoolUser?.schoolId || !chat) return;
    let cancelled = false;
    const resolveStudent = async () => {
      setResolvingStudent(true);
      setStudentDoc(null);
      setAttStats(null);
      setFeeData(null);
      setRecentReceipts([]);
      setSelectedReceiptId("");
      setExamResult(null);
      try {
        const sid = chat.studentId && !String(chat.studentId).startsWith("demo-") ? chat.studentId : null;
        if (sid) {
          const snap = await getDoc(doc(db, "schools", schoolUser.schoolId, "branches", branch, "students", sid));
          if (!cancelled && snap.exists()) {
            setStudentDoc({ id: snap.id, ...snap.data() });
            return;
          }
        }
        if (chat.appId) {
          const q = query(
            collection(db, "schools", schoolUser.schoolId, "branches", branch, "students"),
            where("appId", "==", String(chat.appId).trim().toUpperCase()),
            limit(1)
          );
          const snap = await getDocs(q);
          if (!cancelled && !snap.empty) {
            setStudentDoc({ id: snap.docs[0].id, ...snap.docs[0].data() });
          }
        }
      } catch {
        if (!cancelled) toast.error("Failed to load student profile from DB");
      } finally {
        if (!cancelled) setResolvingStudent(false);
      }
    };
    resolveStudent();
    return () => {
      cancelled = true;
    };
  }, [open, branch, schoolUser?.schoolId, chat?.studentId, chat?.appId, chat?.phone]);

  useEffect(() => {
    if (!open || activeTab !== "attendance" || !studentDoc?.id || !attSessionId || !branch || !schoolUser?.schoolId) return;
    let cancelled = false;
    const loadAttendance = async () => {
      setLoadingAtt(true);
      try {
        const sessRef = doc(
          db,
          "schools",
          schoolUser.schoolId,
          "branches",
          branch,
          "students",
          studentDoc.id,
          "attendance_session",
          attSessionId
        );
        const snap = await getDoc(sessRef);
        if (cancelled) return;
        if (!snap.exists()) {
          setAttStats(null);
          return;
        }
        const months = snap.data().months || {};
        if (attPeriodType === "month") {
          setAttStats(months[attMonthIso] || null);
        } else {
          const agg = { P: 0, A: 0, L: 0, M: 0 };
          Object.values(months).forEach(m => {
            Object.entries(m || {}).forEach(([k, v]) => {
              if (Object.prototype.hasOwnProperty.call(agg, k)) {
                agg[k] += Number(v || 0);
              }
            });
          });
          const hasAny = Object.values(agg).some(v => v > 0);
          setAttStats(hasAny ? agg : null);
        }
      } catch {
        if (!cancelled) {
          setAttStats(null);
          toast.error("Failed to fetch attendance from DB");
        }
      } finally {
        if (!cancelled) setLoadingAtt(false);
      }
    };
    loadAttendance();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, studentDoc?.id, attPeriodType, attMonthIso, attSessionId, branch, schoolUser?.schoolId]);

  useEffect(() => {
    if (!open || activeTab !== "fee_reminder" || !studentDoc?.id || !feeSessionId || !branch || !schoolUser?.schoolId) return;
    let cancelled = false;
    const loadFees = async () => {
      setLoadingFee(true);
      try {
        const [setupRes, profileSnap, duesSnap] = await Promise.all([
          secureAxios.get(`/api/school/fees/setup?branch=${branch}`),
          getDoc(doc(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "student_profiles", "items", `${studentDoc.id}_${feeSessionId}`)),
          getDocs(
            query(
              collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "dues", "items"),
              where("studentId", "==", studentDoc.id),
              where("sessionId", "==", feeSessionId)
            )
          ),
        ]);
        if (cancelled) return;
        const heads = setupRes.data?.heads || [];
        const profile = profileSnap.exists() ? profileSnap.data() : null;
        const dues = duesSnap.docs.map(d => d.data());
        const sessionMeta = sessionList?.find(s => s.id === feeSessionId);
        const allMonths = buildMonthsForSession(sessionMeta);

        let targetMonths = [];
        if (feePeriodType === "month") {
          const found = allMonths.find(m => m.key === feeMonthIso);
          targetMonths = found ? [found] : [{ key: feeMonthIso, label: formatMonthIsoLabel(feeMonthIso) }];
        } else {
          const curYYYYMM = new Date().toLocaleDateString("en-CA").slice(0, 7);
          const upToNow = allMonths.filter(m => m.key <= curYYYYMM);
          targetMonths = upToNow.length > 0 ? upToNow : allMonths;
        }

        const resolved = resolveStudentMonthlyRows({
          student: studentDoc,
          heads,
          profile,
          dues,
          months: targetMonths,
        });

        const total = resolved.reduce((s, r) => s + Number(r.total || 0), 0);
        const paid = resolved.reduce((s, r) => s + Number(r.paid || 0), 0);
        const due = Math.max(0, total - paid);
        setFeeData({ total, paid, due });
      } catch {
        if (!cancelled) {
          setFeeData(null);
          toast.error("Failed to fetch student dues from DB");
        }
      } finally {
        if (!cancelled) setLoadingFee(false);
      }
    };
    loadFees();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, studentDoc?.id, feePeriodType, feeMonthIso, feeSessionId, branch, schoolUser?.schoolId]);

  useEffect(() => {
    if (!open || activeTab !== "fee_receipt" || !studentDoc?.id || !branch || !schoolUser?.schoolId) return;
    let cancelled = false;
    const loadReceipts = async () => {
      setLoadingReceipts(true);
      try {
        const snap = await getDocs(
          query(
            collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "payments", "items"),
            where("studentId", "==", studentDoc.id)
          )
        );
        if (cancelled) return;
        const list = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(r => r.type !== "refund" && r.status !== "cancelled")
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
          .slice(0, 5);
        setRecentReceipts(list);
        setSelectedReceiptId(list[0]?.id || "");
      } catch {
        if (!cancelled) {
          setRecentReceipts([]);
          toast.error("Failed to fetch receipts from DB");
        }
      } finally {
        if (!cancelled) setLoadingReceipts(false);
      }
    };
    loadReceipts();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, studentDoc?.id, branch, schoolUser?.schoolId]);

  useEffect(() => {
    if (!open || activeTab !== "exam_result" || !examSessionId || !branch || !schoolUser?.schoolId) return;
    let cancelled = false;
    const loadTerms = async () => {
      setLoadingTerms(true);
      setExamTerms([]);
      setSelectedTermId("");
      setExamResult(null);
      try {
        const snap = await getDocs(
          query(
            collection(db, "schools", schoolUser.schoolId, "branches", branch, "exams", "items", "exam_terms"),
            where("session", "==", examSessionId),
            orderBy("startDate", "asc")
          )
        );
        if (cancelled) return;
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setExamTerms(list);
        if (list.length > 0) setSelectedTermId(list[0].id);
      } catch {
        if (!cancelled) toast.error("Failed to fetch exam terms from DB");
      } finally {
        if (!cancelled) setLoadingTerms(false);
      }
    };
    loadTerms();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, examSessionId, branch, schoolUser?.schoolId]);

  useEffect(() => {
    if (!open || activeTab !== "exam_result" || !selectedTermId || !studentDoc?.id || !branch || !schoolUser?.schoolId) return;
    let cancelled = false;
    const loadResult = async () => {
      setLoadingResult(true);
      setExamResult(null);
      try {
        const [setupSnap, marksSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, "schools", schoolUser.schoolId, "branches", branch, "exams", "items", "exam_setups"),
              where("session", "==", examSessionId),
              where("termId", "==", selectedTermId),
              where("classId", "==", studentDoc.className),
              where("sectionId", "==", studentDoc.section)
            )
          ),
          getDocs(
            query(
              collection(db, "schools", schoolUser.schoolId, "branches", branch, "exams", "items", "student_marks"),
              where("studentId", "==", studentDoc.id),
              where("termId", "==", selectedTermId)
            )
          ),
        ]);
        if (cancelled) return;
        if (setupSnap.empty || marksSnap.empty) {
          setExamResult(null);
          return;
        }
        const setups = setupSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const stuMarks = marksSnap.docs[0].data()?.marks || [];
        let maxTotal = 0;
        let totalMarks = 0;
        let gradedSubjects = 0;

        setups.forEach(setup => {
          const m = stuMarks.find(x => x.setupId === setup.id);
          const val = m ? m.value : undefined;
          if (setup.markingType === "marks") {
            if (val !== undefined && val !== "" && !isNaN(val)) {
              totalMarks += Number(val);
              maxTotal += Number(setup.maxMarks || 0);
              gradedSubjects++;
            } else if (val === "AB" || val === "ab") {
              maxTotal += Number(setup.maxMarks || 0);
              gradedSubjects++;
            }
          }
        });

        if (gradedSubjects === 0 && maxTotal === 0) {
          setExamResult(null);
          return;
        }
        const rawPct = maxTotal > 0 ? (totalMarks / maxTotal) * 100 : 0;
        const pct = Number.isInteger(rawPct) ? String(rawPct) : rawPct.toFixed(1).replace(/\.0$/, "");
        const termObj = examTerms.find(t => t.id === selectedTermId);
        setExamResult({
          examName: termObj?.name || "Exam",
          totalMarks,
          maxTotal,
          score: `${pct}%`,
        });
      } catch {
        if (!cancelled) {
          setExamResult(null);
          toast.error("Failed to fetch exam result from DB");
        }
      } finally {
        if (!cancelled) setLoadingResult(false);
      }
    };
    loadResult();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, selectedTermId, examSessionId, studentDoc?.id, branch, schoolUser?.schoolId]);

  const formatMonthIsoLabel = (iso) => {
    if (!iso) return "-";
    const dt = new Date(`${iso}-01T00:00:00`);
    if (isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  };

  const studentName = studentDoc?.name || chat?.studentName || "Student";
  const resolvedClassName = studentDoc?.className
    ? (classData?.find(c => c.id === studentDoc.className)?.name || studentDoc.className)
    : "";
  const resolvedSecName = studentDoc?.className && studentDoc?.section
    ? (classData?.find(c => c.id === studentDoc.className)?.sections?.find(s => s.id === studentDoc.section)?.name || studentDoc.section)
    : "";
  const clsDisplay = resolvedClassName
    ? (resolvedSecName ? `${resolvedClassName} ${resolvedSecName}` : resolvedClassName)
    : (classLabel ? classLabel.replace(" - ", " ") : "-");
  const schoolName = schoolUser?.schoolName || "Appitor School";

  const attSummary = useMemo(() => {
    if (!attStats) return null;
    const totalDays = Object.values(attStats).reduce((a, b) => a + Number(b || 0), 0);
    if (totalDays === 0) return null;
    const present = Number(attStats.P || 0);
    const pct = Math.round((present / totalDays) * 100);
    return { ...attStats, totalDays, pct };
  }, [attStats]);

  const selectedReceipt = useMemo(
    () => recentReceipts.find(r => r.id === selectedReceiptId) || null,
    [recentReceipts, selectedReceiptId]
  );

  const previewConfig = useMemo(() => {
    if (activeTab === "attendance") {
      const period = attPeriodType === "month"
        ? formatMonthIsoLabel(attMonthIso)
        : `Session ${attSessionId || "-"}`;
      const pct = attSummary ? `${attSummary.pct}%` : "--%";
      return {
        triggerKey: "attendance_shortage",
        headerText: "Attendance Alert",
        bodyText: `Dear Parent,\nThe attendance for *${studentName}* (Class ${clsDisplay}) for *${period}* is currently *${pct}*.\nKindly ensure regular attendance.\nThank you.`,
        params: { month: period, attendancePercent: pct },
        valid: Boolean(studentDoc?.id && attSummary),
      };
    }
    if (activeTab === "fee_reminder") {
      const period = feePeriodType === "month"
        ? formatMonthIsoLabel(feeMonthIso)
        : `Session ${feeSessionId || "-"}`;
      if (feeMode === "general") {
        return {
          triggerKey: "fee_due_general",
          headerText: "Fee Due Reminder",
          bodyText: `Dear Parent,\nThis is a gentle reminder that the *School Fee* for *${studentName}* (Class ${clsDisplay}) for *${period}* is currently pending at *${schoolName}*.\nKindly clear the dues at your earliest convenience.\nThank you.`,
          params: { period, schoolName },
          valid: Boolean(studentDoc?.id && period),
        };
      }
      const amt = feeData?.due ?? 0;
      return {
        triggerKey: "fee_due",
        headerText: "Fee Due Reminder",
        bodyText: `Dear Parent,\nTuition Fee of *Rs. ${amt}* for *${studentName}* (Class ${clsDisplay}) for *${period}* is due at *${schoolName}*.\nKindly clear the dues on time to avoid late charges.\nThank You.`,
        params: { amount: String(amt), period, schoolName },
        valid: Boolean(studentDoc?.id && feeData && amt > 0),
      };
    }
    if (activeTab === "fee_receipt") {
      const amt = selectedReceipt ? Number(selectedReceipt.paidAmount || selectedReceipt.amount || 0) : 0;
      const dateStr = selectedReceipt?.createdAt?.toDate
        ? formatDateSlash(selectedReceipt.createdAt.toDate()).replace(/\//g, "-")
        : "-";
      const rNo = selectedReceipt?.receiptNo || "-";
      return {
        triggerKey: "fee_paid",
        headerText: "Payment Received",
        buttonText: "View Receipt",
        bodyText: `Dear Parent,\n*Rs. ${amt}* received as fees for *${studentName}* (Class ${clsDisplay}) on *${dateStr}*.\nReceipt No: *${rNo}*.\n*${schoolName}*\nThank you.`,
        params: {
          amount: String(amt),
          date: dateStr,
          receiptNo: rNo,
          paymentId: selectedReceipt?.id || "",
          publicCode: selectedReceipt?.publicCode || "",
          schoolName,
        },
        valid: Boolean(studentDoc?.id && selectedReceipt),
      };
    }
    const exName = examResult?.examName || examTerms.find(t => t.id === selectedTermId)?.name || "-";
    const sc = includeScore ? (examResult?.score || "--") : "--";
    return {
      triggerKey: "result_date",
      headerText: "Exam Result",
      bodyText: `The *${exName}* report card for *${studentName}* (Class ${clsDisplay}) has been published by *${schoolName}*.\n*Overall Score: ${sc}*.\nCheck the App for subject-wise marks.\nThank You.`,
      params: { examName: exName, score: sc, schoolName },
      valid: Boolean(studentDoc?.id && examResult),
    };
  }, [
    activeTab,
    attPeriodType,
    attMonthIso,
    attSessionId,
    attSummary,
    feeMode,
    feePeriodType,
    feeMonthIso,
    feeSessionId,
    feeData,
    selectedReceipt,
    examResult,
    examTerms,
    selectedTermId,
    includeScore,
    studentDoc?.id,
    studentName,
    clsDisplay,
    schoolName,
  ]);

  const handleSend = async () => {
    if (!studentDoc?.id) {
      toast.error("Student record not found in DB");
      return;
    }
    if (!previewConfig.valid) {
      toast.error("No valid DB record loaded for this template");
      return;
    }
    setSending(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/send", {
        branch,
        triggerKey: previewConfig.triggerKey,
        targetType: "student",
        studentIds: [studentDoc.id],
        params: previewConfig.params,
        idempotencyKey: crypto.randomUUID(),
      });
      if ((res.data?.sentCount ?? res.data?.sent ?? 0) > 0) {
        toast.success("WhatsApp template sent successfully!");
        onTemplateSent?.(`[${previewConfig.headerText}] ${previewConfig.bodyText.replace(/\*/g, "")}`);
        onClose();
      } else {
        toast.error(res.data?.message || "Failed to send template (check WhatsApp points or opt-out)");
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send WhatsApp template");
    } finally {
      setSending(false);
    }
  };

  if (!open) return null;

  const renderFormatted = (txt) =>
    txt.split(/(\*[^*]+\*)/g).map((part, idx) =>
      part.startsWith("*") && part.endsWith("*") ? (
        <strong key={idx} className="font-bold text-(--text)">
          {part.slice(1, -1)}
        </strong>
      ) : (
        <span key={idx}>{part}</span>
      )
    );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-3xl bg-(--bg-card) border border-(--border) rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-5 py-3.5 border-b border-(--border) bg-(--bg) flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-(--text)">
              Send Quick Template to <span className="capitalize text-(--primary)">{studentName}</span>
            </h2>
            <p className="text-xs font-medium text-(--text-muted)">
              {studentDoc?.appId || chat?.appId ? `${studentDoc?.appId || chat?.appId} · ` : ""}
              {clsDisplay !== "-" ? `Class ${clsDisplay} · ` : ""}
              +{chat?.phone} · Works even after 24h window
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-(--border) bg-(--bg-card) text-(--text-muted) hover:text-(--text) transition cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-(--border) bg-(--bg)/50 flex flex-wrap gap-1.5">
          {TEMPLATE_TABS.map(t => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${active
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                  : "bg-(--bg-card) text-(--text) border-(--border) hover:border-emerald-500/40"
                  }`}
              >
                <Icon size={13} className={active ? "text-white" : t.color} />
                {t.label}
              </button>
            );
          })}
        </div>

        {resolvingStudent ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2.5 text-(--text-muted)">
            <Loader2 size={24} className="animate-spin text-emerald-600" />
            <p className="text-xs font-medium">Loading student record from database...</p>
          </div>
        ) : !studentDoc ? (
          <div className="p-12 flex flex-col items-center justify-center text-center gap-2">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center mb-1">
              <SearchX size={22} />
            </div>
            <p className="text-sm font-semibold text-(--text)">Student Not Found in Database</p>
            <p className="text-xs font-medium text-(--text-muted) max-w-sm">
              Could not find an active student matching {chat?.appId ? `App ID ${chat.appId}` : `phone +${chat?.phone}`}.
            </p>
          </div>
        ) : (
          <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 space-y-4">
              {activeTab === "attendance" && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: "month", label: "Specific Month" },
                      { id: "session", label: "Full Session" },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAttPeriodType(opt.id)}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border transition cursor-pointer ${attPeriodType === opt.id
                          ? "bg-(--primary-soft) border-(--primary) text-(--primary)"
                          : "bg-(--bg) border-(--border) text-(--text-muted)"
                          }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {attPeriodType === "month" ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-(--text-muted)">Session</label>
                        <select
                          className="input w-full h-9 text-xs font-medium"
                          value={attSessionId}
                          onChange={e => setAttSessionId(e.target.value)}
                        >
                          {(sessionList || []).map(s => (
                            <option key={s.id} value={s.id}>{s.id}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-(--text-muted)">Month</label>
                        <input
                          type="month"
                          className="input w-full h-9 text-xs font-medium"
                          value={attMonthIso}
                          onChange={e => setAttMonthIso(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-(--text-muted)">Session</label>
                      <select
                        className="input w-full h-9 text-xs font-medium"
                        value={attSessionId}
                        onChange={e => setAttSessionId(e.target.value)}
                      >
                        {(sessionList || []).map(s => (
                          <option key={s.id} value={s.id}>{s.id}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {loadingAtt ? (
                    <div className="p-4 rounded-xl border border-(--border) bg-(--bg) flex items-center gap-2 text-xs font-medium text-(--text-muted)">
                      <Loader2 size={15} className="animate-spin text-emerald-600" /> Fetching attendance from DB...
                    </div>
                  ) : !attSummary ? (
                    <div className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs font-medium text-amber-700 flex items-center gap-2">
                      <SearchX size={15} className="shrink-0" /> No attendance records found in DB for this period.
                    </div>
                  ) : (
                    <div className="py-3 px-4 rounded-xl border border-(--border) bg-(--bg) space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-(--text-muted)">Attendance</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${attSummary.pct < 75 ? "bg-red-500/15 text-red-600" : "bg-emerald-500/15 text-emerald-700"}`}>
                          {attSummary.pct}% Overall
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 text-center text-xs">
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[11px] font-medium text-(--text-muted)">Present</p>
                          <p className="font-semibold text-lg text-emerald-600">{attSummary.P || 0}</p>
                        </div>
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[11px] font-medium text-(--text-muted)">Absent</p>
                          <p className="font-semibold text-lg text-red-600">{attSummary.A || 0}</p>
                        </div>
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[11px] font-medium text-(--text-muted)">Leave</p>
                          <p className="font-semibold text-lg text-amber-600">{attSummary.L || 0}</p>
                        </div>
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[11px] font-medium text-(--text-muted)">Medical</p>
                          <p className="font-semibold text-lg text-blue-600">{attSummary.M || 0}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "fee_reminder" && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: "month", label: "Monthly Due" },
                      { id: "session", label: "Session Due" },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFeePeriodType(opt.id)}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border transition cursor-pointer ${feePeriodType === opt.id
                          ? "bg-(--primary-soft) border-(--primary) text-(--primary)"
                          : "bg-(--bg) border-(--border) text-(--text-muted)"
                          }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="p-3 rounded-xl border border-(--border) bg-(--bg) flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-(--text)">General Reminder (Without Amount)</p>
                      <p className="text-[11px] font-medium text-(--text-muted)">
                        {feeMode === "general" ? "Sends polite reminder without ₹ figure" : "Includes exact pending ₹ balance"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFeeMode(prev => (prev === "general" ? "amount" : "general"))}
                      className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${feeMode === "general" ? "bg-emerald-600" : "bg-(--border)"
                        }`}
                      aria-label="Toggle General Fee Reminder"
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${feeMode === "general" ? "left-[22px]" : "left-0.5"
                          }`}
                      />
                    </button>
                  </div>

                  {feePeriodType === "month" ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-(--text-muted)">Session</label>
                        <select
                          className="input w-full h-9 text-xs font-medium"
                          value={feeSessionId}
                          onChange={e => setFeeSessionId(e.target.value)}
                        >
                          {(sessionList || []).map(s => (
                            <option key={s.id} value={s.id}>{s.id}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-(--text-muted)">Month</label>
                        <input
                          type="month"
                          className="input w-full h-9 text-xs font-medium"
                          value={feeMonthIso}
                          onChange={e => setFeeMonthIso(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-(--text-muted)">Session</label>
                      <select
                        className="input w-full h-9 text-xs font-medium"
                        value={feeSessionId}
                        onChange={e => setFeeSessionId(e.target.value)}
                      >
                        {(sessionList || []).map(s => (
                          <option key={s.id} value={s.id}>{s.id}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {loadingFee ? (
                    <div className="p-4 rounded-xl border border-(--border) bg-(--bg) flex items-center gap-2 text-xs font-medium text-(--text-muted)">
                      <Loader2 size={15} className="animate-spin text-emerald-600" /> Calculating dues from DB...
                    </div>
                  ) : !feeData ? (
                    <div className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs font-medium text-amber-700 flex items-center gap-2">
                      <SearchX size={15} className="shrink-0" /> Could not load fee structure for this student.
                    </div>
                  ) : (
                    <div className="py-2 px-3 rounded-lg border border-(--border) bg-(--bg) space-y-2">
                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[10px] font-medium text-(--text-muted)">Total Fee</p>
                          <p className="font-semibold text-(--text)">₹{feeData.total.toLocaleString()}</p>
                        </div>
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[10px] font-medium text-(--text-muted)">Paid</p>
                          <p className="font-semibold text-emerald-600">₹{feeData.paid.toLocaleString()}</p>
                        </div>
                        <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                          <p className="text-[10px] font-medium text-(--text-muted)">Due Balance</p>
                          <p className={`font-semibold ${feeData.due > 0 ? "text-red-600" : "text-emerald-600"}`}>
                            ₹{feeData.due.toLocaleString()}
                          </p>
                        </div>
                      </div>
                      {feeData.due === 0 && feeMode === "amount" && (
                        <p className="text-[11px] font-medium text-emerald-700 text-center">
                          No pending dues for this period.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === "fee_receipt" && (
                <div className="space-y-3">
                  <label className="text-xs font-semibold text-(--text-muted)">Select Receipt from Database (Last 5)</label>
                  {loadingReceipts ? (
                    <div className="p-4 rounded-xl border border-(--border) bg-(--bg) flex items-center gap-2 text-xs font-medium text-(--text-muted)">
                      <Loader2 size={15} className="animate-spin text-emerald-600" /> Loading receipts from DB...
                    </div>
                  ) : recentReceipts.length === 0 ? (
                    <div className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs font-medium text-amber-700 flex items-center gap-2">
                      <SearchX size={15} className="shrink-0" /> No fee receipts found in DB for this student.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {recentReceipts.map(r => {
                        const selected = selectedReceiptId === r.id;
                        const dStr = r.createdAt?.toDate
                          ? formatDateSlash(r.createdAt.toDate()).replace(/\//g, "-")
                          : "-";
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setSelectedReceiptId(r.id)}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition cursor-pointer ${selected
                              ? "bg-emerald-500/10 border-emerald-500/40 text-(--text)"
                              : "bg-(--bg) border-(--border) text-(--text-muted) hover:border-emerald-500/30"
                              }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-(--text) truncate">{r.receiptNo || r.id}</p>
                              <p className="text-[11px] font-medium text-(--text-muted)">
                                {dStr} · {String(r.paymentMode || "cash").toUpperCase()}
                                {r.paymentRefNo ? ` · ${r.paymentRefNo}` : ""}
                              </p>
                            </div>
                            <span className="font-semibold text-emerald-600 shrink-0 text-sm">
                              ₹{Number(r.paidAmount || r.amount || 0).toLocaleString()}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === "exam_result" && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-(--text-muted)">Session</label>
                      <select
                        className="input w-full h-9 text-xs font-medium"
                        value={examSessionId}
                        onChange={e => setExamSessionId(e.target.value)}
                      >
                        {(sessionList || []).map(s => (
                          <option key={s.id} value={s.id}>{s.id}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-(--text-muted)">Exam Term</label>
                      <select
                        className="input w-full h-9 text-xs font-medium"
                        value={selectedTermId}
                        disabled={loadingTerms || examTerms.length === 0}
                        onChange={e => setSelectedTermId(e.target.value)}
                      >
                        {loadingTerms ? (
                          <option value="">Loading...</option>
                        ) : examTerms.length === 0 ? (
                          <option value="">No exam terms</option>
                        ) : (
                          examTerms.map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {loadingTerms || loadingResult ? (
                    <div className="p-4 rounded-xl border border-(--border) bg-(--bg) flex items-center gap-2 text-xs font-medium text-(--text-muted)">
                      <Loader2 size={15} className="animate-spin text-emerald-600" /> Fetching exam marks from DB...
                    </div>
                  ) : !examResult ? (
                    <div className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs font-medium text-amber-700 flex items-center gap-2">
                      <SearchX size={15} className="shrink-0" /> No marks found in DB for this student in the selected exam term.
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl border border-(--border) bg-(--bg) grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                        <p className="text-[10px] font-medium text-(--text-muted)">Obtained</p>
                        <p className="font-semibold text-(--text)">{examResult.totalMarks}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                        <p className="text-[10px] font-medium text-(--text-muted)">Max Marks</p>
                        <p className="font-semibold text-(--text)">{examResult.maxTotal}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-(--bg-card) border border-(--border)">
                        <p className="text-[10px] font-medium text-(--text-muted)">Overall Score</p>
                        <p className="font-semibold text-indigo-600">{examResult.score}</p>
                      </div>
                    </div>
                  )}

                  <div className="p-3 rounded-xl border border-(--border) bg-(--bg) flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-(--text)">Include Overall Score</p>
                      <p className="text-[11px] font-medium text-(--text-muted)">
                        {includeScore ? "Shows percentage in message" : "Sends '--' so parents check the App"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIncludeScore(prev => !prev)}
                      className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
                        includeScore ? "bg-emerald-600" : "bg-(--border)"
                      }`}
                      aria-label="Toggle Include Overall Score"
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${
                          includeScore ? "left-[22px]" : "left-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-(--text-muted)">WhatsApp Message Preview</p>
                <div className="rounded-xl border border-emerald-500/20 bg-(--wa-chat-bg) p-3.5">
                  <div className="rounded-lg bg-(--bg-card) border border-(--border) p-3 shadow-xs space-y-1.5 text-xs">
                    <p className="font-bold text-(--text) text-[13px]">{previewConfig.headerText}</p>
                    <p className="whitespace-pre-line font-normal text-(--text) leading-relaxed">
                      {renderFormatted(previewConfig.bodyText)}
                    </p>
                    <p className="text-[10px] font-normal text-(--text-muted) pt-1">Powered by Appitor</p>
                    {previewConfig.buttonText && (
                      <div className="pt-2 mt-1 border-t border-(--border) flex items-center justify-center gap-1.5 text-emerald-600 font-semibold text-xs">
                        <ExternalLink size={12} /> {previewConfig.buttonText}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-(--bg) border border-(--border) flex items-center justify-between text-xs font-medium">
                <span className="text-(--text-muted) flex items-center gap-1.5">
                  <Coins size={14} className="text-amber-600" /> Cost for 1 student
                </span>
                <span className="font-semibold text-(--text)">1 WhatsApp Point</span>
              </div>
            </div>
          </div>
        )}

        <div className="px-5 py-3 border-t border-(--border) bg-(--bg) flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-(--text-muted) flex items-center gap-1.5">
            <CheckCircle2 size={14} className="text-emerald-600" /> Live DB Synced · Approved Meta Template
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-outline h-9 px-4 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sending || resolvingStudent || !previewConfig.valid}
              onClick={handleSend}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition"
            >
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {sending ? "Sending..." : "Send WhatsApp"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
