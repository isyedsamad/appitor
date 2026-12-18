"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Wallet,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowRight,
  Bell,
  Zap,
  MessageSquare,
  Calendar,
  Layers,
} from "lucide-react";
import {
  collection,
  getDocs,
  query,
  where,
  doc,
  getDoc,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { toast } from "react-toastify";
import Link from "next/link";
import secureAxios from "@/lib/secureAxios";
import { resolveStudentMonthlyRows, resolveStudentOneTimeRows } from "@/lib/school/fees/feeResolver";
import { buildMonthsForSession } from "@/lib/school/fees/monthUtil";
import { formatDate, formatInputDate, toInputDate } from "@/lib/dateUtils";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

export default function FeeDuesPage() {
  const { schoolUser, setLoading, classData, currentSession, sessionList } = useSchool();
  const { branch, branchInfo } = useBranch();
  const [dues, setDues] = useState([]);
  const [heads, setHeads] = useState([]);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [viewMode, setViewMode] = useState("month");
  const [waTargetIds, setWaTargetIds] = useState(null);
  const [waIncludeAmount, setWaIncludeAmount] = useState(false);
  const [waDueDate, setWaDueDate] = useState("");

  const [filters, setFilters] = useState({
    session: currentSession || "",
    class: "",
    section: "",
    period: new Date().toLocaleDateString("en-CA").slice(0, 7),
    status: "all",
  });

  useEffect(() => {
    if (!schoolUser || !branch) return;
    getDocs(collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "config_heads", "items"))
      .then(snap => setHeads(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
      .catch(() => { });
  }, [schoolUser, branch]);

  useEffect(() => {
    if (currentSession && !filters.session) {
      setFilters(prev => ({ ...prev, session: currentSession }));
    }
  }, [currentSession]);

  const fetchDues = async () => {
    if (!schoolUser || !branch) return;
    if (filters.session === "" || filters.class === "" || filters.section === "" || (viewMode === "month" && filters.period === "")) {
      toast.error(viewMode === "month" ? "Please select Session, Class, Section, and Period!" : "Please select Session, Class, and Section!");
      return;
    }
    setLoading(true);
    try {
      setDues([]);
      setSelectedStudents([]);
      const metaPath = ["schools", schoolUser.schoolId, "branches", branch, "meta"];
      const rosterRef = doc(db, ...metaPath, `${filters.class}_${filters.section}_${filters.session}`);
      const snap = await getDoc(rosterRef);

      if (!snap.exists()) {
        toast.info("No students found in this section for the selected session.");
        setLoading(false);
        return;
      }

      const students = snap.data().students || [];
      if (students.length === 0) {
        toast.info("Section is empty.");
        setLoading(false);
        return;
      }

      const predictedProfileIds = students.map(s => `${s.uid}_${filters.session}`);
      const profileChunks = [];
      for (let i = 0; i < students.length; i += 10) {
        profileChunks.push(predictedProfileIds.slice(i, i + 10));
      }
      const profilesBaseRef = collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "student_profiles", "items");
      const profilesMap = {};

      if (viewMode === "session") {
        const sessionMeta = sessionList?.find(s => s.id === filters.session);
        const allMonths = buildMonthsForSession(sessionMeta);
        const currentYYYYMM = new Date().toLocaleDateString("en-CA").slice(0, 7);
        const targetMonths = allMonths.filter(m => m.key <= currentYYYYMM);
        const monthsToCheck = targetMonths.length > 0 ? targetMonths : allMonths;

        const summariesBaseRef = collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "session_summaries", "items");
        const summaryMap = {};

        await Promise.all([
          ...profileChunks.map(async chunk => {
            const docsSnap = await getDocs(query(profilesBaseRef, where("__name__", "in", chunk)));
            docsSnap.forEach(d => {
              const pData = d.data();
              profilesMap[pData.studentId || d.id.split("_")[0]] = pData;
            });
          }),
          ...profileChunks.map(async chunk => {
            const docsSnap = await getDocs(query(summariesBaseRef, where("__name__", "in", chunk)));
            docsSnap.forEach(d => {
              const sData = d.data();
              summaryMap[sData.studentId || d.id.split("_")[0]] = sData;
            });
          }),
        ]);

        const finalizedDues = students.map(student => {
          const sData = summaryMap[student.uid];
          const duesArr = sData?.months
            ? Object.entries(sData.months).map(([period, val]) => ({ period, ...val }))
            : [];
          const resolvedRows = resolveStudentMonthlyRows({
            student: { id: student.uid, className: filters.class },
            heads,
            profile: profilesMap[student.uid] || null,
            dues: duesArr,
            months: monthsToCheck,
          });

          const monthBreakdown = resolvedRows.map((r, idx) => {
            const mTotal = Number(r.total || 0);
            const mPaid = Number(r.paid || 0);
            const mDue = Math.max(0, mTotal - mPaid);
            const mInfo = monthsToCheck[idx];
            const dt = new Date(`${mInfo.key}-01T00:00:00`);
            const shortLabel = !isNaN(dt.getTime()) ? dt.toLocaleString("en-US", { month: "short" }) : mInfo.key;
            return {
              key: mInfo.key,
              label: mInfo.label || shortLabel,
              shortLabel,
              total: mTotal,
              paid: mPaid,
              due: mDue,
              status: mTotal === 0 ? "unassigned" : mDue === 0 ? "paid" : mPaid > 0 ? "partial" : "due",
            };
          });

          const oneTimeRows = resolveStudentOneTimeRows({
            student: { id: student.uid, className: filters.class },
            heads,
            profile: profilesMap[student.uid] || null,
            dues: duesArr,
          });

          const otherBreakdown = oneTimeRows.map(r => ({
            key: r.periodKey,
            label: r.headName,
            shortLabel: r.headName,
            total: Number(r.total || 0),
            paid: Number(r.paid || 0),
            due: Number(r.due || 0),
            status: r.status,
          }));

          const total = monthBreakdown.reduce((s, r) => s + r.total, 0);
          const paid = monthBreakdown.reduce((s, r) => s + r.paid, 0);
          const due = Math.max(0, total - paid);
          const status = total === 0 ? "unassigned" : due === 0 ? "paid" : paid > 0 ? "partial" : "due";

          return {
            studentId: student.uid,
            appId: student.appId,
            studentName: student.name,
            rollNo: student.rollNo,
            period: `Session ${filters.session}`,
            total,
            paid,
            due,
            status,
            monthBreakdown,
            otherBreakdown,
          };
        });

        const validDues = finalizedDues.sort((a, b) => (parseInt(a.rollNo) || 999) - (parseInt(b.rollNo) || 999));
        setDues(validDues);
        return;
      }

      const predictedDueIds = students.map(s => `${s.uid}_${filters.session}_${filters.period}`);
      const dueChunks = [];
      for (let i = 0; i < students.length; i += 10) {
        dueChunks.push(predictedDueIds.slice(i, i + 10));
      }

      const duesBaseRef = collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "dues", "items");
      const duesMap = {};

      await Promise.all([
        ...dueChunks.map(async chunk => {
          const docsSnap = await getDocs(query(duesBaseRef, where("__name__", "in", chunk)));
          docsSnap.forEach(d => {
            duesMap[d.id] = { id: d.id, ...d.data() };
          });
        }),
        ...profileChunks.map(async chunk => {
          const docsSnap = await getDocs(query(profilesBaseRef, where("__name__", "in", chunk)));
          docsSnap.forEach(d => {
            const pData = d.data();
            profilesMap[pData.studentId || d.id.split("_")[0]] = pData;
          });
        }),
      ]);

      const finalizedDues = students.map(student => {
        const targetId = `${student.uid}_${filters.session}_${filters.period}`;
        const foundDue = duesMap[targetId];
        if (foundDue) {
          return {
            studentId: student.uid,
            appId: student.appId,
            studentName: student.name,
            rollNo: student.rollNo,
            period: filters.period,
            total: foundDue.total || 0,
            paid: foundDue.paid || 0,
            due: foundDue.due ?? Math.max(0, (foundDue.total || 0) - (foundDue.paid || 0)),
            status: foundDue.status || "due",
          };
        }
        const resolved = resolveStudentMonthlyRows({
          student: { id: student.uid, className: filters.class },
          heads,
          profile: profilesMap[student.uid] || null,
          dues: [],
          months: [{ key: filters.period, label: filters.period }],
        })[0];
        const expectedTotal = resolved?.total || 0;
        return {
          studentId: student.uid,
          appId: student.appId,
          studentName: student.name,
          rollNo: student.rollNo,
          period: filters.period,
          total: expectedTotal,
          paid: 0,
          due: expectedTotal,
          status: expectedTotal > 0 ? "due" : "unassigned",
        };
      });

      const validDues = finalizedDues.sort((a, b) => {
        const ra = parseInt(a.rollNo) || 999;
        const rb = parseInt(b.rollNo) || 999;
        return ra - rb;
      });

      setDues(validDues);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load dues from database');
    } finally {
      setLoading(false);
    }
  };

  const summary = useMemo(() => {
    return dues.reduce(
      (acc, d) => {
        acc.dueAmount += (d.due || 0);
        if (d.due > 0) acc.dueCount++;
        acc.paid += (d.paid || 0);
        if (d.status === "unassigned") acc.count++;
        return acc;
      },
      { dueAmount: 0, dueCount: 0, paid: 0, count: 0 }
    );
  }, [dues]);

  const notifyStudents = async (studentUids) => {
    if (!studentUids?.length) return;
    const toastId = toast.loading(`Sending ${studentUids.length} notification${studentUids.length > 1 ? 's' : ''}...`);
    try {
      await secureAxios.post("/api/school/fees/dues/notify", {
        studentUids,
        period: filters.period,
        schoolName: schoolUser.schoolName || schoolUser.schoolId,
        branch,
      });
      toast.update(toastId, { render: `Successfully notified ${studentUids.length} student${studentUids.length > 1 ? 's' : ''}!`, type: "success", isLoading: false, autoClose: 3000 });
      setSelectedStudents([]);
    } catch (err) {
      toast.update(toastId, { render: err?.response?.data?.message || "Failed to notify", type: "error", isLoading: false, autoClose: 3000 });
    }
  };

  const filteredDues = useMemo(() => {
    return dues.filter(d => {
      if (filters.status === "all") return true;
      if (filters.status === "paid") return d.status === "paid";
      if (filters.status === "pending") return d.status === "unassigned";
      if (filters.status === "due") return ["overdue", "due", "partial"].includes(d.status);
      return true;
    });
  }, [dues, filters.status]);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      const selectable = filteredDues.filter(d => d.status !== "paid").map(d => d.studentId);
      setSelectedStudents(selectable);
    } else {
      setSelectedStudents([]);
    }
  };

  const handleSelect = (studentId) => {
    setSelectedStudents(prev =>
      prev.includes(studentId)
        ? prev.filter(id => id !== studentId)
        : [...prev, studentId]
    );
  };

  const statusBadge = status => {
    if (status === "paid")
      return (
        <span className="text-xs font-medium px-2 py-1 rounded-md bg-(--status-p-bg) border border-(--status-p-border) text-(--status-p-text) flex items-center gap-1 w-fit">
          <CheckCircle2 size={12} /> Paid
        </span>
      );
    if (status === "overdue" || status === "due" || status === "partial")
      return (
        <span className="text-xs font-medium px-2 py-1 rounded-md bg-(--status-a-bg) border border-(--status-a-border) text-(--status-a-text) flex items-center gap-1 w-fit">
          <AlertTriangle size={12} /> Due
        </span>
      );
    if (status === "unassigned")
      return (
        <span className="text-xs font-medium px-2 py-1 rounded-md bg-(--status-l-bg) border border-(--status-l-border) text-(--status-l-text) flex items-center gap-1 w-fit">
          <Clock size={12} /> Pending
        </span>
      );

    return null;
  };

  const periodLabel = useMemo(() => {
    if (!filters.period || !filters.period.includes("-")) return filters.period || "";
    const [y, m] = filters.period.split("-");
    const dt = new Date(Number(y), Number(m) - 1, 1);
    return isNaN(dt.getTime()) ? filters.period : dt.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }, [filters.period]);

  const defaultDueDate = useMemo(() => {
    if (!filters.period || !filters.period.includes("-")) return "";
    const [y, m] = filters.period.split("-");
    return `10-${m}-${y}`;
  }, [filters.period]);

  useEffect(() => {
    setWaDueDate(defaultDueDate);
  }, [defaultDueDate]);

  const waFirstDue = dues.find(d => (waTargetIds || []).includes(d.studentId));
  const waClassObj = classData?.find(c => c.id === filters.class);
  const waSecObj = waClassObj?.sections?.find(s => s.id === filters.section);
  const waClassSection = `${waClassObj?.name || filters.class || ""} ${waSecObj?.name || filters.section || ""}`.trim() || "-";

  const activePeriodLabel = viewMode === "session" ? `Session ${filters.session}` : periodLabel;
  const firstDueAmount = waFirstDue?.due ?? 0;

  return (
    <RequirePermission permission="fee.operations.view">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <Zap size={20} fill="currentColor" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">Fee Dues</h1>
              <p className="text-xs font-semibold text-(--text-muted)">
                Pending &amp; paid dues · {branchInfo?.name}
              </p>
            </div>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-(--bg-card) border border-(--border) shadow-xs self-start sm:self-auto">
            <button
              type="button"
              onClick={() => {
                setViewMode("month");
                setDues([]);
                setSelectedStudents([]);
              }}
              className={`px-4 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${viewMode === "month" ? "bg-(--primary) text-white shadow-xs" : "text-(--text-muted) hover:text-(--text) hover:bg-(--bg-soft)"}`}
            >
              <Calendar size={14} /> Month Wise
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("session");
                setDues([]);
                setSelectedStudents([]);
              }}
              className={`px-4 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${viewMode === "session" ? "bg-(--primary) text-white shadow-xs" : "text-(--text-muted) hover:text-(--text) hover:bg-(--bg-soft)"}`}
            >
              <Layers size={14} /> Session (All Dues)
            </button>
          </div>
        </div>
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${viewMode === "month" ? "md:grid-cols-5" : "md:grid-cols-4"} gap-2 items-end`}>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-(--text-muted) uppercase tracking-wider">Session</label>
            <select
              className="input w-full"
              value={filters.session}
              onChange={e =>
                setFilters({ ...filters, session: e.target.value })
              }
            >
              <option value="">Select Session</option>
              {sessionList && sessionList.map(s => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </div>
          {viewMode === "month" && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-muted) uppercase tracking-wider">Due Month</label>
              <input
                type="month"
                className="input w-full"
                value={filters.period}
                onChange={e =>
                  setFilters({ ...filters, period: e.target.value })
                }
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-(--text-muted) uppercase tracking-wider">Class</label>
            <select
              className="input w-full"
              value={filters.class}
              onChange={e => {
                const classObj = classData.find(c => c.id === e.target.value || c.name === e.target.value);
                setFilters({ ...filters, class: classObj ? classObj.id : "", section: "" });
              }}
            >
              <option value="">Select Class</option>
              {classData && classData.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-(--text-muted) uppercase tracking-wider">Section</label>
            <select
              className="input w-full"
              value={filters.section}
              disabled={!filters.class}
              onChange={e =>
                setFilters({ ...filters, section: e.target.value })
              }
            >
              <option value="">Select Section</option>
              {classData && classData
                .find(c => c.id === filters.class)
                ?.sections.map(sec => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <button
              onClick={fetchDues}
              className="btn-primary flex items-center justify-center gap-2 w-full md:w-auto"
            >
              <Filter size={16} />
              Load Dues
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SummaryCard label="Paid Amount" value={summary.paid} color="accent" />
          <SummaryCard label="Pending Dues" value={summary.dueAmount} color="danger" />
          <SummaryCard label="Dues Counter" value={summary.dueCount} color="warning" isCount />
          <SummaryCard label="Pending Students" value={summary.count} color="primary" isCount />
        </div>

        {selectedStudents.length > 0 && (
          <div className="bg-(--bg-card) border border-(--border) rounded-xl px-2 py-2 sm:px-4 sm:py-3 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xs animate-in fade-in slide-in-from-top-2 text-white">
            <div className="flex items-center gap-3 font-semibold text-md text-(--text-muted)">
              <span className="flex items-center justify-center p-1 px-3 rounded-full bg-(--status-o-bg) text-(--status-o-text) shadow-sm ring-1 ring-(--status-o-border) backdrop-blur-sm">
                {selectedStudents.length}
              </span>
              <span>Students Selected for Notification</span>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <button
                onClick={() => notifyStudents(selectedStudents)}
                className="btn-outline text-sm flex items-center gap-2 bg-(--status-o-bg) text-(--status-o-text) border-(--status-o-border) flex-1 sm:flex-none font-semibold transition-all hover:scale-105 active:scale-95"
              >
                <Bell size={15} className="fill-current opacity-80" /> App Push
              </button>
              <button
                onClick={() => setWaTargetIds(selectedStudents)}
                className="btn-outline text-sm flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 flex-1 sm:flex-none font-semibold transition-all hover:scale-105 active:scale-95"
              >
                <MessageSquare size={15} /> WhatsApp
              </button>
            </div>
          </div>
        )}

        {dues.length > 0 && (
          <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-3 bg-(--bg-soft)/60 border-b border-(--border) flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <p className="text-xs font-semibold text-(--text-muted)">
                Showing {filteredDues.length} of {dues.length} students
              </p>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <label className="text-xs font-semibold text-(--text-muted) uppercase tracking-wider shrink-0">Status:</label>
                <select
                  className="input h-9 text-sm font-medium w-full sm:w-44"
                  value={filters.status}
                  onChange={e => setFilters({ ...filters, status: e.target.value })}
                >
                  <option value="all">All Statuses</option>
                  {/* <option value="pending">Pending</option> */}
                  <option value="due">Due / Partial</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left whitespace-nowrap">
                <thead>
                  <tr className="bg-(--bg-soft) border-b border-(--border)">
                    <th className="px-5 py-4 w-12">
                      <input
                        type="checkbox"
                        className="rounded border-(--border) text-(--primary) focus:ring-(--primary) bg-(--bg) w-4 h-4 cursor-pointer"
                        checked={selectedStudents.length > 0 && selectedStudents.length === filteredDues.filter(d => d.status !== "paid").length}
                        onChange={handleSelectAll}
                      />
                    </th>
                    {/* <th className="px-5 py-4 font-semibold text-(--text-muted)">App ID</th> */}
                    <th className="px-5 py-4 font-semibold text-(--text-muted)">Student</th>
                    <th className="px-5 py-4 font-semibold text-(--text-muted)">Paid Amount</th>
                    <th className="px-5 py-4 font-semibold text-(--text-muted)">Due Balance</th>
                    {viewMode === "session" && (
                      <th className="px-5 py-4 font-semibold text-(--text-muted)">Fee Breakup (Monthly &amp; Others)</th>
                    )}
                    {/* <th className="px-5 py-4 font-semibold text-(--text-muted)">Status</th> */}
                    <th className="text-right px-5 py-4 font-semibold text-(--text-muted)">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {filteredDues.map(d => (
                    <tr
                      key={d.studentId}
                      className="hover:bg-(--bg)/50 transition-colors"
                    >
                      <td className="px-5 py-3">
                        <input
                          type="checkbox"
                          className="rounded border-(--border) text-(--primary) focus:ring-(--primary) bg-(--bg) w-4 h-4 cursor-pointer disabled:opacity-50"
                          checked={selectedStudents.includes(d.studentId)}
                          disabled={d.status === "paid"}
                          onChange={() => handleSelect(d.studentId)}
                        />
                      </td>
                      {/* <td className="px-5 py-3 uppercase font-semibold font-mono">{d.appId}</td> */}
                      <td className="px-5 py-3">
                        <div className="uppercase font-semibold font-mono text-(--primary)">{d.appId}</div>
                        <div className="font-semibold capitalize">{d.studentName}</div>
                        <div className="text-xs font-semibold text-(--text-muted)">Roll No: {d.rollNo || 'N/A'}</div>
                      </td>
                      <td className="px-5 py-3 text-(--text-muted) font-medium">
                        <span className={d.paid > 0 ? "font-medium text-(--text)" : ""}>₹ {d.status == 'unassigned' ? '--' : d.paid == 0 ? '--' : d.paid}</span>
                      </td>
                      <td className="px-5 py-3 font-medium">
                        <span className={d.due > 0 ? "text-red-500" : ""}>₹ {d.status == 'unassigned' ? '--' : d.due == 0 ? '--' : d.due}</span>
                      </td>
                      {viewMode === "session" && (
                        <td className="px-5 py-3 whitespace-normal min-w-[280px]">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap gap-1.5">
                              {(d.monthBreakdown || []).map(mb => (
                                <span
                                  key={mb.key}
                                  title={`${mb.label}: Paid ₹${mb.paid} / Total ₹${mb.total}`}
                                  className={`px-2 py-0.5 rounded-sm text-[11px] font-semibold border ${mb.status === "paid"
                                    ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                                    : mb.status === "partial"
                                      ? "bg-amber-500/15 text-amber-700 border-amber-500/30"
                                      : mb.status === "unassigned"
                                        ? "bg-(--bg) text-(--text-muted) border-(--border)"
                                        : "bg-red-500/10 text-red-600 border-red-500/20"
                                    }`}
                                >
                                  {mb.shortLabel}: {mb.status === "paid" ? "Paid" : mb.status === "unassigned" ? "--" : `₹${mb.due}`}
                                </span>
                              ))}
                            </div>
                            {d.otherBreakdown?.length > 0 && (
                              <div className="pt-1.5 border-t border-dashed border-(--border) flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-(--text-muted) mr-0.5">
                                  Other:
                                </span>
                                {d.otherBreakdown.map(ob => (
                                  <span
                                    key={ob.key}
                                    title={`${ob.label}: Paid ₹${ob.paid} / Total ₹${ob.total}`}
                                    className={`px-2 py-0.5 rounded-sm text-[11px] font-semibold border ${ob.status === "paid"
                                      ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                                      : ob.status === "partial"
                                        ? "bg-amber-500/15 text-amber-700 border-amber-500/30"
                                        : "bg-red-500/10 text-red-600 border-red-500/20"
                                      }`}
                                  >
                                    {ob.shortLabel}: {ob.status === "paid" ? "Paid" : `₹${ob.due}`}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                      )}
                      {/* <td className="px-5 py-3">{statusBadge(d.status)}</td> */}
                      <td className="text-right px-5 py-3">
                        {d.status !== "paid" && (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => notifyStudents([d.studentId])}
                              className="btn-outline p-2.5 bg-(--status-m-bg) text-(--status-m-text) border-(--status-m-border) transition-colors tooltip flex items-center gap-1"
                              data-tip="Send App Notification"
                            >
                              <Bell size={16} />
                            </button>
                            <button
                              onClick={() => setWaTargetIds([d.studentId])}
                              className="btn-outline p-2.5 bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 transition-colors tooltip flex items-center gap-1 text-xs font-semibold"
                              data-tip="Send WhatsApp Reminder"
                            >
                              <MessageSquare size={14} /> WA
                            </button>
                            <Link href={`/school/${schoolUser.schoolId}/fees/collect?appId=${encodeURIComponent(d.appId || "")}`} className="btn-primary px-3 py-2.5 text-xs font-semibold flex items-center gap-1">
                              Fee Portal <ArrowRight size={14} />
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      <WhatsAppSendModal
        open={Boolean(waTargetIds?.length)}
        onClose={() => setWaTargetIds(null)}
        branch={branch}
        triggerKey={waIncludeAmount ? "fee_due" : "fee_due_general"}
        title={viewMode === "session" ? "Send All Previous Dues on WhatsApp" : "Send Fee Due on WhatsApp"}
        targetType="student"
        studentIds={waTargetIds || []}
        initialParams={{
          period: activePeriodLabel,
          schoolName: schoolUser?.schoolName || "-",
        }}
        perStudentParams={Object.fromEntries(
          dues
            .filter(d => (waTargetIds || []).includes(d.studentId))
            .map(d => [
              d.studentId,
              {
                amount: d.due,
                period: activePeriodLabel,
              },
            ])
        )}
        extraSection={
          <div className="space-y-2.5">
            <div
              onClick={() => setWaIncludeAmount(v => !v)}
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition ${waIncludeAmount ? "border-emerald-500/40 bg-emerald-500/10" : "border-(--border) bg-(--bg)"}`}
            >
              <div>
                <p className="text-xs font-semibold text-(--text)">Include Pending Amount</p>
                <p className="text-[11px] font-medium text-(--text-muted)">
                  {waIncludeAmount
                    ? viewMode === "session"
                      ? `Sends total unpaid dues (Apr – Current) for Session ${filters.session}`
                      : "Sends exact Rs. due amount"
                    : "Sends a gentle monthly fee reminder without amount"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={waIncludeAmount}
                className={`relative w-9 h-5 p-0 border-0 rounded-full transition-colors shrink-0 ${waIncludeAmount ? "bg-emerald-600" : "bg-gray-300 dark:bg-gray-700"}`}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${waIncludeAmount ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </div>
          </div>
        }
        headerText="Fee Due Reminder"
        sampleText={
          waIncludeAmount
            ? `Dear Parent,\nTuition Fee of *Rs. ${firstDueAmount}* for *${waFirstDue?.studentName || "-"}* (Class ${waClassSection}) for *${activePeriodLabel}* is due at *${schoolUser?.schoolName || "-"}*.\nKindly clear the dues on time to avoid late charges.\nThank You.`
            : `Dear Parent,\nThis is a gentle reminder that the *School Fee* for *${waFirstDue?.studentName || "-"}* (Class ${waClassSection}) for *${activePeriodLabel}* is currently pending at *${schoolUser?.schoolName || "-"}*.\nKindly clear the dues at your earliest convenience.\nThank you.`
        }
      />
    </RequirePermission>
  );
}

