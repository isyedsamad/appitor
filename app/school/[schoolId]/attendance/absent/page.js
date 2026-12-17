"use client";

import { useEffect, useRef, useState } from "react";
import { UserX, UserCheck, Search, MessageSquare } from "lucide-react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { formatInputDate } from "@/lib/dateUtils";
import { toast } from "react-toastify";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

export default function AbsenteeAlertsPage() {
  const { schoolUser, classData, currentSession, setLoading } = useSchool();
  const { branch } = useBranch();
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [absentStudents, setAbsentStudents] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [waTargetIds, setWaTargetIds] = useState(null);
  const [searched, setSearched] = useState(false);
  const didAutoLoadRef = useRef(false);

  const resetResults = () => {
    setAbsentStudents([]);
    setSelectedIds([]);
    setSearched(false);
  };

  useEffect(() => {
    if (!didAutoLoadRef.current && branch && schoolUser && currentSession && date) {
      didAutoLoadRef.current = true;
      loadAbsentStudents();
    }
  }, [branch, schoolUser, currentSession, date]);

  const getClassName = id => (id ? (classData?.find(c => c.id === id)?.name || id) : "");
  const getSectionName = (cid, sid) => (cid && sid ? (classData?.find(c => c.id === cid)?.sections?.find(s => s.id === sid)?.name || sid) : "");

  const loadAbsentStudents = async () => {
    if (!branch || !schoolUser || !date) return;
    setLoading(true);
    setAbsentStudents([]);
    setSelectedIds([]);
    setSearched(false);
    try {
      const formattedDate = formatInputDate(date);
      const attDocs = [];
      const attCol = collection(db, "schools", schoolUser.schoolId, "branches", branch, "attendance");

      if (classId && sectionId) {
        const docId = `student_${formattedDate}_${classId}_${sectionId}`;
        const snap = await getDoc(doc(attCol, docId));
        if (snap.exists()) {
          attDocs.push({
            ...snap.data(),
            classId: snap.data().classId || classId,
            sectionId: snap.data().sectionId || sectionId,
          });
        }
      } else if (classId) {
        const sections = classData?.find(c => c.id === classId)?.sections || [];
        const snaps = await Promise.all(
          sections.map(sec => getDoc(doc(attCol, `student_${formattedDate}_${classId}_${sec.id}`)))
        );
        snaps.forEach((snap, idx) => {
          if (snap.exists()) {
            const data = snap.data();
            attDocs.push({
              ...data,
              classId: data.classId || classId,
              sectionId: data.sectionId || sections[idx].id,
            });
          }
        });
      } else {
        const q = query(attCol, where("date", "==", formattedDate));
        const snap = await getDocs(q);
        snap.forEach(d => {
          if (d.id.startsWith("student_")) {
            const parts = d.id.split("_");
            const data = d.data();
            attDocs.push({
              ...data,
              classId: data.classId || parts[2] || "",
              sectionId: data.sectionId || parts[3] || "",
            });
          }
        });
      }

      const list = [];
      await Promise.all(
        attDocs.map(async att => {
          const records = att.records || {};
          const absentUids = Object.entries(records)
            .filter(([_, status]) => status === "A")
            .map(([uid]) => uid);
          if (absentUids.length === 0) return;

          const rosterRef = doc(
            db,
            "schools",
            schoolUser.schoolId,
            "branches",
            branch,
            "meta",
            `${att.classId}_${att.sectionId}_${currentSession}`
          );
          const rosterSnap = await getDoc(rosterRef);
          const rosterStudents = rosterSnap.exists() ? (rosterSnap.data().students || []) : [];

          const missingUids = absentUids.filter(uid => !rosterStudents.some(s => s.uid === uid));
          const fallbackMap = {};
          if (missingUids.length > 0) {
            const studentsCol = collection(db, "schools", schoolUser.schoolId, "branches", branch, "students");
            for (let i = 0; i < missingUids.length; i += 10) {
              const sSnap = await getDocs(query(studentsCol, where("__name__", "in", missingUids.slice(i, i + 10))));
              sSnap.forEach(d => {
                fallbackMap[d.id] = d.data();
              });
            }
          }

          absentUids.forEach(uid => {
            const st = rosterStudents.find(s => s.uid === uid) || fallbackMap[uid];
            list.push({
              uid,
              appId: st?.appId || "-",
              name: st?.name || "Student",
              rollNo: st?.rollNo || "-",
              classId: att.classId || st?.className || "",
              sectionId: att.sectionId || st?.section || "",
            });
          });
        })
      );

      list.sort((a, b) => String(a.classId).localeCompare(String(b.classId)) || (parseInt(a.rollNo) || 999) - (parseInt(b.rollNo) || 999));
      setAbsentStudents(list);
      setSearched(true);
      if (list.length === 0) toast.info("No absent students found for this date/filter.");
    } catch (err) {
      toast.error("Failed to load absent students");
    } finally {
      setLoading(false);
    }
  };

  const toggleSelect = (uid) => {
    setSelectedIds(prev => prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid]);
  };

  const toggleAll = (checked) => {
    setSelectedIds(checked ? absentStudents.map(s => s.uid) : []);
  };

  const formattedDate = formatInputDate(date);
  const dayName = date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long" }) : "";
  const previewStudent = waTargetIds?.length ? absentStudents.find(s => s.uid === waTargetIds[0]) : null;
  const previewName = previewStudent?.name || "-";
  const previewClass = previewStudent
    ? (`${getClassName(previewStudent.classId)} ${getSectionName(previewStudent.classId, previewStudent.sectionId)}`.trim() || "-")
    : (classId ? (getClassName(classId) || "-") : "-");

  return (
    <RequirePermission permission="attendance.student.view">
      <div className="max-w-7xl mx-auto space-y-5 pb-8">
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-xl border border-(--danger)/20 bg-(--danger)/10 text-(--danger)">
            <UserX size={20} />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-(--text)">Absentee WhatsApp Alerts</h1>
            <p className="text-xs text-(--text-muted)">
              View all students marked absent and notify their parents on WhatsApp in one click
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 max-w-4xl gap-3 items-end">
          <div className="space-y-1">
            <label className="text-xs font-medium text-(--text-muted)">Date</label>
            <input
              type="date"
              className="input w-full h-10"
              value={date}
              onChange={e => {
                setDate(e.target.value);
                resetResults();
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-(--text-muted)">Class (Optional)</label>
            <select
              className="input w-full h-10"
              value={classId}
              onChange={e => {
                setClassId(e.target.value);
                setSectionId("");
                resetResults();
              }}
            >
              <option value="">All Classes</option>
              {classData?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-(--text-muted)">Section (Optional)</label>
            <select
              className="input w-full h-10"
              value={sectionId}
              disabled={!classId}
              onChange={e => {
                setSectionId(e.target.value);
                resetResults();
              }}
            >
              <option value="">All Sections</option>
              {classData?.find(c => c.id === classId)?.sections?.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <button onClick={loadAbsentStudents} className="btn-primary h-10 flex items-center justify-center gap-2">
            <Search size={15} /> Load Absentees
          </button>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-(--bg-card) border border-emerald-500/25 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-600/20">
                <MessageSquare size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-(--text)">Absentee WhatsApp Alert</p>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700">
                    {selectedIds.length} Selected
                  </span>
                </div>
                <p className="text-xs font-medium text-(--text-muted)">
                  Notify parents of {selectedIds.length} selected absent student{selectedIds.length > 1 ? "s" : ""} for {formattedDate} in one click
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWaTargetIds(selectedIds)}
              className="px-5 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 shadow-sm shadow-emerald-600/20 transition cursor-pointer"
            >
              <MessageSquare size={14} /> Send WhatsApp Alert ({selectedIds.length})
            </button>
          </div>
        )}

        <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-(--bg) border-b border-(--border)">
                <tr>
                  <th className="px-4 py-3 w-10 text-left">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-(--primary) cursor-pointer"
                      disabled={!searched || absentStudents.length === 0}
                      checked={absentStudents.length > 0 && selectedIds.length === absentStudents.length}
                      onChange={e => toggleAll(e.target.checked)}
                    />
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-(--text-muted)">App ID</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-(--text-muted)">Student</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-(--text-muted)">Class &amp; Section</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-(--text-muted)">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {!searched ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12">
                      <div className="flex flex-col items-center justify-center text-center">
                        <div className="w-14 h-14 rounded-2xl bg-(--bg) border border-(--border) flex items-center justify-center text-(--text-muted) mb-3">
                          <Search size={24} />
                        </div>
                        <h3 className="text-base font-semibold text-(--text)">Load Absentee List</h3>
                        <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-sm">
                          Select a date and optional class or section, then click <span className="font-semibold text-(--text)">Load Absentees</span> to view absent students.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : absentStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12">
                      <div className="flex flex-col items-center justify-center text-center">
                        <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 mb-3">
                          <UserCheck size={24} />
                        </div>
                        <h3 className="text-base font-semibold text-(--text)">No Absentees Found</h3>
                        <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-sm">
                          No absent students were recorded for {formattedDate}.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : absentStudents.map(s => (
                  <tr key={s.uid} className="hover:bg-(--bg)/50">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-(--primary) cursor-pointer"
                        checked={selectedIds.includes(s.uid)}
                        onChange={() => toggleSelect(s.uid)}
                      />
                    </td>
                    <td className="px-4 py-3 font-semibold font-mono text-(--primary) uppercase">{s.appId}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium capitalize text-(--text)">{s.name}</div>
                      <div className="text-xs text-(--text-muted) font-medium">Roll: {s.rollNo}</div>
                    </td>
                    <td className="px-4 py-3 text-(--text-muted) font-semibold">
                      {getClassName(s.classId)} - {getSectionName(s.classId, s.sectionId)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setWaTargetIds([s.uid])}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-700 border border-emerald-500/20 hover:bg-emerald-600 hover:text-white text-xs font-semibold transition cursor-pointer"
                      >
                        <MessageSquare size={14} /> Send WhatsApp
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <WhatsAppSendModal
        open={Boolean(waTargetIds?.length)}
        onClose={() => setWaTargetIds(null)}
        branch={branch}
        triggerKey="absent_alert"
        title="Send Absentee WhatsApp Alert"
        targetType="student"
        studentIds={waTargetIds || []}
        initialParams={{
          date: formattedDate,
          day: dayName,
          schoolName: schoolUser?.schoolName || "School",
        }}
        sampleText={`Dear Parent,\nYour ward *${previewName}* (Class ${previewClass}) has been marked *ABSENT* today, *${formattedDate}, ${dayName}*, at *${schoolUser?.schoolName || "School"}*.\nPlease contact the school office for any queries.`}
      />
    </RequirePermission>
  );
}
