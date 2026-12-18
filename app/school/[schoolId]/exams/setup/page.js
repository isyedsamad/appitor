"use client";

import { useState, useEffect, useRef } from "react";
import {
  ClipboardList,
  Search,
  Save,
  CalendarRange,
  MessageSquare,
  Copy,
  MoreVertical,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import RequirePermission from "@/components/school/RequirePermission";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import { db } from "@/lib/firebase";
import { collection, getDocs, query, where, orderBy } from "firebase/firestore";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";
import { formatDate } from "@/lib/dateUtils";
import { hasPermission } from "@/lib/school/permissionUtils";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

export default function ExamSetupPage() {
  const { schoolUser, sessionList, classData, subjectData, setLoading, currentSession } = useSchool();
  const { branch, branchInfo } = useBranch();
  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const canManage = hasPermission(schoolUser, "exam.setup.manage", false, currentPlan);

  const [setups, setSetups] = useState([]);
  const [terms, setTerms] = useState([]);
  const [selectedSession, setSelectedSession] = useState(currentSession || "");
  const [isManualMode, setIsManualMode] = useState(false);

  useEffect(() => {
    if (currentSession) {
      setSelectedSession(currentSession);
    }
  }, [currentSession]);

  useEffect(() => {
    if (schoolUser?.schoolId && branch && selectedSession) {
      fetchTerms(selectedSession);
    }
  }, [schoolUser?.schoolId, branch, selectedSession]);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [searched, setSearched] = useState(false);
  const [bulkRows, setBulkRows] = useState([]);
  const [showWaModal, setShowWaModal] = useState(false);
  const [dateMenu, setDateMenu] = useState(null);
  const [orderSaveStatus, setOrderSaveStatus] = useState("");
  const orderSaveTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (orderSaveTimerRef.current) clearTimeout(orderSaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!dateMenu) return;
    const close = () => setDateMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [dateMenu]);

  const copyMarksToAll = () => {
    const val = bulkRows[0]?.maxMarks;
    if (val === undefined || val === "") {
      toast.info("Enter Max Marks in the first row first");
      return;
    }
    setBulkRows(prev =>
      prev.map(r => (r.markingType === "marks" ? { ...r, maxMarks: val } : r))
    );
  };

  const moveRow = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= bulkRows.length) return;
    const next = [...bulkRows];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setBulkRows(next);
    if (!canManage || setups.length === 0 || !branch || !selectedSession || !selectedTerm || !form.classId || !form.sectionId) {
      return;
    }
    if (orderSaveTimerRef.current) clearTimeout(orderSaveTimerRef.current);
    setOrderSaveStatus("pending");
    const payload = {
      branch,
      session: selectedSession,
      termId: selectedTerm,
      classId: form.classId,
      sectionId: form.sectionId,
      orderList: next.map((r, idx) => ({ subjectId: r.subjectId, order: idx })),
    };
    orderSaveTimerRef.current = setTimeout(async () => {
      setOrderSaveStatus("saving");
      try {
        await secureAxios.patch("/api/school/exams/setup", payload);
        setOrderSaveStatus("saved");
        setTimeout(() => setOrderSaveStatus(prev => (prev === "saved" ? "" : prev)), 2000);
      } catch (err) {
        setOrderSaveStatus("");
        toast.error(err?.response?.data?.message || "Failed to save subject order");
      }
    }, 3000);
  };

  const applyDateStep = (stepDays = 0) => {
    const raw = bulkRows[0]?.examDate;
    if (!raw) {
      toast.info("Select an Exam Date in the first row first");
      return;
    }
    const [y, m, d] = raw.split("-").map(Number);
    if (!y || !m || !d) {
      toast.info("Select a valid Exam Date in the first row first");
      return;
    }
    setBulkRows(prev =>
      prev.map((r, idx) => {
        const dt = new Date(Date.UTC(y, m - 1, d + idx * stepDays));
        return { ...r, examDate: dt.toISOString().slice(0, 10) };
      })
    );
    setDateMenu(null);
  };
  const [form, setForm] = useState({
    classId: "",
    sectionId: ""
  });

  const term = terms.find(t => t.id === selectedTerm);
  const waClassObj = classData?.find(c => c.id === form.classId);
  const waSecObj = waClassObj?.sections?.find(s => s.id === form.sectionId);
  const waClassSection = `${waClassObj?.name || form.classId || ""} ${waSecObj?.name || form.sectionId || ""}`.trim() || "-";
  const waSubjectsText = bulkRows
    .filter(r => r.examDate)
    .slice()
    .sort((a, b) => new Date(a.examDate) - new Date(b.examDate))
    .map(r => {
      const subName = subjectData?.find(s => s.id === r.subjectId)?.name || r.subjectId;
      const dt = new Date(`${r.examDate}T00:00:00`);
      const dateStr = !isNaN(dt.getTime())
        ? dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
        : formatDate(new Date(r.examDate));
      return `${subName} (${dateStr})`;
    })
    .join(" | ") || "-";

  function sortExamRows(rows) {
    return [...rows].sort((a, b) => {
      const oa = typeof a.order === "number" ? a.order : 999;
      const ob = typeof b.order === "number" ? b.order : 999;
      if (oa !== ob) return oa - ob;
      if (a.examDate && b.examDate) {
        const cmp = String(a.examDate).localeCompare(String(b.examDate));
        if (cmp !== 0) return cmp;
      } else if (a.examDate && !b.examDate) {
        return -1;
      } else if (!a.examDate && b.examDate) {
        return 1;
      }
      return 0;
    });
  }

  function mergeSetupWithMapping(mapping, setups) {
    const setupMap = {};
    setups.forEach(s => {
      setupMap[s.subjectId] = s;
    });
    return sortExamRows(
      mapping.map(m => {
        const existing = setupMap[m.subjectId];
        return {
          subjectId: m.subjectId,
          teacherId: m.teacherId,
          markingType: existing?.markingType || "marks",
          maxMarks: existing?.maxMarks || "",
          examDate: existing?.examDate || "",
          order: typeof existing?.order === "number" ? existing.order : 999
        };
      })
    );
  }

  async function fetchTerms(session) {
    if (!session) {
      setTerms([]);
      return;
    }
    setLoading(true);
    const q = query(
      collection(
        db,
        "schools",
        schoolUser.schoolId,
        "branches",
        branch,
        "exams",
        "items",
        "exam_terms"
      ),
      where("session", "==", session),
      orderBy("startDate", "asc")
    );
    const snap = await getDocs(q);
    setTerms(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    setLoading(false);
  }

  async function fetchSetups() {
    if (!selectedSession || !selectedTerm || !form.classId || !form.sectionId) return;
    if (orderSaveTimerRef.current) clearTimeout(orderSaveTimerRef.current);
    setOrderSaveStatus("");
    setLoading(true);
    try {
      const q = query(
        collection(
          db,
          "schools",
          schoolUser.schoolId,
          "branches",
          branch,
          "exams",
          "items",
          "exam_setups"
        ),
        where("session", "==", selectedSession),
        where("termId", "==", selectedTerm),
        where("classId", "==", form.classId),
        where("sectionId", "==", form.sectionId)
      );
      const snap = await getDocs(q);
      const setupsData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setSetups(setupsData);

      const mapQ = query(
        collection(
          db,
          "schools",
          schoolUser.schoolId,
          "branches",
          branch,
          "timetable",
          "items",
          "subjectTeacherMapping"
        ),
        where("classId", "==", form.classId),
        where("sectionId", "==", form.sectionId)
      );
      const mapSnap = await getDocs(mapQ);
      const mapping = mapSnap.docs.map(d => ({
        subjectId: d.data().subjectId,
        teacherId: d.data().teacherId
      }));

      if (mapping.length === 0) {
        setIsManualMode(true);
        const rows = sortExamRows(
          setupsData.map(s => ({
            subjectId: s.subjectId,
            teacherId: s.teacherId || "",
            markingType: s.markingType || "marks",
            maxMarks: s.maxMarks || "",
            examDate: s.examDate || "",
            order: typeof s.order === "number" ? s.order : 999
          }))
        );
        setBulkRows(rows);
      } else {
        setIsManualMode(false);
        const rows = mergeSetupWithMapping(mapping, setupsData);
        setBulkRows(rows);
      }
      setSearched(true);
    } catch (err) {
      toast.error("Failed to load exam setups: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function saveBulkSetup() {
    const { classId, sectionId } = form;
    if (!classId || !sectionId || !selectedTerm || !selectedSession) {
      toast.error("Class, section, session and term are required");
      return;
    }
    const term = terms.find(t => t.id === selectedTerm);
    const waClassObj = classData?.find(c => c.id === form.classId);
    const waSecObj = waClassObj?.sections?.find(s => s.id === form.sectionId);
    const waClassSection = `${waClassObj?.name || form.classId || ""} ${waSecObj?.name || form.sectionId || ""}`.trim() || "-";
    const waStartDate = term?.startDate ? formatDate(new Date(term.startDate)) : "-";
    if (!term) {
      toast.error("Invalid exam term");
      return;
    }
    const validRows = [];
    const invalidSubjects = [];
    bulkRows.forEach((r, idx) => {
      if (r.markingType === "marks" && r.maxMarks !== "" && r.maxMarks !== null && r.maxMarks !== undefined) {
        if (Number(r.maxMarks) <= 0) {
          invalidSubjects.push(r.subjectId);
          return;
        }
      }
      validRows.push({
        subjectId: r.subjectId,
        markingType: r.markingType,
        maxMarks: (r.markingType === "marks" && r.maxMarks) ? Number(r.maxMarks) : null,
        examDate: r.examDate || null,
        order: idx
      });
    });
    if (bulkRows.length === 0) {
      toast.error("Please add at least one subject to configure the setup");
      return;
    }
    if (invalidSubjects.length > 0) {
      toast.error("Some subjects have invalid maximum marks");
      return;
    }
    setLoading(true);
    try {
      await secureAxios.post("/api/school/exams/setup", {
        branch,
        session: selectedSession,
        termId: selectedTerm,
        classId,
        sectionId,
        rows: validRows
      });
      toast.success("Exam setup saved successfully");
      fetchSetups();
    } catch (err) {
      toast.error("Failed: " + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  }

  return (
    <RequirePermission permission="exam.setup.view">
      <div className="space-y-4 bg-(--bg) text-(--text)">
        <div className="flex items-center justify-between">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <ClipboardList size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">Exam Setup</h1>
              <p className="text-xs font-semibold text-(--text-muted)">
                Assign exams to class, section & subject
              </p>
            </div>
          </div>
        </div>
        <div className="grid md:grid-cols-6 gap-2 md:items-end">
          <Select
            label="Session"
            value={selectedSession}
            options={sessionList}
            onChange={v => {
              setSearched(false);
              setSelectedSession(v);
              setSelectedTerm("");
              fetchTerms(v);
            }}
          />
          <Select
            label="Exam Term"
            value={selectedTerm}
            options={terms}
            onChange={v => {
              setSearched(false);
              setSelectedTerm(v)
            }}
          />
          <Select
            label="Class"
            value={form.classId}
            options={classData && classData}
            onChange={v => {
              setSearched(false);
              setForm({ ...form, classId: v, sectionId: "" });
            }}
          />
          <Select
            label="Section"
            value={form.sectionId}
            options={
              classData && classData.find(c => c.id === form.classId)?.sections || []
            }
            onChange={v => {
              setSearched(false);
              setForm({ ...form, sectionId: v });
            }}
          />
          <button onClick={fetchSetups} className="btn-primary flex gap-2">
            <Search size={15} />
            Search
          </button>
        </div>

        {searched && (bulkRows.length > 0 || isManualMode) ? (
          <div className="space-y-4">
            {terms.filter(t => t.id == selectedTerm).map(t =>
              <div key={t.id} className="flex flex-col md:flex-row justify-between md:items-center gap-2 bg-(--bg-card) border border-(--border) p-4 rounded-xl">
                <div>
                  <h3 className="text-md font-semibold text-(--text)">
                    {t.name}
                  </h3>
                  <p className="text-xs text-(--text-muted)">
                    Exam Term: {formatDate(new Date(t.startDate))} &rarr; {formatDate(new Date(t.endDate))}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs px-2.5 py-1 rounded-full font-medium w-fit
                      ${t.resultDeclared === true
                        ? "bg-(--status-p-bg) text-(--status-p-text) border border-(--status-p-border)"
                        : "bg-(--status-l-bg) text-(--status-l-text) border border-(--status-l-border)"
                      }
                    `}
                  >
                    {t.resultDeclared === true ? "Result Declared" : "Result Not Declared"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowWaModal(true)}
                    className="px-5 py-3 rounded-lg text-xs font-semibold bg-emerald-600 text-white border border-emerald-600 hover:bg-emerald-700 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <MessageSquare size={14} /> Notify Schedule (WhatsApp)
                  </button>
                </div>
              </div>
            )}

            {isManualMode && (
              <div className="bg-(--bg-card) border border-(--border) px-5 py-4 rounded-lg space-y-2 shadow-none">
                <h4 className="text-sm font-semibold text-(--text)">
                  Add Subject Manually
                </h4>
                <div className="flex flex-col sm:flex-row gap-3 items-end max-w-md">
                  <div className="flex flex-col gap-0.5 flex-1 w-full">
                    <label className="text-xs text-(--text-muted) font-semibold">Select Subject</label>
                    <select
                      id="manual-subject-select"
                      className="input text-xs h-[38px] font-medium py-1 w-full"
                      defaultValue=""
                    >
                      <option value="" disabled>Choose Subject...</option>
                      {subjectData && subjectData.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={() => {
                      const el = document.getElementById("manual-subject-select");
                      const val = el ? el.value : "";
                      if (!val) {
                        toast.error("Please select a subject to add");
                        return;
                      }
                      if (bulkRows.some(r => r.subjectId === val)) {
                        toast.error("Subject already added to the setup");
                        return;
                      }
                      setBulkRows(prev => [
                        ...prev,
                        {
                          subjectId: val,
                          teacherId: "",
                          markingType: "marks",
                          maxMarks: "",
                          examDate: ""
                        }
                      ]);
                      toast.success("Subject added to setup table");
                    }}
                    className="btn-primary font-medium text-xs h-[38px] px-5 whitespace-nowrap w-full sm:w-auto"
                  >
                    Add Subject
                  </button>
                </div>
              </div>
            )}

            <div className="border border-(--border) bg-(--bg-card) rounded-xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-(--bg) text-(--text-muted)">
                    <tr className="border-b border-(--border)">
                      <th className="px-5 py-3 text-left font-semibold">Subject</th>
                      <th className="px-5 py-3 text-center font-semibold">Marking</th>
                      <th className="px-5 py-3 text-center font-semibold">Max Marks</th>
                      <th className="px-5 py-3 text-center font-semibold">Exam Date (Optional)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {bulkRows.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-5 py-8 text-center text-(--text-muted) font-medium">
                          No subjects added yet. Select a subject above and click "Add Subject" to begin.
                        </td>
                      </tr>
                    )}
                    {bulkRows.map((row, i) => (
                      <tr key={row.subjectId} className="hover:bg-(--bg)/50 transition-colors">
                        <td className="px-5 py-4 font-semibold text-(--text) capitalize">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              {bulkRows.length > 1 && (
                                <div className="inline-flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={i === 0}
                                    onClick={() => moveRow(i, -1)}
                                    title="Move Up"
                                    className="p-1 rounded-md border border-(--border) bg-(--bg) text-(--text-muted) hover:text-(--primary) hover:border-(--primary)/40 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={i === bulkRows.length - 1}
                                    onClick={() => moveRow(i, 1)}
                                    title="Move Down"
                                    className="p-1 rounded-md border border-(--border) bg-(--bg) text-(--text-muted) hover:text-(--primary) hover:border-(--primary)/40 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                                  >
                                    <ArrowDown size={13} />
                                  </button>
                                </div>
                              )}
                              <span>{subjectData.find(s => s.id === row.subjectId)?.name || row.subjectId}</span>
                            </div>
                            {isManualMode && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBulkRows(prev => prev.filter((_, idx) => idx !== i));
                                }}
                                className="text-red-500 hover:text-red-700 font-medium text-xs transition-colors"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-center">
                          <select
                            className="input mx-auto max-w-[150px]"
                            value={row.markingType}
                            onChange={e => {
                              const v = e.target.value;
                              setBulkRows(r =>
                                r.map((x, idx) =>
                                  idx === i
                                    ? { ...x, markingType: v, maxMarks: "" }
                                    : x
                                )
                              );
                            }}
                          >
                            <option value="marks">Marks</option>
                            <option value="grades">Grades</option>
                          </select>
                        </td>
                        <td className="px-5 py-3 text-center">
                          {row.markingType === "marks" ? (
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <input
                                type="number"
                                className="input w-[110px] text-center"
                                placeholder="100"
                                value={row.maxMarks}
                                onChange={e => {
                                  const v = e.target.value;
                                  setBulkRows(r =>
                                    r.map((x, idx) =>
                                      idx === i ? { ...x, maxMarks: v } : x
                                    )
                                  );
                                }}
                              />
                              {i === 0 && bulkRows.length > 1 && (
                                <button
                                  type="button"
                                  title="Copy Value to All"
                                  onClick={copyMarksToAll}
                                  className="h-9 w-9 shrink-0 rounded-lg bg-(--primary-soft) text-(--primary) hover:bg-(--primary)/15 flex items-center justify-center transition cursor-pointer"
                                >
                                  <Copy size={14} />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-(--text-muted) font-semibold">&mdash;</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-center">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <input
                              type="date"
                              className="input w-[155px] text-center"
                              value={row.examDate || ""}
                              onChange={e => {
                                const v = e.target.value;
                                setBulkRows(r =>
                                  r.map((x, idx) =>
                                    idx === i ? { ...x, examDate: v } : x
                                  )
                                );
                              }}
                            />
                            {i === 0 && bulkRows.length > 1 && (
                              <button
                                type="button"
                                title="Fill Exam Date options"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (dateMenu) {
                                    setDateMenu(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setDateMenu({ top: rect.bottom + 6, left: rect.left });
                                }}
                                className={`h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition cursor-pointer ${
                                  dateMenu
                                    ? "bg-(--primary) text-white"
                                    : "bg-(--primary-soft) text-(--primary) hover:bg-(--primary)/15"
                                }`}
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {canManage && (
              <div className="flex items-center justify-end gap-3 pt-2">
                {orderSaveStatus && (
                  <span className={`text-xs font-semibold ${orderSaveStatus === "saved" ? "text-emerald-600" : "text-(--text-muted)"}`}>
                    {orderSaveStatus === "pending"
                      ? "Saving order in 3s..."
                      : orderSaveStatus === "saving"
                        ? "Saving order..."
                        : "Order saved"}
                  </span>
                )}
                <button
                  onClick={saveBulkSetup}
                  className="btn-primary flex items-center gap-2 h-[42px] px-6 shadow-md shadow-orange-500/10"
                >
                  <Save size={16} />
                  Save Exam Setup
                </button>
              </div>
            )}
          </div>
        ) : searched ? (
          <div className="p-10 text-center border border-(--border) rounded-2xl bg-(--bg-card) shadow-none">
            <div className="w-16 h-16 bg-(--bg-soft) rounded-full flex items-center justify-center mx-auto mb-4">
              <ClipboardList size={32} className="opacity-50" />
            </div>
            <h3 className="text-base font-bold text-(--text)">No Subjects Mapped</h3>
            <p className="text-xs text-(--text-muted) font-medium">Please check the subject-teacher mappings for this class section</p>
          </div>
        ) : (
          <div className="p-10 text-center border border-(--border) rounded-2xl bg-(--bg-card) shadow-none">
            <div className="w-16 h-16 bg-(--primary-soft) rounded-full flex items-center justify-center mx-auto mb-4 text-(--primary)">
              <ClipboardList size={32} />
            </div>
            <h3 className="text-base font-bold text-(--text)">Search and Manage Exam Schedules</h3>
            <p className="text-xs text-(--text-muted) font-medium">Select session, exam term, class, and section to view or configure subject exam schedules</p>
          </div>
        )}
      </div>
      <WhatsAppSendModal
        open={showWaModal}
        onClose={() => setShowWaModal(false)}
        branch={branch}
        triggerKey="exam_timetable"
        title="Notify Exam Timetable on WhatsApp"
        targetType="class"
        classId={form.classId}
        sectionId={form.sectionId}
        initialParams={{
          examName: term?.name || "-",
          subjects: waSubjectsText,
          schoolName: schoolUser?.schoolName || "-",
        }}
        headerText="Exam Timetable"
        sampleText={`The *${term?.name || "-"}* timetable for *Student* (Class ${waClassSection}) is out:\n*${waSubjectsText}*.\nPlease ensure your ward prepares accordingly.\n*${schoolUser?.schoolName || "-"}*\nThank you.`}
      />
      {dateMenu && (
        <div
          onClick={e => e.stopPropagation()}
          style={{ top: dateMenu.top, left: dateMenu.left }}
          className="fixed z-50 w-44 rounded-xl bg-(--bg-card) border border-(--border) shadow-lg py-1.5 text-left"
        >
          <button
            type="button"
            onClick={() => applyDateStep(0)}
            className="w-full px-3 py-2 text-xs font-medium text-(--text) hover:bg-(--primary-soft) hover:text-(--primary) flex items-center justify-between transition cursor-pointer"
          >
            <span>Copy Value to All</span>
            <Copy size={12} />
          </button>
          {[1, 2, 3].map(days => (
            <button
              key={days}
              type="button"
              onClick={() => applyDateStep(days)}
              className="w-full px-3 py-2 text-xs font-medium text-(--text) hover:bg-(--primary-soft) hover:text-(--primary) flex items-center justify-between transition cursor-pointer"
            >
              <span>Value + {String(days).padStart(2, "0")} {days === 1 ? "day" : "days"}</span>
              <span className="text-[10px] font-semibold text-(--text-muted)">+{days}d/row</span>
            </button>
          ))}
        </div>
      )}
    </RequirePermission>
  );
}

function Input({ label, value, onChange, type = "text", placeholder = '' }) {
  return (
    <div>
      <label className="text-sm font-medium text-(--text-muted)">{label}</label>
      <input
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="input"
      />
    </div>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <div>
      <label className="text-sm font-medium text-(--text-muted)">{label}</label>
      <select
        className="input"
        value={value}
        onChange={e => onChange(e.target.value)}
      >
        <option value="">Select</option>
        {options && options.map(o => (
          <option key={o.id} value={o.id}>
            {o.name || o.id}
          </option>
        ))}
      </select>
    </div>
  );
}
