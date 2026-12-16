"use client";

import { useEffect, useState } from "react";
import { MessageSquare, Plus, Search, Save, X, Trash2, AlertCircle, Zap, Megaphone } from "lucide-react";
import RequirePermission from "@/components/school/RequirePermission";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import { hasPermission } from "@/lib/school/permissionUtils";
import secureAxios from "@/lib/secureAxios";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { toast } from "react-toastify";
import { useTheme } from "next-themes";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

export default function ClassNoticePage() {
  const { theme } = useTheme();
  const { schoolUser, classData, sessionList, setLoading } = useSchool();
  const { branch, branchInfo } = useBranch();
  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const canManage = hasPermission(schoolUser, "communication.class.manage", false, currentPlan);
  const canDelete = hasPermission(schoolUser, "communication.class.manage", false, currentPlan);
  const [sendPush, setSendPush] = useState(true);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [waNotice, setWaNotice] = useState(null);
  const [searched, setSearched] = useState(false);
  const [filters, setFilters] = useState({
    sessionId: schoolUser?.currentSession || "",
    classId: "",
    sectionId: "",
  });

  const [noticeDoc, setNoticeDoc] = useState(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({
    sessionId: "",
    classId: "",
    sectionId: "",
    title: "",
    description: "",
    roles: ["student"],
    priority: "normal",
  });

  function formatDate(ts) {
    if (!ts) return "-";
    const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function isExpired(ts) {
    if (!ts) return false;
    const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
    return d.getTime() < Date.now();
  }

  function isVisibleToUser(n) {
    return (
      schoolUser.permissions.includes("*") ||
      n.roles?.includes(schoolUser.roleName)
    );
  }

  function getClassName(id) {
    return classData.find((c) => c.id === id)?.name || "-";
  }

  function getSectionName(cid, sid) {
    return (
      classData
        .find((c) => c.id === cid)
        ?.sections.find((s) => s.id === sid)?.name || "-"
    );
  }

  useEffect(() => {
    if (schoolUser?.currentSession) {
      setFilters((f) => ({ ...f, sessionId: schoolUser.currentSession }));
      setForm((f) => ({ ...f, sessionId: schoolUser.currentSession }));
    }
  }, [schoolUser?.currentSession]);

  async function searchNotices() {
    const { sessionId, classId, sectionId } = filters;
    if (!sessionId || !classId || !sectionId) return;
    setLoading(true);
    try {
      const docId = `${classId}_${sectionId}_${sessionId}`;
      const ref = doc(
        db,
        "schools",
        schoolUser.schoolId,
        "branches",
        branch,
        "communication",
        "items",
        "class_notices",
        docId
      );
      const snap = await getDoc(ref);
      setNoticeDoc(snap.exists() ? snap.data() : null);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  }

  async function saveNotice() {
    if (!form.title || !form.description || !form.classId || !form.sectionId) {
      toast.error("Please fill all required fields");
      return;
    }
    setLoading(true);
    try {
      await secureAxios.post("/api/school/communication/class-notices", {
        branch,
        schoolName: schoolUser.schoolName,
        ...form,
        sendPush,
      });
      toast.success("Class notice published");
      const waPayload = sendWhatsApp ? {
        title: form.title,
        description: form.description,
        classId: form.classId,
        sectionId: form.sectionId,
      } : null;
      setOpenAdd(false);
      setForm({
        sessionId: schoolUser.currentSession,
        classId: "",
        sectionId: "",
        title: "",
        description: "",
        roles: ["student", "teacher"],
        priority: "normal",
      });
      setSendWhatsApp(false);
      searchNotices();
      if (waPayload) setWaNotice(waPayload);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function deleteNotice(noticeId) {
    if (!confirm("Delete this class notice?")) return;
    setLoading(true);
    try {
      await secureAxios.delete("/api/school/communication/class-notices", {
        data: {
          branch,
          sessionId: filters.sessionId,
          classId: filters.classId,
          sectionId: filters.sectionId,
          noticeId,
        },
      });
      toast.success("Notice deleted");
      searchNotices();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed");
    } finally {
      setLoading(false);
    }
  }

  const notices =
    noticeDoc?.items?.filter(
      (n) =>
        (!n.expiresAt || !isExpired(n.expiresAt))
    ) || [];

  return (
    <RequirePermission permission="communication.class.view">
      <div className="space-y-5">
        <div className="flex justify-between items-center">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <Megaphone size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">Class Notice</h1>
              <p className="text-xs font-semibold text-(--text-muted)">
                Class & section specific announcements
              </p>
            </div>
          </div>
          {canManage && (
            <button
              onClick={() => setOpenAdd(true)}
              className="btn-primary flex items-center gap-2"
            >
              <Plus size={16} /> Add Class Notice
            </button>
          )}
        </div>
        <div className="grid lg:grid-cols-6 gap-3 items-end">
          <div className="flex flex-col">
            <p className="text-sm text-(--text-muted)">Session</p>
            <select
              className="input"
              value={filters.sessionId}
              onChange={(e) =>
                setFilters({ ...filters, sessionId: e.target.value })
              }
            >
              <option value="">Select Session</option>
              {sessionList?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col">
            <p className="text-sm text-(--text-muted)">Class</p>
            <select
              className="input"
              value={filters.classId}
              onChange={(e) =>
                setFilters({
                  ...filters,
                  classId: e.target.value,
                  sectionId: "",
                })
              }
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
            <p className="text-sm text-(--text-muted)">Section</p>
            <select
              className="input"
              disabled={!filters.classId}
              value={filters.sectionId}
              onChange={(e) =>
                setFilters({ ...filters, sectionId: e.target.value })
              }
            >
              <option value="">Select Section</option>
              {classData && (classData.find((c) => c.id === filters.classId)
                ?.sections || []
              ).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={searchNotices}
            className="btn-primary flex items-center gap-2"
          >
            <Search size={16} /> Search
          </button>
        </div>

        {!searched && (
          <div className="flex flex-col items-center justify-center py-16 px-4 bg-(--bg-card) border border-dashed border-(--border) rounded-2xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-(--bg) border border-(--border) flex items-center justify-center text-(--text-muted) mb-4">
              <Search size={24} />
            </div>
            <h3 className="text-base font-semibold text-(--text)">Search Class Notices</h3>
            <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-xs">
              Select session, class, and section above and click <span className="text-(--primary) font-semibold">Search</span> to view class notices.
            </p>
          </div>
        )}

        {searched && notices.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 px-4 bg-(--bg-card) border border-dashed border-(--border) rounded-2xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-(--bg) border border-(--border) flex items-center justify-center text-(--text-muted) mb-4">
              <Megaphone size={24} />
            </div>
            <h3 className="text-base font-semibold text-(--text)">No Class Notices Found</h3>
            <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-xs">
              No notices have been posted for this class and section yet.
            </p>
          </div>
        )}

        {notices.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {notices.map((n) => (
              <div
                key={n.noticeId}
                className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden"
              >
                <div className="flex justify-between px-5 py-3 bg-(--bg) border-b border-(--border)">
                  <div>
                    <p className="font-semibold">{n.title}</p>
                    <p className="text-xs font-semibold text-(--text-muted)">
                      Class: {getClassName(filters.classId)}{" "}
                      {getSectionName(filters.classId, filters.sectionId)}
                    </p>
                  </div>
                  {n.priority === "important" && (
                    <span
                      className={`text-xs px-2 py-1 rounded-full flex items-center gap-1 ${theme === "dark"
                        ? "bg-red-950 text-red-500"
                        : "bg-red-100 text-red-600"
                        }`}
                    >
                      <AlertCircle size={12} /> Important
                    </span>
                  )}
                </div>
                <div className="px-5 py-4">
                  <p className="text-sm line-clamp-4">{n.description}</p>
                </div>
                <div className="flex justify-between items-center px-5 py-3 border-t border-(--border)">
                  <p className="text-xs text-(--text-muted)">
                    {n.createdByName} • {formatDate(n.createdAt)}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setWaNotice({
                        title: n.title,
                        description: n.description,
                        classId: filters.classId,
                        sectionId: filters.sectionId,
                      })}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition"
                    >
                      <MessageSquare size={12} /> WA
                    </button>
                    {canDelete && (
                      <button
                        onClick={() => deleteNotice(n.noticeId)}
                        className="text-(--danger)"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {openAdd && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 px-4">
            <div className="bg-(--bg-card) w-full max-w-lg rounded-xl overflow-hidden border border-(--border)">
              <div className="flex justify-between items-center px-5 py-3 bg-(--bg) border-b border-(--border)">
                <div>
                  <h2 className="font-semibold text-lg">Create Class Notice</h2>
                  <p className="text-xs text-(--text-muted)">
                    Announcement for a specific class & section
                  </p>
                </div>
                <button
                  onClick={() => setOpenAdd(false)}
                  className="text-(--text-muted) hover:text-(--text)"
                >
                  <X />
                </button>
              </div>
              <div className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium">
                      Class <span className="text-(--danger)">*</span>
                    </label>
                    <select
                      className="input"
                      value={form.classId}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          classId: e.target.value,
                          sectionId: "",
                        })
                      }
                    >
                      <option value="">Select Class</option>
                      {classData.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium">
                      Section <span className="text-(--danger)">*</span>
                    </label>
                    <select
                      className="input"
                      disabled={!form.classId}
                      value={form.sectionId}
                      onChange={(e) =>
                        setForm({ ...form, sectionId: e.target.value })
                      }
                    >
                      <option value="">Select Section</option>
                      {(classData.find((c) => c.id === form.classId)
                        ?.sections || []
                      ).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium">
                    Notice Title <span className="text-(--danger)">*</span>
                  </label>
                  <input
                    className="input"
                    placeholder="e.g. Maths test postponed"
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium">
                    Description <span className="text-(--danger)">*</span>
                  </label>
                  <textarea
                    className="input h-18 resize-none"
                    placeholder="Write the notice content here..."
                    value={form.description}
                    onChange={(e) =>
                      setForm({ ...form, description: e.target.value })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium">Priority</label>
                  <select
                    className="input"
                    value={form.priority}
                    onChange={(e) =>
                      setForm({ ...form, priority: e.target.value })
                    }
                  >
                    <option value="normal">Normal</option>
                    <option value="important">Important</option>
                  </select>
                  <p className="text-xs text-(--text-muted)">
                    Important notices are highlighted in the app
                  </p>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium">Notification</label>
                  <label
                    className={`flex items-start gap-3 border-2 rounded-lg px-4 py-3 cursor-pointer transition
                      ${sendPush
                        ? "border-(--primary) bg-(--primary-soft)"
                        : "border-(--border)"
                      }
                    `}
                  >
                    <input
                      type="checkbox"
                      checked={sendPush}
                      onChange={(e) => setSendPush(e.target.checked)}
                      className="mt-1 max-w-5"
                    />
                    <div className="flex flex-col">
                      <p className="text-sm font-medium">
                        Send push notification
                      </p>
                      <p className="text-xs text-(--text-muted)">
                        Notify students of this class instantly
                      </p>
                    </div>
                  </label>
                  <div
                    onClick={() => setSendWhatsApp(v => !v)}
                    className={`flex items-center justify-between gap-3 border-2 rounded-lg px-4 py-3 cursor-pointer transition mt-2
                      ${sendWhatsApp
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-(--border)"
                      }
                    `}
                  >
                    <div className="flex flex-col">
                      <p className="text-sm font-semibold text-emerald-700 flex items-center gap-1.5">
                        <MessageSquare size={14} /> Send on WhatsApp
                      </p>
                      <p className="text-xs font-medium text-(--text-muted)">
                        Open WhatsApp broadcast popup after clicking Publish Notice
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={sendWhatsApp}
                      className={`relative w-9 h-5 p-0 border-0 rounded-full transition-colors shrink-0 ${sendWhatsApp ? "bg-emerald-600" : "bg-gray-300 dark:bg-gray-700"}`}
                    >
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${sendWhatsApp ? "left-[18px]" : "left-0.5"}`} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4 border-t border-(--border) bg-(--bg) flex justify-end gap-3">
                <button
                  className="btn-outline"
                  onClick={() => setOpenAdd(false)}
                >
                  Cancel
                </button>
                <button
                  onClick={saveNotice}
                  className="btn-primary flex items-center gap-2"
                >
                  <Save size={16} /> Publish Notice
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <WhatsAppSendModal
        open={Boolean(waNotice)}
        onClose={() => setWaNotice(null)}
        branch={branch}
        triggerKey="general_notice"
        title="Broadcast Class Notice on WhatsApp"
        targetType="class"
        classId={waNotice?.classId || ""}
        sectionId={waNotice?.sectionId || ""}
        initialParams={{
          schoolName: schoolUser?.schoolName || "-",
          title: waNotice?.title || "-",
          message: String(waNotice?.description || "-").replace(/\s+/g, " ").trim(),
        }}
        paramFields={[
          { key: "title", label: "Notice Title", index: 4 },
          { key: "message", label: "Notice Message", index: 5 },
        ]}
        sampleText={`*Notice from ${schoolUser?.schoolName || "-"}*\nDear Parent, regarding *Student* (Class ${`${classData?.find(c => c.id === waNotice?.classId)?.name || ""} ${classData?.find(c => c.id === waNotice?.classId)?.sections?.find(s => s.id === waNotice?.sectionId)?.name || ""}`.trim() || "-"}), please note the update on *{{4}}*: {{5}}.\nPlease contact the school for any queries.`}
      />
    </RequirePermission>
  );
}
