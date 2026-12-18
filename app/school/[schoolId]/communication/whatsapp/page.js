"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  MessageSquare,
  Send,
  History,
  Coins,
  Users,
  Loader2,
  CheckCircle,
  AlertTriangle,
  QrCode,
  Copy,
  ArrowLeft,
  X,
  BellRing,
  Pencil,
  Phone,
  Clock,
  Plus
} from "lucide-react";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { canManage } from "@/lib/school/permissionUtils";
import { formatInputDate, toInputDate } from "@/lib/dateUtils";
import secureAxios from "@/lib/secureAxios";
import WhatsAppChatTab from "@/components/school/communication/WhatsAppChatTab";
import { toast } from "react-toastify";

const RECHARGE_PLANS = [
  { id: "starter", name: "Starter", price: 100, points: 400, rate: "₹0.25 / msg" },
  { id: "growth", name: "Popular", price: 250, points: 1140, rate: "₹0.22 / msg", popular: true },
  { id: "value", name: "Value Pack", price: 500, points: 2500, rate: "₹0.20 / msg" },
];

export default function WhatsAppHubPage() {
  const { schoolUser, classData, setLoading } = useSchool();
  const { branch, branchInfo } = useBranch();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState(() => (searchParams.get("tab") === "chat" ? "chat" : "types"));
  const [unreadChats, setUnreadChats] = useState(0);
  const [whatsappPoints, setWhatsappPoints] = useState(0);
  const [totalStudents, setTotalStudents] = useState(0);
  const [templates, setTemplates] = useState([]);
  const [principalTemplates, setPrincipalTemplates] = useState([]);
  const [principalSummary, setPrincipalSummary] = useState({ phone: "", phones: [], attendanceEnabled: false, feeEnabled: false });
  const [editingPrincipalPhone, setEditingPrincipalPhone] = useState(false);
  const [principalPhonesInput, setPrincipalPhonesInput] = useState([""]);
  const [savingPrincipal, setSavingPrincipal] = useState(false);
  const [savingPrincipalKey, setSavingPrincipalKey] = useState(null);
  const [logs, setLogs] = useState([]);
  const [walletLogs, setWalletLogs] = useState([]);
  const [quickSendTemplate, setQuickSendTemplate] = useState(null);
  const [targetType, setTargetType] = useState("class");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [params, setParams] = useState({});
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null);
  const [showRecharge, setShowRecharge] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [broadcastIdemKey, setBroadcastIdemKey] = useState("");
  const [rechargeIdemKey, setRechargeIdemKey] = useState("");
  const chatSectionRef = useRef(null);

  useEffect(() => {
    if (selectedPlan) setRechargeIdemKey(crypto.randomUUID());
  }, [selectedPlan]);
  const [submittingRecharge, setSubmittingRecharge] = useState(false);
  const [rechargeSuccess, setRechargeSuccess] = useState(null);

  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const editable = canManage(schoolUser, "communication.whatsapp.manage", currentPlan);

  const scrollToChat = () => {
    setTimeout(() => {
      chatSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 150);
  };

  const loadData = async () => {
    if (!branch) return;
    setLoading(true);
    try {
      const res = await secureAxios.get(`/api/school/communication/whatsapp/templates?branch=${branch}`);
      setWhatsappPoints(res.data.whatsappPoints || 0);
      setTotalStudents(res.data.totalStudents || 0);
      setTemplates(res.data.templates || []);
      setPrincipalTemplates(res.data.principalTemplates || []);
      const pSum = res.data.principalSummary || { phone: "", phones: [], attendanceEnabled: false, feeEnabled: false };
      setPrincipalSummary(pSum);
      setPrincipalPhonesInput(pSum.phones?.length ? pSum.phones : [""]);
      setLogs(res.data.logs || []);
      setWalletLogs(res.data.walletLogs || []);
      setUnreadChats(res.data.unreadChats || 0);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load WhatsApp Hub");
    } finally {
      setLoading(false);
      if (searchParams.get("tab") === "chat") {
        scrollToChat();
      }
    }
  };

  useEffect(() => {
    if (branch && schoolUser) loadData();
  }, [branch, schoolUser]);

  useEffect(() => {
    if (searchParams.get("tab") === "chat") {
      setTab("chat");
      scrollToChat();
    }
  }, [searchParams]);

  const formatSample = (t) => {
    if (!t?.bodyText) return "";
    let txt = t.bodyText;
    const clsObj = classData?.find(c => c.id === selectedClass);
    const secObj = clsObj?.sections?.find(s => s.id === selectedSection);
    const selectedClassLabel = targetType === "class" && selectedClass
      ? `${clsObj?.name || selectedClass}${secObj?.name ? ` ${secObj.name}` : ""}`
      : null;
    (t.params || []).forEach((p, idx) => {
      const fallback = p === "schoolName"
        ? (schoolUser?.schoolName || t.examples?.[p] || "School")
        : p === "classSection" && selectedClassLabel && quickSendTemplate?.key === t.key
          ? selectedClassLabel
          : (t.examples?.[p] || `{${p}}`);
      txt = txt.replace(`{{${idx + 1}}}`, params[p] || fallback);
    });
    return txt;
  };

  const renderFormatted = (text) => {
    if (!text) return null;
    return text.split(/(\*[^*]+\*)/g).map((part, i) =>
      part.startsWith("*") && part.endsWith("*") && part.length > 2
        ? <strong key={i} className="font-semibold text-(--text)">{part.slice(1, -1)}</strong>
        : <span key={i}>{part}</span>
    );
  };

  const savePrincipalSettings = async (nextSettings, closeEdit = false, key = null) => {
    if (!branch || !editable) return;
    setSavingPrincipal(true);
    setSavingPrincipalKey(key);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/principal-summary", {
        branch,
        ...nextSettings,
      });
      setPrincipalSummary(res.data.principalSummary);
      setPrincipalPhonesInput(res.data.principalSummary.phones?.length ? res.data.principalSummary.phones : [""]);
      if (closeEdit) setEditingPrincipalPhone(false);
      toast.success("Principal Summary settings updated");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update Principal Summary");
    } finally {
      setSavingPrincipal(false);
      setSavingPrincipalKey(null);
    }
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    if (!quickSendTemplate) return;
    setSending(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/send", {
        branch,
        triggerKey: quickSendTemplate.key,
        targetType,
        classId: selectedClass,
        sectionId: selectedSection,
        params,
        dryRun: false,
        idempotencyKey: broadcastIdemKey,
      });
      setSendResult(res.data);
      setQuickSendTemplate(null);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Broadcast failed");
    } finally {
      setSending(false);
    }
  };

  const handlePaymentDone = async () => {
    if (!selectedPlan || !branch) return;
    setSubmittingRecharge(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/recharge", {
        branch,
        planId: selectedPlan.id,
        idempotencyKey: rechargeIdemKey,
      });
      setRechargeSuccess({ plan: selectedPlan, requestId: res.data.requestId });
      setShowRecharge(false);
      setSelectedPlan(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to submit payment request");
    } finally {
      setSubmittingRecharge(false);
    }
  };

  return (
    <RequirePermission permission="communication.whatsapp.view">
      <div className="max-w-7xl mx-auto space-y-5 pb-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600">
              <MessageSquare size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">WhatsApp Connect</h1>
              <p className="text-xs font-medium text-(--text-muted)">
                Choose an alert type or send a quick broadcast
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-sm font-semibold">
              <Coins size={16} />
              <span>WhatsApp Points: {whatsappPoints.toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedPlan(null);
                setShowRecharge(true);
              }}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1.5 shadow-none transition cursor-pointer"
            >
              <QrCode size={15} /> Recharge
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-(--border) pb-3">
          <button
            onClick={() => setTab("types")}
            className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition ${tab === "types" ? "bg-emerald-600 text-white" : "bg-(--bg-card) border border-(--border) text-(--text)"}`}
          >
            <Send size={15} /> Message Types
          </button>
          <button
            onClick={() => setTab("principal")}
            className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition ${tab === "principal" ? "bg-emerald-600 text-white" : "bg-(--bg-card) border border-(--border) text-(--text)"}`}
          >
            <BellRing size={15} /> Principal Summary
          </button>
          <button
            onClick={() => setTab("logs")}
            className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition ${tab === "logs" ? "bg-emerald-600 text-white" : "bg-(--bg-card) border border-(--border) text-(--text)"}`}
          >
            <History size={15} /> Logs &amp; Wallet
          </button>
          <div className="flex-1"></div>
          <button
            onClick={() => {
              setTab("chat");
              setTimeout(() => {
                chatSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }, 80);
            }}
            className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            <MessageSquare size={15} />
            <span>WhatsApp Chat</span>
            <span className="px-1.5 py-1 rounded-sm bg-white text-emerald-700 text-[11px] font-bold leading-none">
              {unreadChats}
            </span>
          </button>
        </div>

        {tab === "types" && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.filter(t => !["fee_due", "holiday_range", "holiday_short", "holiday_short_general", "holiday_range_short", "holiday_range_short_general"].includes(t.key)).map(t => (
              <div key={t.key} className="bg-(--bg-card) border border-(--border) rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-(--primary-soft) text-(--primary)">
                      {t.category}
                    </span>
                  </div>
                  <h3 className="font-semibold text-base text-(--text)">{t.label}</h3>
                  <div className="text-xs text-(--text) bg-emerald-500/5 border border-emerald-500/15 rounded-xl p-3 whitespace-pre-line leading-relaxed">
                    {t.headerText && (
                      <p className="font-bold text-(--text) text-[13px] mb-1">{t.headerText}</p>
                    )}
                    {renderFormatted(formatSample(t))}
                    {/* {t.buttonText && (
                      <div className="mt-2.5 pt-2 border-t border-emerald-500/20 text-center font-semibold text-emerald-700">
                        {t.buttonText}
                      </div>
                    )} */}
                  </div>
                </div>
                <div>
                  {t.targetPage ? (
                    <Link
                      href={`/school/${schoolUser?.schoolId}/${t.targetPage}`}
                      className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 w-full py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Send size={13} /> Send Message
                    </Link>
                  ) : editable && (
                    <button
                      type="button"
                      onClick={() => {
                        const todayIso = new Date().toLocaleDateString("en-CA");
                        const todayFormatted = formatInputDate(todayIso);
                        const todayDay = new Date(`${todayIso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long" });
                        setQuickSendTemplate(t);
                        setBroadcastIdemKey(crypto.randomUUID());
                        setParams({
                          date: todayFormatted,
                          day: todayDay,
                          ...(t.key === "ptm_invite" ? { timeSlot: "09:00 AM to 01:00 PM" } : {}),
                        });
                      }}
                      className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 w-full py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Send size={13} /> Send Message
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "logs" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-(--bg-card) border border-(--border) rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-(--bg) border-b border-(--border) font-semibold text-sm">
                Recent WhatsApp Broadcasts
              </div>
              <div className="divide-y divide-(--border)">
                {logs.length === 0 ? (
                  <p className="p-6 text-center text-xs text-(--text-muted)">No WhatsApp messages sent yet.</p>
                ) : logs.map(l => (
                  <div key={l.id} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-(--text)">{l.triggerKey} ({l.templateName})</p>
                      <p className="text-(--text-muted)">
                        Sent: {l.statusCounts?.sent || l.sentCount || 0} · Delivered: {l.statusCounts?.delivered || 0} · Read: {l.statusCounts?.read || 0} · Failed: {l.failedCount || 0}
                      </p>
                      {l.failedSample?.[0]?.error && (
                        <p className="text-red-500 mt-0.5 font-medium">
                          Error: {l.failedSample[0].error}
                        </p>
                      )}
                    </div>
                    <span className="font-semibold text-emerald-600">-{l.pointsUsed} pts</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-(--bg-card) border border-(--border) rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-(--bg) border-b border-(--border) font-semibold text-sm">
                WhatsApp Points Wallet History
              </div>
              <div className="divide-y divide-(--border)">
                {walletLogs.length === 0 ? (
                  <p className="p-6 text-center text-xs text-(--text-muted)">No wallet transactions yet.</p>
                ) : walletLogs.map(w => (
                  <div key={w.id} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-(--text)">{w.reason}</p>
                      <p className="text-(--text-muted)">By {w.actorName} · Balance: {w.balanceAfter} pts</p>
                    </div>
                    <span className={`font-semibold ${w.type === "credit" ? "text-emerald-600" : "text-(--danger)"}`}>
                      {w.type === "credit" ? `+${w.points}` : `-${w.points}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "principal" && (
          <div className="space-y-4">
            <div className="bg-(--bg-card) border border-(--border) rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600">
                  <Phone size={18} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-(--text)">Principal WhatsApp Numbers (Max 3)</p>
                  <p className="text-xs text-(--text-muted) font-medium">
                    Daily Automated Summaries · <strong className="text-emerald-600 font-bold">100% FREE (0 Wallet Points Charged)</strong>
                  </p>
                </div>
              </div>
              {editingPrincipalPhone ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = principalPhonesInput.map(p => p.trim()).filter(Boolean);
                    savePrincipalSettings({ ...principalSummary, phones: cleaned }, true, "phone");
                  }}
                  className="flex flex-col gap-2 w-full sm:w-auto"
                >
                  <div className="flex flex-col gap-2">
                    {principalPhonesInput.map((val, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="tel"
                          className="input h-9 w-full sm:w-48 text-sm font-medium"
                          placeholder={`Number ${idx + 1} (e.g. 9876543210)`}
                          value={val}
                          onChange={e => {
                            const next = [...principalPhonesInput];
                            next[idx] = e.target.value;
                            setPrincipalPhonesInput(next);
                          }}
                          disabled={savingPrincipal}
                        />
                        {principalPhonesInput.length > 1 && (
                          <button
                            type="button"
                            disabled={savingPrincipal}
                            onClick={() => setPrincipalPhonesInput(prev => prev.filter((_, i) => i !== idx))}
                            className="p-2 rounded-lg border border-(--border) text-(--text-muted) hover:text-red-600 hover:border-red-500/30 cursor-pointer"
                            title="Remove"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {principalPhonesInput.length < 3 && (
                      <button
                        type="button"
                        disabled={savingPrincipal}
                        onClick={() => setPrincipalPhonesInput(prev => [...prev, ""])}
                        className="px-3 py-1.5 rounded-lg border border-dashed border-emerald-600/40 text-emerald-700 hover:bg-emerald-500/10 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={13} /> Add Number
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingPrincipal}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {savingPrincipal && savingPrincipalKey === "phone" && <Loader2 size={13} className="animate-spin" />}
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={savingPrincipal}
                      onClick={() => {
                        setPrincipalPhonesInput(principalSummary.phones?.length ? principalSummary.phones : [""]);
                        setEditingPrincipalPhone(false);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-(--border) text-xs font-medium text-(--text-muted) cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {principalSummary.phones?.length > 0 ? (
                    principalSummary.phones.map((num, idx) => (
                      <span
                        key={idx}
                        className="px-3 py-1.5 rounded-xl bg-(--bg) border border-(--border) text-xs sm:text-sm font-semibold text-(--text) tabular-nums"
                      >
                        {num}
                      </span>
                    ))
                  ) : (
                    <span className="px-3.5 py-2 rounded-xl bg-(--bg) border border-(--border) text-sm font-semibold text-(--text-muted)">
                      Not Set
                    </span>
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrincipalPhonesInput(principalSummary.phones?.length ? [...principalSummary.phones] : [""]);
                        setEditingPrincipalPhone(true);
                      }}
                      className="px-3.5 py-2 rounded-lg border border-(--border) hover:bg-(--bg) text-xs font-semibold text-(--text) flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil size={13} /> Edit
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {principalTemplates.map(t => {
                const isAtt = t.key === "principal_attendance_summary";
                const toggleKey = isAtt ? "attendance" : "fee";
                const isOn = isAtt ? principalSummary.attendanceEnabled : principalSummary.feeEnabled;
                const isToggling = savingPrincipal && savingPrincipalKey === toggleKey;
                return (
                  <div key={t.key} className="bg-(--bg-card) border border-(--border) rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-700 border border-emerald-500/20 flex items-center gap-1.5">
                          <Clock size={12} /> {t.scheduleLabel}
                        </span>
                        <div className="flex items-center gap-2">
                          {isToggling && <Loader2 size={14} className="animate-spin text-emerald-600" />}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isOn}
                            disabled={!editable || savingPrincipal}
                            onClick={() =>
                              savePrincipalSettings(
                                {
                                  ...principalSummary,
                                  ...(isAtt ? { attendanceEnabled: !isOn } : { feeEnabled: !isOn }),
                                },
                                false,
                                toggleKey
                              )
                            }
                            className={`relative w-9 h-5 p-0 border-0 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${isOn ? "bg-emerald-600" : "bg-gray-300 dark:bg-gray-700"
                              }`}
                            aria-label={`Toggle ${t.label}`}
                          >
                            <span
                              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${isOn ? "left-[18px]" : "left-0.5"
                                }`}
                            />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold text-base text-(--text)">{t.label}</h3>
                        <span className={`text-[11px] font-semibold ${isToggling ? "text-(--text-muted)" : isOn ? "text-emerald-600" : "text-red-600"}`}>
                          {isToggling ? "Updating..." : isOn ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                      <div className="text-xs text-(--text) bg-emerald-500/5 border border-emerald-500/15 rounded-xl p-3 whitespace-pre-line leading-relaxed">
                        {t.headerText && (
                          <p className="font-bold text-(--text) text-[13px] mb-1">{t.headerText}</p>
                        )}
                        {renderFormatted(formatSample(t))}
                      </div>
                    </div>
                    <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-medium text-(--text-muted)">Auto-sends: Mon - Sat</span>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
                        FREE · 0 Points Charged
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "chat" && (
          <div ref={chatSectionRef} className="scroll-mt-4">
            <WhatsAppChatTab
              branch={branch}
              classData={classData}
              editable={editable}
              onUnreadCleared={() => setUnreadChats(c => Math.max(0, c - 1))}
            />
          </div>
        )}
      </div>

      {quickSendTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
              <h3 className="font-semibold text-base text-(--text)">Quick Send: {quickSendTemplate.label}</h3>
              <button onClick={() => setQuickSendTemplate(null)} className="text-xs text-(--text-muted)">Close</button>
            </div>
            <form onSubmit={handleSendBroadcast} className="p-5 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-(--bg) border border-(--border)">
                  <p className="text-(--text-muted) flex items-center gap-1"><Users size={12} /> Total Branch Students</p>
                  <p className="font-semibold text-sm text-(--text) mt-0.5">{totalStudents.toLocaleString()}</p>
                </div>
                <div className={`p-3 rounded-xl border ${whatsappPoints > 0 ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700" : "bg-(--danger)/10 border-(--danger)/20 text-(--danger)"}`}>
                  <p className="flex items-center gap-1"><Coins size={12} /> WhatsApp Points</p>
                  <p className="font-semibold text-sm mt-0.5">{whatsappPoints.toLocaleString()} avail</p>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">To Whom</label>
                <select className="input w-full h-10" value={targetType} onChange={e => setTargetType(e.target.value)}>
                  <option value="class">Class &amp; Section</option>
                  <option value="school">Whole School (Active Students)</option>
                </select>
              </div>
              {targetType === "class" && (
                <div className="grid grid-cols-2 gap-3">
                  <select
                    required
                    className="input h-10"
                    value={selectedClass}
                    onChange={e => {
                      setSelectedClass(e.target.value);
                      setSelectedSection("");
                    }}
                  >
                    <option value="">Select Class</option>
                    {classData?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select className="input h-10" value={selectedSection} onChange={e => setSelectedSection(e.target.value)}>
                    <option value="">All Sections</option>
                    {classData?.find(c => c.id === selectedClass)?.sections?.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {(quickSendTemplate.params || []).filter(p => !["schoolName", "studentName", "classSection", "day"].includes(p)).map(p => {
                const isDateField = ["date", "startDate", "reopenDate"].includes(p);
                return (
                  <div key={p} className="space-y-1">
                    <label className="text-xs font-medium text-(--text-muted) capitalize">{p.replace(/([A-Z])/g, " $1")}</label>
                    {isDateField ? (
                      <input
                        type="date"
                        required
                        className="input w-full h-10"
                        value={toInputDate(params[p] || "") || ""}
                        onChange={e => {
                          const iso = e.target.value;
                          const formatted = iso ? formatInputDate(iso) : "";
                          const dayName = iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long" }) : "";
                          setParams(prev => ({ ...prev, [p]: formatted, ...(p === "date" ? { day: dayName } : {}) }));
                        }}
                      />
                    ) : (
                      <input
                        required
                        className="input w-full h-10"
                        placeholder={quickSendTemplate.examples?.[p] ? `e.g. ${quickSendTemplate.examples[p]}` : ""}
                        value={params[p] || ""}
                        onChange={e => setParams(prev => ({ ...prev, [p]: e.target.value }))}
                      />
                    )}
                  </div>
                );
              })}
              <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Message Preview</p>
                {quickSendTemplate.headerText && (
                  <p className="text-[13px] font-bold text-(--text)">{quickSendTemplate.headerText}</p>
                )}
                <p className="text-xs text-(--text) whitespace-pre-line leading-relaxed">{renderFormatted(formatSample(quickSendTemplate))}</p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setQuickSendTemplate(null)} className="btn-outline">Cancel</button>
                <button
                  type="submit"
                  disabled={sending || whatsappPoints <= 0}
                  className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {sending ? "Sending..." : "Send WhatsApp"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {sendResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className={`p-5 border-b text-center space-y-1.5 ${sendResult.sentCount === 0 ? "bg-amber-500/10 border-amber-500/20" : "bg-emerald-500/10 border-emerald-500/20"}`}>
              {sendResult.sentCount === 0 ? (
                <AlertTriangle size={40} className="text-amber-600 mx-auto" />
              ) : (
                <CheckCircle size={40} className="text-emerald-600 mx-auto" />
              )}
              <h3 className="font-bold text-lg text-(--text)">
                {sendResult.sentCount === 0 ? "WhatsApp Dispatch Failed" : "WhatsApp Sent Successfully!"}
              </h3>
              <p className="text-xs text-(--text-muted)">{new Date().toLocaleString()}</p>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-(--bg) border border-(--border)">
                <div>
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Messages Sent</p>
                  <p className="font-bold text-lg text-emerald-600 tabular-nums">{sendResult.sentCount || 0}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Points Remaining</p>
                  <p className="font-bold text-lg text-(--text) tabular-nums">{Number(sendResult.remainingPoints || 0).toLocaleString()} pts</p>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Points Used</span>
                  <span className="font-semibold text-(--text)">{sendResult.pointsUsed || 0} pts</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Failed (Auto-Refunded)</span>
                  <span className={`font-semibold ${sendResult.failedCount > 0 ? "text-red-500" : "text-(--text)"}`}>{sendResult.failedCount || 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Skipped (No Phone)</span>
                  <span className="font-medium text-(--text)">{sendResult.skippedNoPhone || 0}</span>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-(--border) bg-(--bg)">
              <button type="button" onClick={() => setSendResult(null)} className="btn-primary w-full">Done</button>
            </div>
          </div>
        </div>
      )}

      {showRecharge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
              <div className="flex items-center gap-2">
                <Coins size={18} className="text-emerald-600" />
                <h3 className="font-semibold text-base text-(--text)">
                  {selectedPlan ? `Pay ₹${selectedPlan.price} via UPI` : "Recharge WhatsApp Points"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowRecharge(false);
                  setSelectedPlan(null);
                }}
                className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)"
              >
                <X size={18} />
              </button>
            </div>

            {!selectedPlan ? (
              <div className="p-5 space-y-4">
                <p className="text-xs font-medium text-(--text-muted)">
                  Select a WhatsApp Points pack below. Higher packs give a lower per-message rate.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {RECHARGE_PLANS.map(plan => (
                    <div
                      key={plan.id}
                      onClick={() => setSelectedPlan(plan)}
                      className={`p-4 rounded-2xl border cursor-pointer transition flex flex-col justify-between gap-3 ${plan.popular ? "border-emerald-500 bg-emerald-500/5 shadow-sm" : "border-(--border) bg-(--bg) hover:border-emerald-500/50"}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-(--text-muted)">{plan.name}</span>
                          {plan.popular && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-600 text-white">Popular</span>
                          )}
                        </div>
                        <p className="text-2xl font-bold text-(--text)">₹{plan.price}</p>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-700 text-xs font-semibold w-fit">
                          <Coins size={13} /> {plan.points.toLocaleString()} Points
                        </span>
                        <p className="text-xs font-medium text-(--text-muted)">{plan.rate}</p>
                      </div>
                      <button
                        type="button"
                        className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                      >
                        Pay ₹{plan.price}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-4 text-center">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-xs font-semibold">
                  {selectedPlan.name} · ₹{selectedPlan.price} for {selectedPlan.points.toLocaleString()} Points ({selectedPlan.rate})
                </div>
                <div className="flex justify-center">
                  <div className="p-3 bg-white rounded-2xl border border-(--border) shadow-xs">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(`upi://pay?pa=appitor@ybl&pn=Appitor&am=${selectedPlan.price}&cu=INR&tn=${`WhatsApp ${selectedPlan.points} Points`}`)}`}
                      alt="UPI Payment QR"
                      className="w-48 h-48 object-contain"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2">
                  <span className="px-3 py-1.5 rounded-lg bg-(--bg) border border-(--border) text-xs font-mono font-semibold text-(--text)">
                    appitor@ybl
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText("appitor@ybl");
                      toast.success("UPI ID copied!");
                    }}
                    className="btn-outline px-2.5 py-1.5 text-xs font-medium flex items-center gap-1"
                  >
                    <Copy size={13} /> Copy
                  </button>
                </div>
                <p className="text-xs font-medium text-(--text-muted) max-w-md mx-auto">
                  Scan using PhonePe, GPay, Paytm, or any UPI app to pay <strong>₹{selectedPlan.price}</strong>. Share the payment screenshot with Appitor support to credit <strong>{selectedPlan.points.toLocaleString()} points</strong>.
                </p>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-(--border)">
                  <button
                    type="button"
                    onClick={() => setSelectedPlan(null)}
                    className="btn-outline text-xs font-medium flex items-center gap-1.5"
                  >
                    <ArrowLeft size={14} /> Back to Plans
                  </button>
                  <div className="flex items-center gap-2">
                    <a
                      href={`upi://pay?pa=appitor@ybl&pn=Appitor&am=${selectedPlan.price}&cu=INR&tn=${encodeURIComponent(`WhatsApp ${selectedPlan.points} Points`)}`}
                      className="btn-outline text-xs font-medium"
                    >
                      Open UPI App
                    </a>
                    <button
                      type="button"
                      disabled={submittingRecharge}
                      onClick={handlePaymentDone}
                      className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {submittingRecharge ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                      {submittingRecharge ? "Submitting..." : "Payment Done"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {rechargeSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="p-5 bg-emerald-500/10 border-b border-emerald-500/20 text-center space-y-1.5">
              <CheckCircle size={40} className="text-emerald-600 mx-auto" />
              <h3 className="font-bold text-lg text-(--text) -mb-0">Payment Request Submitted!</h3>
              <p className="text-xs font-medium text-(--text-muted)">{new Date().toLocaleString()}</p>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-(--bg) border border-(--border)">
                <div>
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Amount Paid</p>
                  <p className="font-bold text-lg text-(--text) tabular-nums">₹{rechargeSuccess.plan.price}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Points Requested</p>
                  <p className="font-bold text-lg text-emerald-600 tabular-nums">+{rechargeSuccess.plan.points.toLocaleString()} pts</p>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-center space-y-1">
                <p className="text-sm font-semibold text-(--text)">
                  WhatsApp Points will be updated within <span className="text-emerald-600 font-bold">2-3 hours</span>
                </p>
                <p className="text-xs font-medium text-(--text-muted)">
                  Once your UPI payment is verified by our team, points will be credited automatically.
                </p>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-(--border) bg-(--bg)">
              <button type="button" onClick={() => setRechargeSuccess(null)} className="btn-primary w-full font-semibold">Done</button>
            </div>
          </div>
        </div>
      )}
    </RequirePermission>
  );
}
