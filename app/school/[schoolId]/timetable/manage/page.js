"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Save, Search, Plus, Trash2, CheckCircle2, PlusCircle, Layers, BookOpen, User2, AlertTriangle, Book } from "lucide-react";
import RequirePermission from "@/components/school/RequirePermission";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import { db } from "@/lib/firebase";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";
import Loading from "@/components/ui/Loading";
import { canManage } from "@/lib/school/permissionUtils";

export default function EditTimetablePage() {
  const { schoolUser, classData, setLoading, employeeData, subjectData } = useSchool();
  const { branch, branchInfo } = useBranch();
  const [teacherTimetables, setTeacherTimetables] = useState({});
  const [conflict, setConflict] = useState(null);
  const [keepBothList, setKeepBothList] = useState([]);

  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [sections, setSections] = useState([]);
  const [searched, setSearched] = useState(false);
  const [settings, setSettings] = useState(null);
  const [timetable, setTimetable] = useState({});
  const [mappings, setMappings] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [sidebar, setSidebar] = useState(null);
  const [DAYS, setDAYS] = useState([]);
  // const [GRID_COLS, setGRID_COLS] = useState('');
  useEffect(() => {
    if (settings) setDAYS(settings.workingDays);
  }, [settings])
  // useEffect(() => {
  //   if(settings) {
  //     setGRID_COLS(`grid-cols-[70px_repeat(${DAYS.length},minmax(140px,1fr))]`);
  //   }
  // }, [DAYS])
  const getSectionName = (cid, sid) => classData?.find(c => c.id === cid)?.sections.find(s => s.id == sid)?.name;
  const PERIODS = useMemo(
    () =>
      Array.from(
        { length: settings?.totalPeriods || 0 },
        (_, i) => i + 1
      ),
    [settings]
  );
  const BREAKS = settings?.breaks || [];
  const normalizeTimetable = (raw) => {
    const normalized = {};
    for (const day of Object.keys(raw || {})) {
      const daySlots = raw[day];
      const slotsArray = Array.isArray(daySlots)
        ? daySlots
        : Object.values(daySlots || {});
      normalized[day] = slotsArray.map(slot => ({
        period: Number(slot.period),
        entries: Array.isArray(slot.entries)
          ? slot.entries
          : Object.values(slot.entries || {}),
      }));
    }
    return normalized;
  };
  const findTeacherConflict = (teacherId, day, period) => {
    const slots = teacherTimetables[teacherId] || [];
    return slots.find(
      s => s.day === day && s.period === period &&
        !(s.classId === classId && s.sectionId === sectionId)
    );
  };
  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        const ref = doc(
          db,
          "schools",
          schoolUser.schoolId,
          "branches",
          branch,
          "timetable",
          "items",
          "timetableSettings",
          "global"
        );
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          toast.error("Timetable settings not found");
          return;
        }
        setSettings(snap.data());
      } catch (err) {
        console.error(err);
        toast.error("Failed to load timetable settings");
      } finally {
        setLoading(false);
      }
    };
    if (schoolUser?.schoolId && branch) {
      loadSettings();
    }
  }, [schoolUser?.schoolId, branch]);

  const fetchTeacherTimetable = async (tid) => {
    if (teacherTimetables[tid]) return teacherTimetables[tid];
    try {
      setLoading(true);
      const ref = doc(db, "schools", schoolUser.schoolId, "branches", branch, "timetable", "items", "teachers", tid);
      const snap = await getDoc(ref);
      const slots = snap.exists() ? snap.data().slots || [] : [];
      setTeacherTimetables(prev => ({ ...prev, [tid]: slots }));
      return slots;
    } catch {
      toast.error("Failed to check teacher availability");
      return null;
    } finally {
      setLoading(false);
    }
  };

  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const editable = canManage(schoolUser, "timetable.edit.manage", currentPlan);

  useEffect(() => {
    if (employeeData) setTeachers(employeeData);
    if (subjectData) setSubjects(subjectData);
  }, [employeeData, subjectData])

  useEffect(() => {
    setKeepBothList([]);
  }, [classId, sectionId]);

  const loadData = async () => {
    if (classId == '' || sectionId == '') {
      toast.error('Select Class and Section!');
      return;
    }
    setKeepBothList([]);
    setLoading(true);
    try {
      const base = ["schools", schoolUser.schoolId, "branches", branch];
      const [
        timetableSnap,
        mappingSnap,
      ] = await Promise.all([
        getDoc(
          doc(
            db,
            ...base,
            "timetable",
            "items",
            "classes",
            `${classId}_${sectionId}`
          )
        ),
        getDocs(
          query(
            collection(
              db,
              ...base,
              "timetable",
              "items",
              "subjectTeacherMapping"
            ),
            where("classId", "==", classId),
            where("sectionId", "==", sectionId)
          )
        ),
      ]);
      setTimetable(
        timetableSnap.exists()
          ? normalizeTimetable(timetableSnap.data().days)
          : Object.fromEntries((settings?.workingDays || []).map((d) => [d, []]))
      );
      setMappings(mappingSnap.docs.map((d) => d.data()));
      setSearched(true);
    } catch {
      toast.error("Failed to load timetable");
    } finally {
      setLoading(false);
    }
  };

  const canAssign = (day, period, teacherId) => {
    return !timetable[day]?.some(
      (p) =>
        p.period === period &&
        p.entries?.some((e) => e.teacherId === teacherId)
    );
  };

  // const applySingleMapping = (mapping) => {
  //   const { subjectId, teacherId, periodsPerWeek } = mapping;
  //   const used = getUsageCount(subjectId, teacherId);
  //   if (used >= periodsPerWeek) {
  //     toast.error("Weekly limit reached");
  //     return;
  //   }
  //   if (!sidebar.allDays) {
  //     const { day, period } = sidebar;
  //     const otherClassConflict = findTeacherConflict(teacherId, day, period);
  //     if (otherClassConflict) {
  //       setConflict({
  //         teacherId,
  //         subjectId,
  //         day,
  //         period,
  //         from: {
  //           classId: otherClassConflict.classId,
  //           sectionId: otherClassConflict.sectionId,
  //         },
  //       });
  //       return;
  //     }
  //     if (!canAssign(day, period, teacherId)) {
  //       toast.error("Teacher already busy in this slot");
  //       return;
  //     }
  //   }
  //   setTimetable(prev => {
  //     const copy = structuredClone(prev);
  //     if (sidebar.allDays) {
  //       DAYS.forEach(day => {
  //         if (!canAssign(day, sidebar.period, teacherId)) return;
  //         const slot = copy[day].find(p => p.period === sidebar.period);
  //         if (slot) {
  //           slot.entries.push({ subjectId, teacherId });
  //         } else {
  //           copy[day].push({
  //             period: sidebar.period,
  //             entries: [{ subjectId, teacherId }],
  //           });
  //         }
  //       });
  //     } else {
  //       const { day, period } = sidebar;
  //       const slot = copy[day].find(p => p.period === period);
  //       if (slot) {
  //         slot.entries.push({ subjectId, teacherId });
  //       } else {
  //         copy[day].push({
  //           period,
  //           entries: [{ subjectId, teacherId }],
  //         });
  //       }
  //     }
  //     return copy;
  //   });
  //   setSidebar(null);
  // };

  // const applySingleMapping = (mapping) => {
  //   const { subjectId, teacherId, periodsPerWeek } = mapping;
  //   const used = getUsageCount(subjectId, teacherId);
  //   if (used >= periodsPerWeek) {
  //     toast.error("Weekly limit reached");
  //     return;
  //   }
  //   if (sidebar.allDays) {
  //     for (const d of DAYS) {
  //       const conflict = findTeacherConflict(teacherId, d, sidebar.period);
  //       if (conflict) {
  //         setConflict({
  //           teacherId,
  //           subjectId,
  //           day: d,
  //           period: sidebar.period,
  //           from: {
  //             classId: conflict.classId,
  //             sectionId: conflict.sectionId,
  //           },
  //           allDays: true,
  //         });
  //         return;
  //       }
  //     }
  //   } else {
  //     const { day, period } = sidebar;
  //     const conflict = findTeacherConflict(teacherId, day, period);
  //     if (conflict) {
  //       setConflict({
  //         teacherId,
  //         subjectId,
  //         day,
  //         period,
  //         from: {
  //           classId: conflict.classId,
  //           sectionId: conflict.sectionId,
  //         },
  //       });
  //       return;
  //     }
  //   }
  //   setTimetable(prev => {
  //     const copy = structuredClone(prev);
  //     if (sidebar.allDays) {
  //       DAYS.forEach(day => {
  //         const slot = copy[day].find(p => p.period === sidebar.period);
  //         if (slot) {
  //           slot.entries.push({ subjectId, teacherId });
  //         } else {
  //           copy[day].push({
  //             period: sidebar.period,
  //             entries: [{ subjectId, teacherId }],
  //           });
  //         }
  //       });
  //     } else {
  //       const { day, period } = sidebar;
  //       const slot = copy[day].find(p => p.period === period);
  //       if (slot) {
  //         slot.entries.push({ subjectId, teacherId });
  //       } else {
  //         copy[day].push({
  //           period,
  //           entries: [{ subjectId, teacherId }],
  //         });
  //       }
  //     }
  //     return copy;
  //   });
  //   setSidebar(null);
  // };

  const applySingleMapping = async (mapping) => {
    const { subjectId, teacherId } = mapping;

    const slots = await fetchTeacherTimetable(teacherId);
    if (!slots) return;

    if (sidebar.allDays) {
      const conflicts = [];
      for (const d of DAYS) {
        const c = slots.find(s => s.day === d && s.period === sidebar.period && !(s.classId === classId && s.sectionId === sectionId));
        if (c) conflicts.push({ day: d, classId: c.classId, sectionId: c.sectionId, subjectId: c.subjectId });
      }
      if (conflicts.length > 0) {
        setConflict({ teacherId, subjectId, period: sidebar.period, allDays: true, conflicts });
        return;
      }
    } else {
      const { day, period } = sidebar;
      const c = slots.find(s => s.day === day && s.period === period && !(s.classId === classId && s.sectionId === sectionId));
      if (c) {
        setConflict({ teacherId, subjectId, day, period, from: { classId: c.classId, sectionId: c.sectionId, subjectId: c.subjectId }, allDays: false });
        return;
      }
    }
    setTimetable(prev => {
      const copy = structuredClone(prev);
      if (sidebar.allDays) {
        DAYS.forEach(d => {
          const slot = copy[d].find(p => p.period === sidebar.period);
          if (slot) slot.entries.push({ subjectId, teacherId });
          else copy[d].push({ period: sidebar.period, entries: [{ subjectId, teacherId }] });
        });
      } else {
        const { day, period } = sidebar;
        const slot = copy[day].find(p => p.period === period);
        if (slot) slot.entries.push({ subjectId, teacherId });
        else copy[day].push({ period, entries: [{ subjectId, teacherId }] });
      }
      return copy;
    });
    setSidebar(null);
  };

  // const forceAssign = ({ teacherId, subjectId, day, period }) => {
  //   setTimetable(prev => {
  //     const copy = structuredClone(prev);
  //     const slot = copy[day].find(p => p.period === period);
  //     if (slot) {
  //       slot.entries.push({ subjectId, teacherId });
  //     } else {
  //       copy[day].push({
  //         period,
  //         entries: [{ subjectId, teacherId }],
  //       });
  //     }
  //     return copy;
  //   });
  //   setTeacherTimetables(prev => {
  //     if (!prev[teacherId]) return prev;

  //     return {
  //       ...prev,
  //       [teacherId]: prev[teacherId].filter(
  //         s => !(s.day === day && s.period === period)
  //       ),
  //     };
  //   });
  //   setTeacherTimetables(prev => ({
  //     ...prev,
  //     [teacherId]: [
  //       ...(prev[teacherId] || []),
  //       {
  //         classId,
  //         sectionId,
  //         subjectId,
  //         day,
  //         period,
  //       },
  //     ],
  //   }));
  //   setSidebar(null);
  //   setConflict(null);
  // };

  const forceAssign = ({ teacherId, subjectId, day, period, allDays }) => {
    const daysToApply = allDays ? DAYS : [day];
    setTimetable(prev => {
      const copy = structuredClone(prev);
      daysToApply.forEach(d => {
        copy[d] = copy[d].map(p =>
          p.period === period
            ? { ...p, entries: p.entries.filter(e => e.teacherId !== teacherId) }
            : p
        );
        const slot = copy[d].find(p => p.period === period);
        if (slot) {
          slot.entries.push({ subjectId, teacherId });
        } else {
          copy[d].push({
            period,
            entries: [{ subjectId, teacherId }],
          });
        }
      });
      return copy;
    });
    setTeacherTimetables(prev => ({
      ...prev,
      [teacherId]: [
        ...(prev[teacherId] || []).filter(
          s => !(s.period === period && daysToApply.includes(s.day))
        ),
        ...daysToApply.map(d => ({
          classId,
          sectionId,
          subjectId,
          day: d,
          period,
        })),
      ],
    }));
    setKeepBothList(prev =>
      prev.filter(
        k => !(k.teacherId === teacherId && k.period === period && daysToApply.includes(k.day))
      )
    );
    setSidebar(null);
    setConflict(null);
  };

  const keepBothAssign = ({ teacherId, subjectId, day, period, allDays }) => {
    const daysToApply = allDays ? DAYS : [day];
    setTimetable(prev => {
      const copy = structuredClone(prev);
      daysToApply.forEach(d => {
        const slot = copy[d].find(p => p.period === period);
        if (slot) {
          if (!slot.entries.some(e => e.teacherId === teacherId)) {
            slot.entries.push({ subjectId, teacherId });
          }
        } else {
          copy[d].push({
            period,
            entries: [{ subjectId, teacherId }],
          });
        }
      });
      return copy;
    });
    setTeacherTimetables(prev => {
      const existing = prev[teacherId] || [];
      const newSlots = [...existing];
      daysToApply.forEach(d => {
        const alreadyExists = newSlots.some(
          s => s.day === d && s.period === period && s.classId === classId && s.sectionId === sectionId
        );
        if (!alreadyExists) {
          newSlots.push({
            classId,
            sectionId,
            subjectId,
            day: d,
            period,
          });
        }
      });
      return {
        ...prev,
        [teacherId]: newSlots,
      };
    });
    setKeepBothList(prev => {
      const copy = [...prev];
      daysToApply.forEach(d => {
        const exists = copy.some(
          k => k.teacherId === teacherId && k.day === d && k.period === period
        );
        if (!exists) {
          copy.push({ teacherId, day: d, period });
        }
      });
      return copy;
    });
    setSidebar(null);
    setConflict(null);
  };

  const removeEntry = (day, period, index) => {
    let removedTeacherId = null;
    setTimetable((prev) => {
      const copy = structuredClone(prev);
      const slot = copy[day]?.find((p) => p.period === period);
      if (slot && slot.entries[index]) {
        removedTeacherId = slot.entries[index].teacherId;
        slot.entries.splice(index, 1);
      }
      return copy;
    });
    if (removedTeacherId) {
      setTeacherTimetables(prev => {
        if (!prev[removedTeacherId]) return prev;
        return {
          ...prev,
          [removedTeacherId]: prev[removedTeacherId].filter(
            s => !(s.day === day && s.period === period && s.classId === classId && s.sectionId === sectionId)
          )
        };
      });
      setKeepBothList(prev =>
        prev.filter(
          k => !(k.teacherId === removedTeacherId && k.day === day && k.period === period)
        )
      );
    }
  };
  const saveTimetable = async () => {
    try {
      setLoading(true);
      await secureAxios.post("/api/school/timetable/save", {
        branch,
        classId,
        sectionId,
        days: timetable,
        keepBoth: keepBothList,
      });
      toast.success("Timetable saved successfully");
    } catch (err) {
      const errMsg = err.response?.data?.message;
      const conflictTeacher = err.response?.data?.teacherId
        ? teachers.find(t => t.uid === err.response.data.teacherId)?.name
        : null;
      toast.error(
        conflictTeacher
          ? `${errMsg} (Conflict: ${conflictTeacher})`
          : (errMsg || "Save failed")
      );
    } finally {
      setLoading(false);
    }
  };

  const getRemoveButtonText = () => {
    if (!conflict) {
      return "Remove";
    }
    if (!conflict.allDays) {
      const cName = classData?.find(c => c.id === conflict.from?.classId)?.name || "";
      const sName = getSectionName(conflict.from?.classId, conflict.from?.sectionId) || "";
      return `Remove from ${cName} ${sName}`.trim();
    }
    const unique = [];
    (conflict.conflicts || []).forEach(c => {
      const key = `${c.classId}_${c.sectionId}`;
      if (!unique.some(u => `${u.classId}_${u.sectionId}` === key)) {
        unique.push(c);
      }
    });
    const names = unique.map(c => {
      const cName = classData?.find(x => x.id === c.classId)?.name || "";
      const sName = getSectionName(c.classId, c.sectionId) || "";
      return `${cName} ${sName}`.trim();
    }).filter(Boolean);
    return names.length > 0 ? `Remove from ${names.join(", ")}` : "Remove from class-section";
  };

  const classObj = classData && classData.find((c) => c.id === classId);

  return (
    <RequirePermission permission="timetable.edit.view">
      <div className="space-y-5">
        <div className="flex flex-col gap-5 md:flex-row justify-between items-center">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <CalendarClock size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">
                Edit Timetable
              </h1>
              <p className="text-xs font-semibold text-(--text-muted)">
                Optimize class schedules with ease
              </p>
            </div>
          </div>
          {searched && editable && (
            <button className="btn-primary gap-2" onClick={saveTimetable}>
              <Save size={16} /> Save Changes
            </button>
          )}
        </div>
        <div className="grid md:grid-cols-5 items-end gap-3">
          <div className="flex flex-col">
            <p className="text-sm text-(--text-muted) font-medium">Class</p>
            <select
              className="input"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setSectionId("");
                setSearched(false);
              }}
            >
              <option value="">Select Class</option>
              {classData && classData.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col">
            <p className="text-sm text-(--text-muted) font-medium">Section</p>
            <select
              value={sectionId}
              className="input"
              onChange={(e) => {
                setSearched(false);
                setSectionId(e.target.value)
              }}
            >
              <option value="">Select Section</option>
              {classObj && classObj.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn-primary gap-2" onClick={() => loadData()}>
            <Search size={16} />Search
          </button>
        </div>

        {!searched && (
          <div className="p-10 text-center border border-(--border) rounded-2xl bg-(--bg-card) shadow-none">
            <div className="w-16 h-16 bg-(--primary-soft) rounded-full flex items-center justify-center mx-auto mb-4 text-(--primary)">
              <CalendarClock size={32} />
            </div>
            <h3 className="text-base font-bold text-(--text)">Search and Manage Class Timetables</h3>
            <p className="text-xs text-(--text-muted) font-medium">Select a class and section to load the timetable matrix</p>
          </div>
        )}

        {searched && (
          <div className="rounded-xl bg-(--bg-card) border border-(--border) overflow-x-auto">
            <div className="timetable-grid" style={{ '--days-count': DAYS.length }}>
              <div />
              {DAYS.map(d => (
                <div
                  key={d}
                  className="text-sm font-semibold text-center py-4 border-b-3 border-(--border)"
                >
                  {d}
                </div>
              ))}
              {PERIODS.map(p => (
                <>
                  <div
                    key={`p-${p}`}
                    className="text-sm font-semibold text-center py-3 border-r-3 border-(--border) cursor-pointer hover:bg-(--primary-soft)"
                    onClick={() => setSidebar({ period: p, allDays: true })}
                  >
                    P{p}
                    <div className="text-xs text-(--text-muted) opacity-40 flex justify-center items-center gap-0 mt-1">
                      <PlusCircle size={15} />
                    </div>
                  </div>
                  {DAYS.map(d => {
                    const slot = (timetable[d] || []).find(x => x.period === p);
                    return (
                      <div
                        key={`${d}-${p}`}
                        className="min-h-[90px] bg-(--bg-card) border-b-3 border-r-3 border-(--border) p-2 hover:bg-(--primary-soft) cursor-pointer"
                        onClick={() => setSidebar({ day: d, period: p })}
                      >
                        {slot?.entries?.map((e, i) => {
                          const sub = subjects.find(s => s.id === e.subjectId);
                          const t = teachers.find(t => t.uid === e.teacherId);
                          return (
                            <div
                              key={i}
                              className="mb-1 bg-(--status-m-bg) rounded px-3 py-2 flex justify-between"
                            >
                              <div>
                                <div className="text-(--text) text-sm font-semibold">{sub?.name}</div>
                                <div className="text-(--status-m-text) text-xs capitalize font-medium">{t?.name}</div>
                              </div>
                              {editable && (
                                <button
                                  className="p-1 hover:text-red-500"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    removeEntry(d, p, i);
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                        <div className="text-xs text-(--text-muted) opacity-40 flex justify-center items-center gap-1">
                          <Plus size={12} /> Add
                        </div>
                      </div>
                    );
                  })}
                  {BREAKS.filter(b => b.afterPeriod === p).map((b, i) => (
                    <div
                      key={`break-${p}-${i}`}
                      className="col-span-full text-center py-2 bg-(--status-o-bg) text-(--status-o-text) text-sm font-semibold border-b-3 border-(--border)"
                    >
                      {b.label} - {b.duration} min
                    </div>
                  ))}
                </>
              ))}
            </div>
          </div>
        )}

        {sidebar && (
          <>
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex justify-end z-50">
              <div className="w-full max-w-md bg-(--bg-card) h-full py-4 px-5 space-y-4 overflow-y-auto border-l-3 border-(--primary)">
                <div className="flex justify-between items-center">
                  <div className="flex justify-start items-center gap-3">
                    <Layers size={15} />
                    <h3 className="font-semibold">Assign Subject</h3>
                  </div>
                  <button className="p-1 hover:text-red-500" onClick={() => setSidebar(null)}>✕</button>
                </div>
                {mappings.map((m, i) => {
                  const sub = subjects.find(s => s.id === m.subjectId);
                  const t = teachers.find(t => t.uid === m.teacherId);

                  return (
                    <div
                      key={i}
                      onClick={() => applySingleMapping(m)}
                      className={`
                      relative rounded-lg border border-(--border)
                      bg-(--bg-card)
                      p-4 transition-all
                      cursor-pointer hover:border-(--primary) hover:shadow-sm
                    `}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex justify-start items-center gap-3">
                          <div className="p-2 rounded-lg bg-(--primary-soft) text-(--primary)">
                            <Book size={15} />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-(--text)">
                                {sub?.name || "Unknown Subject"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs text-(--text-muted)">
                              <span className="capitalize font-medium">
                                {t?.name || "Unknown Teacher"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            {conflict && (
              <div className="fixed inset-0 bg-black/50 px-5 backdrop-blur-sm z-50 flex items-center justify-center">
                <div className="bg-(--bg-card) rounded-xl p-6 w-full max-w-md space-y-4 border border-(--border)">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-(--status-o-bg) text-(--status-o-text)">
                      <AlertTriangle size={18} />
                    </div>
                    <div>
                      <h3 className="font-semibold text-lg">Teacher Busy</h3>
                      <p className="text-sm text-(--text-muted)">
                        Scheduling conflict detected
                      </p>
                    </div>
                  </div>
                  <div className="text-sm space-y-2">
                    <p>
                      <b className="capitalize">
                        {teachers.find(t => t.uid === conflict.teacherId)?.name}
                      </b>{" "}
                      is already assigned in the following slot(s):
                    </p>
                    {!conflict.allDays && (
                      <div className="rounded-lg border border-(--border) p-3 bg-(--bg)">
                        <p className="font-medium">
                          {classData.find(c => c.id === conflict.from.classId)?.name}{" "}
                          {getSectionName(conflict.from.classId, conflict.from.sectionId)}
                        </p>
                        {conflict.from.subjectId && (
                          <p className="text-xs text-(--text-muted) font-medium">
                            Subject: {subjects.find(s => s.id === conflict.from.subjectId)?.name || "Unknown"}
                          </p>
                        )}
                        <p className="text-(--text-muted)">
                          {conflict.day} • Period {conflict.period}
                        </p>
                      </div>
                    )}
                    {conflict.allDays && (
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {conflict.conflicts.map((c, i) => (
                          <div
                            key={i}
                            className="rounded-lg border border-(--border) p-3 bg-(--bg) flex justify-between items-center"
                          >
                            <div>
                              <p className="font-medium">
                                {classData.find(x => x.id === c.classId)?.name}{" "}
                                {getSectionName(c.classId, c.sectionId)}
                              </p>
                              {c.subjectId && (
                                <p className="text-xs text-(--text-muted) font-medium">
                                  Subject: {subjects.find(s => s.id === c.subjectId)?.name || "Unknown"}
                                </p>
                              )}
                              <p className="text-(--text-muted) capitalize">
                                {c.day} • Period {conflict.period}
                              </p>
                            </div>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-600 font-semibold">
                              Busy
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-3 pt-2 flex-wrap">
                    <button
                      className="btn-outline"
                      onClick={() => setConflict(null)}
                    >
                      Cancel
                    </button>
                    <button
                      className="px-4 py-2 rounded-md text-sm font-medium transition-all active:scale-[0.98] border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700"
                      onClick={() => {
                        forceAssign(conflict);
                      }}
                    >
                      {getRemoveButtonText()}
                    </button>
                    <button
                      className="btn-primary font-semibold"
                      onClick={() => {
                        keepBothAssign(conflict);
                      }}
                    >
                      Keep Both
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </RequirePermission>
  );
}