function SummaryCard({ label, value, color, isCount }) {
  const getThemeVars = () => {
    switch (color) {
      case "danger":
        return {
          bg: "bg-(--status-o-bg)",
          text: "text-(--status-o-text)",
          border: "border-(--status-o-border)",
          gradient: "from-(--status-o-bg)/50 to-transparent",
          icon: <AlertTriangle size={20} />
        };
      case "accent":
        return {
          bg: "bg-(--status-p-bg)",
          text: "text-(--status-p-text)",
          border: "border-(--status-p-border)",
          gradient: "from-(--status-p-bg)/50 to-transparent",
          icon: <CheckCircle2 size={20} />
        };
      case "warning":
        return {
          bg: "bg-(--status-a-bg)",
          text: "text-(--status-a-text)",
          border: "border-(--status-a-border)",
          gradient: "from-(--status-a-bg)/50 to-transparent",
          icon: <Filter size={20} />
        };
      default:
        return {
          bg: "bg-(--status-l-bg)",
          text: "text-(--status-l-text)",
          border: "border-(--status-l-border)",
          gradient: "from-(--status-l-bg)/50 to-transparent",
          icon: <Wallet size={20} />
        };
    }
  };

  const theme = getThemeVars();

  return (
    <div className={`relative overflow-hidden rounded-lg border ${theme.border} bg-gradient-to-br ${theme.gradient} bg-(--bg-card) px-5 py-4 shadow-sm transition-all hover:shadow-md`}>
      <div className="flex justify-between items-start">
        <div>
          <p className="text-sm font-medium text-(--text-muted)">{label}</p>
          <div>
            <h3 className={`text-2xl font-bold tracking-tight ${theme.text}`}>
              {!isCount && "₹"} {value == 0 ? 0 : value.toString().padStart(2, "0")}
            </h3>
          </div>
        </div>
        <div className={`p-2 rounded-xl ${theme.bg} ${theme.text} ${theme.border} border`}>
          {theme.icon}
        </div>
      </div>
      <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${theme.gradient} opacity-20 blur-3xl rounded-full -mr-16 -mt-16 pointer-events-none`} />
    </div>
  );
}
