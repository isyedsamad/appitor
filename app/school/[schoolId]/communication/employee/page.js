"use client";

import { useEffect, useState } from "react";
import {
  MessageSquare,
  MessageCircle,
  Send,
  X,
  Calendar,
  Briefcase,
  Zap
} from "lucide-react";
import RequirePermission from "@/components/school/RequirePermission";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import secureAxios from "@/lib/secureAxios";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { hasPermission } from "@/lib/school/permissionUtils";
import { toast } from "react-toastify";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

export default function EmployeeMessagingPage() {
  const { schoolUser, employeeData, sessionList, setLoading } = useSchool();
  const { branch, branchInfo } = useBranch();
  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const canManage = hasPermission(schoolUser, "communication.employee.manage", false, currentPlan);
  const [sendPush, setSendPush] = useState(true);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [waTarget, setWaTarget] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [openModal, setOpenModal] = useState(false);
  const [sessionId, setSessionId] = useState(schoolUser.currentSession);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState({ title: "", body: "" });

  useEffect(() => {
    setEmployees(employeeData?.filter(e => e.status != "disabled") || []);
  }, [employeeData]);

  function formatDate(ts) {
    if (!ts) return "-";
    const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function sortByNewest(items) {
    return [...items].sort(
      (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
    );
  }

  async function openMessage(emp) {
    setSelectedEmployee(emp);
    setOpenModal(true);
    setHistory([]);
    setLoading(true);
    try {
      const ref = doc(
        db,
        "schools",
        schoolUser.schoolId,
        "branches",
        branch,
        "communication",
        "items",
        "employee_messages",
        `${emp.uid}_${sessionId}`
      );
      const snap = await getDoc(ref);
      setHistory(snap.exists() ? sortByNewest(snap.data().items || []) : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedEmployee) return;
    openMessage(selectedEmployee);
  }, [sessionId]);

  async function sendMessage() {
    if (!form.title || !form.body) {
      toast.error("Fill all fields");
      return;
    }
    setLoading(true);
    try {
      await secureAxios.post("/api/school/communication/employee-message", {
        branch,
        sessionId,
        sendPush,
        schoolName: schoolUser.schoolName,
        employeeUid: selectedEmployee.uid,
        employeeName: selectedEmployee.name,
        title: form.title,
        body: form.body,
      });
      toast.success("Message sent");
      const waPayload = sendWhatsApp ? {
        uid: selectedEmployee.uid,
        name: selectedEmployee.name,
        title: form.title,
        body: form.body,
      } : null;
      setForm({ title: "", body: "" });
      setSendWhatsApp(false);
      openMessage(selectedEmployee);
      if (waPayload) setWaTarget(waPayload);
    } finally {
      setLoading(false);
    }
  }

  return (
    <RequirePermission permission="communication.employee.view">
      <div className="space-y-6">
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
            <Zap size={20} fill="currentColor" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-(--text)">Employee Messaging</h1>
            <p className="text-xs font-semibold text-(--text-muted)">
              Direct communication with staff
            </p>
          </div>
        </div>
        <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-(--bg)">
                <tr>
                  <th className="px-5 py-3 text-left">Employee ID</th>
                  <th className="px-5 py-3 text-left">Employee</th>
                  <th className="px-5 py-3 text-left">Role</th>
                  <th className="px-5 py-3 text-left">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {employees.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-14 text-center">
                      <div className="flex flex-col items-center justify-center">
                        <div className="w-12 h-12 rounded-2xl bg-(--bg) border border-(--border) flex items-center justify-center text-(--text-muted) mb-3">
                          <Briefcase size={22} />
                        </div>
                        <p className="text-sm font-semibold text-(--text)">No Employees Found</p>
                        <p className="text-xs font-medium text-(--text-muted) mt-1">
                          No staff members are registered in this branch yet.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : employees.map((e) => (
                  <tr
                    key={e.uid}
                    className="border-t border-(--border) hover:bg-(--bg)"
                  >
                    <td className="px-5 py-3 font-medium">{e.employeeId}</td>
                    <td className="px-5 py-3 font-medium capitalize">{e.name}</td>
                    <td className="px-5 py-3 capitalize">{e.role}</td>
                    <td className="px-5 py-3 capitalize">{e.status}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => openMessage(e)}
                        className="btn-primary text-sm"
                      >
                        <MessageCircle size={14} /> Message
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {openModal && selectedEmployee && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex md:items-center justify-center z-50 px-4 py-4">
            <div className="bg-(--bg-card) w-full max-w-5xl rounded-xl overflow-hidden border border-(--border)">
              <div className="flex justify-between items-center px-6 py-3 bg-(--bg) border-b border-(--border)">
                <div>
                  <h2 className="font-semibold text-md">Employee Message</h2>
                  <p className="text-xs text-(--text-muted) font-medium">
                    <span className="capitalize">{selectedEmployee.name}</span> • {selectedEmployee.role}
                  </p>
                </div>
                <button
                  onClick={() => setOpenModal(false)}
                  className="text-(--text-muted) hover:text-(--text)"
                >
                  <X />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 max-h-[88vh] overflow-x-auto gap-0">
                <div className="order-1 md:order-1 px-6 py-5 bg-(--bg)">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1 mt-2">
                      <label className="text-sm font-medium">
                        Message Title <span className="text-(--danger)">*</span>
                      </label>
                      <input
                        className="input"
                        placeholder="e.g. Meeting reminder / Payroll update"
                        value={form.title}
                        onChange={(e) =>
                          setForm({ ...form, title: e.target.value })
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-sm font-medium">
                        Message Content <span className="text-(--danger)">*</span>
                      </label>
                      <textarea
                        className="input h-28 resize-none"
                        placeholder="Write a clear message for the employee..."
                        value={form.body}
                        onChange={(e) =>
                          setForm({ ...form, body: e.target.value })
                        }
                      />
                    </div>
                    <label
                      className={`flex items-start gap-3 border-2 rounded-lg px-4 py-3 cursor-pointer transition
                        ${sendPush
                          ? "border-(--primary) bg-(--primary-soft)"
                          : "border-(--border)"
                        }`}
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
                          Employee will receive instant app notification
                        </p>
                      </div>
                    </label>
                    <div
                      onClick={() => setSendWhatsApp(v => !v)}
                      className={`flex items-center justify-between gap-3 border-2 rounded-lg px-4 py-3 cursor-pointer transition
                        ${sendWhatsApp
                          ? "border-emerald-500 bg-emerald-500/10"
                          : "border-(--border)"
                        }`}
                    >
                      <div className="flex flex-col">
                        <p className="text-sm font-semibold text-emerald-700 flex items-center gap-1.5">
                          <MessageSquare size={14} /> Send on WhatsApp
                        </p>
                        <p className="text-xs font-medium text-(--text-muted)">
                          Open WhatsApp popup after clicking Send Message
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
                    <div className="flex justify-end gap-3 pt-3">
                      <button
                        onClick={() => setOpenModal(false)}
                        className="btn-outline"
                      >
                        Cancel
                      </button>
                      {canManage && (
                        <button
                          onClick={sendMessage}
                          className="btn-primary flex items-center gap-2"
                        >
                          <Send size={16} /> Send Message
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="order-2 md:order-2 px-6 py-5 border-t md:border-t-0 md:border-l border-(--border)">
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium">Academic Session</label>
                    <select
                      className="input"
                      value={sessionId}
                      onChange={(e) => setSessionId(e.target.value)}
                    >
                      {sessionList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-sm font-semibold my-3">
                    Message History
                  </p>
                  <div className="space-y-3 md:max-h-[420px] overflow-y-auto">
                    {history.length === 0 && (
                      <p className="text-sm text-(--text-muted)">
                        No messages sent in this session
                      </p>
                    )}
                    {history.map((m) => {
                      const seen = !!m.readAt;
                      return (
                        <div
                          key={m.messageId}
                          className="rounded-md border border-(--border) bg-(--bg) px-4 py-3"
                        >
                          <div className="flex justify-between items-start gap-2">
                            <p className="text-sm font-medium text-(--text)">
                              {m.title}
                            </p>
                            <span
                              className={`text-[11px] font-medium px-2 py-1 rounded-md
                                ${seen
                                  ? "text-(--primary) bg-(--primary-soft)"
                                  : "text-(--status-a-text) bg-(--status-a-bg)"
                                }`}
                            >
                              {seen ? "Seen" : "Unseen"}
                            </span>
                          </div>
                          <p className="text-sm text-(--text-muted) leading-relaxed">
                            {m.body}
                          </p>
                          <div className="flex justify-between items-center mt-2">
                            <p className="text-xs text-(--text-muted) flex items-center gap-1">
                              <Calendar size={12} />
                              {formatDate(m.createdAt)}
                            </p>
                            {seen && (
                              <p className="text-xs text-(--text-muted) flex items-center gap-1">
                                <Calendar size={12} />
                                Seen {formatDate(m.readAt)}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <WhatsAppSendModal
        open={Boolean(waTarget)}
        onClose={() => setWaTarget(null)}
        branch={branch}
        triggerKey="general_notice"
        title="Send Employee Message on WhatsApp"
        targetType="staff"
        employeeIds={waTarget?.uid ? [waTarget.uid] : []}
        initialParams={{
          schoolName: schoolUser?.schoolName || "-",
          title: waTarget?.title || "-",
          message: String(waTarget?.body || "-").replace(/\s+/g, " ").trim(),
        }}
        paramFields={[
          { key: "title", label: "Subject", index: 4 },
          { key: "message", label: "Message", index: 5 },
        ]}
        sampleText={`*Notice from ${schoolUser?.schoolName || "-"}*\nDear Parent, regarding *${waTarget?.name || "-"}* (Class -), please note the update on *{{4}}*: {{5}}.\nPlease contact the school for any queries.`}
      />
    </RequirePermission>
  );
}
