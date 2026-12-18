"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  CheckSquare,
  Square,
  Trash2,
  Plus,
  User,
  Wallet,
  ShieldCheck,
  Info,
  CheckCircle,
  Printer,
  X,
  Sparkles,
  SlidersHorizontal,
  Bus,
  IndianRupee,
  Percent,
  MessageSquare,
  ChevronRight
} from "lucide-react";
import {
  collection,
  getDocs,
  getDoc,
  query,
  where,
  doc
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import secureAxios from "@/lib/secureAxios";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { canManage } from "@/lib/school/permissionUtils";
import { toast } from "react-toastify";
import { buildMonthsForSession } from "@/lib/school/fees/monthUtil";
import { resolveStudentMonthlyRows, resolveStudentOneTimeRows } from "@/lib/school/fees/feeResolver";
import { generateReceiptPDF } from "@/lib/exports/fees/receiptPdf";
import ReceiptScannerModal from "@/components/school/fees/ReceiptScannerModal";
import StudentOverrideModal from "@/components/school/fees/StudentOverrideModal";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

const PAY_MODES = [
  { id: "cash", label: "Cash" },
  { id: "upi", label: "UPI" },
  { id: "card", label: "Card" },
  { id: "netbanking", label: "Bank" },
  { id: "cheque", label: "Cheque" },
];

const PAY_REF_CONFIG = {
  upi: { label: "UPI Transaction ID (Optional)", shortLabel: "UPI Txn ID", placeholder: "e.g. UTR / UPI Ref No." },
  card: { label: "Card Transaction ID (Optional)", shortLabel: "Card Txn ID", placeholder: "e.g. RRN / Auth Code" },
  netbanking: { label: "Bank Transaction ID (Optional)", shortLabel: "Bank Ref / UTR", placeholder: "e.g. NEFT / IMPS / RTGS Ref" },
  cheque: { label: "Cheque Number (Optional)", shortLabel: "Cheque No", placeholder: "e.g. 6-digit Cheque No." },
};

export default function FeeCollectionPage() {
  const searchParams = useSearchParams();
  const urlAppId = searchParams.get("appId");
  const { schoolUser, setLoading, sessionList, currentSession, classData } = useSchool();
  const { branch, branchInfo } = useBranch();
  const [searchMode, setSearchMode] = useState("appId");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [sessionMeta, setSessionMeta] = useState(null);
  const [student, setStudent] = useState(null);
  const [heads, setHeads] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [studentProfile, setStudentProfile] = useState(null);
  const [dues, setDues] = useState([]);
  const [selectedMonths, setSelectedMonths] = useState([]);
  const [selectedOneTimeIds, setSelectedOneTimeIds] = useState([]);
  const [flexibleItems, setFlexibleItems] = useState([]);
  const [flexForm, setFlexForm] = useState({ headId: "", amount: "" });
  const [payment, setPayment] = useState({
    paidAmount: "",
    payType: "cash",
    paymentRefNo: "",
    discountType: "flat",
    discountValue: "",
    remark: "",
  });
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState(null);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [pdfOptions, setPdfOptions] = useState({ size: "1/2", copies: 2 });
  const [receiptDocToPrint, setReceiptDocToPrint] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showReceiptWaModal, setShowReceiptWaModal] = useState(false);
  const [autoSearchedAppId, setAutoSearchedAppId] = useState("");

  const getClassName = id => (id ? (classData?.find(c => c.id === id)?.name || id) : "");
  const getSectionName = (cid, sid) => (cid && sid ? (classData?.find(c => c.id === cid)?.sections?.find(s => s.id === sid)?.name || sid) : "");

  useEffect(() => {
    if (schoolUser && sessionList && currentSession) {
      setSessionId(currentSession);
      setSessionMeta(sessionList.find(s => s.id === currentSession));
    }
  }, [schoolUser, sessionList, currentSession]);

  const loadConfig = async () => {
    if (!branch) return;
    const res = await secureAxios.get(`/api/school/fees/setup?branch=${branch}`);
    setHeads(res.data.heads || []);
    setRoutes(res.data.routes || []);
    return res.data;
  };

  useEffect(() => {
    if (branch && schoolUser) {
      loadConfig().catch(() => { });
    }
  }, [branch, schoolUser]);

  useEffect(() => {
    if (urlAppId && branch && schoolUser && sessionId && autoSearchedAppId !== urlAppId) {
      setAutoSearchedAppId(urlAppId);
      setSearchQuery(urlAppId);
      searchStudent(urlAppId);
    }
  }, [urlAppId, branch, schoolUser, sessionId]);

  const loadStudentData = async (s) => {
    setLoading(true);
    setStudent(s);
    setSearchResults([]);
    setSelectedMonths([]);
    setSelectedOneTimeIds([]);
    setFlexibleItems([]);
    try {
      const [dSnap, pSnap] = await Promise.all([
        getDocs(query(
          collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "dues", "items"),
          where("studentId", "==", s.id),
          where("sessionId", "==", sessionId)
        )),
        getDoc(doc(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "student_profiles", "items", `${s.id}_${sessionId}`)),
      ]);
      setDues(dSnap.docs.map(d => d.data()));
      const prof = pSnap.exists() ? pSnap.data() : null;
      setStudentProfile(prof);
      setPayment({
        paidAmount: "",
        payType: "cash",
        paymentRefNo: "",
        discountType: prof?.discount?.type || "flat",
        discountValue: prof?.discount?.value ? String(prof.discount.value) : "",
        remark: prof?.discount?.reason ? `Discount: ${prof.discount.reason}` : "",
      });
    } catch (err) {
      toast.error("Failed to load student fees");
    } finally {
      setLoading(false);
    }
  };

  const searchStudent = async (termInput) => {
    const raw = (termInput ?? searchQuery).trim().toUpperCase();
    if (!raw) return;
    if (!sessionId) {
      toast.error("Please select academic session");
      return;
    }
    const bCode = String(branchInfo?.appitorCode || "").trim().toUpperCase();
    const formattedId = bCode && !raw.startsWith(bCode) ? `${bCode}${raw}` : raw;
    setSearchQuery(formattedId);
    setLoading(true);
    setStudent(null);
    setSearchResults([]);
    try {
      const studentsCol = collection(db, "schools", schoolUser.schoolId, "branches", branch, "students");
      const appSnap = await getDocs(query(studentsCol, where("appId", "==", formattedId)));
      if (appSnap.empty) {
        toast.error(`No student found with App ID ${formattedId}`);
        return;
      }
      await loadStudentData({ id: appSnap.docs[0].id, ...appSnap.docs[0].data() });
    } catch (err) {
      toast.error("Search failed");
    } finally {
      setLoading(false);
    }
  };

  const topRef = useRef(null);

  const scrollPageToTop = () => {
    topRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "instant" });
    }
  };

  const searchByClass = async () => {
    if (!selectedClass || !selectedSection) {
      toast.error("Please select both Class and Section");
      return;
    }
    if (!sessionId) {
      toast.error("Please select academic session");
      return;
    }
    setLoading(true);
    setStudent(null);
    setSearchResults([]);
    try {
      const studentsCol = collection(db, "schools", schoolUser.schoolId, "branches", branch, "students");
      const rosterRef = doc(db, "schools", schoolUser.schoolId, "branches", branch, "meta", `${selectedClass}_${selectedSection}_${sessionId}`);
      const [snap, rosterSnap] = await Promise.all([
        getDocs(query(studentsCol, where("className", "==", selectedClass), where("section", "==", selectedSection))),
        getDoc(rosterRef),
      ]);
      const rollMap = {};
      if (rosterSnap.exists()) {
        (rosterSnap.data().students || []).forEach(r => {
          if (r.uid) rollMap[r.uid] = r.rollNo;
        });
      }
      const list = snap.docs
        .map(d => {
          const data = d.data();
          return {
            id: d.id,
            ...data,
            rollNo: data.rollNo ?? rollMap[d.id] ?? "",
          };
        })
        .sort((a, b) => {
          const ra = parseInt(a.rollNo, 10);
          const rb = parseInt(b.rollNo, 10);
          const na = Number.isNaN(ra) ? 999999 : ra;
          const nb = Number.isNaN(rb) ? 999999 : rb;
          if (na !== nb) return na - nb;
          return String(a.name || "").localeCompare(String(b.name || ""));
        });
      if (list.length === 0) {
        toast.info("No students found in this Class & Section");
      }
      setSearchResults(list);
    } catch (err) {
      toast.error("Failed to fetch class students");
    } finally {
      setLoading(false);
    }
  };

  const handlePayFromList = (s) => {
    scrollPageToTop();
    setSearchMode("appId");
    setSearchQuery(s.appId);
    setTimeout(() => searchStudent(s.appId), 20);
  };

  const MONTHS = useMemo(() => buildMonthsForSession(sessionMeta), [sessionMeta]);
  const monthRows = useMemo(
    () => resolveStudentMonthlyRows({ student, heads, profile: studentProfile, dues, months: MONTHS }),
    [student, heads, studentProfile, dues, MONTHS]
  );
  const oneTimeRows = useMemo(
    () => resolveStudentOneTimeRows({ student, heads, profile: studentProfile, dues }),
    [student, heads, studentProfile, dues]
  );
  const flexibleHeads = useMemo(
    () => heads.filter(h => h.active !== false && (h.pricingMode === "on_demand" || h.billingCycle === "on_demand")),
    [heads]
  );

  const step2Items = useMemo(() => {
    const monthItems = selectedMonths.map(m => ({
      id: m.key,
      key: m.key,
      label: `Monthly Fee (${m.label})`,
      amount: m.due,
      type: "month",
      headsSnapshot: m.breakdown.map(b => ({ headId: b.headId, headName: b.headName, amount: b.amount })),
    }));
    const oneTimeItems = oneTimeRows
      .filter(r => selectedOneTimeIds.includes(r.periodKey) && r.due > 0)
      .map(r => ({
        id: r.periodKey,
        key: r.periodKey,
        label: r.headName,
        amount: r.due,
        type: "month",
        headsSnapshot: [{ headId: r.headId, headName: r.headName, amount: r.total }],
      }));
    return [...monthItems, ...oneTimeItems, ...flexibleItems];
  }, [selectedMonths, oneTimeRows, selectedOneTimeIds, flexibleItems]);

  const payable = step2Items.reduce((s, i) => s + i.amount, 0);
  const discountAmount = payment.discountType === "percent"
    ? (payable * Number(payment.discountValue || 0)) / 100
    : Number(payment.discountValue || 0);
  const netPayable = Math.max(0, payable - discountAmount);
  const finalDue = Math.max(0, netPayable - Number(payment.paidAmount || 0));

  useEffect(() => {
    if (payable > 0) {
      setPayment(prev => ({ ...prev, paidAmount: String(Math.max(0, payable - discountAmount)) }));
    } else {
      setPayment(prev => ({ ...prev, paidAmount: "" }));
    }
  }, [payable, discountAmount]);

  const dueMonths = useMemo(() => monthRows.filter(m => m.due > 0), [monthRows]);

  const checkoutBreakdown = useMemo(() => {
    const map = new Map();
    let totalSnapshot = 0;
    step2Items.forEach(item => {
      if (item.type === "month" && Array.isArray(item.headsSnapshot)) {
        item.headsSnapshot.forEach(h => {
          const amt = Number(h.amount || 0);
          totalSnapshot += amt;
          map.set(h.headName, (map.get(h.headName) || 0) + amt);
        });
      } else {
        const amt = Number(item.amount || 0);
        totalSnapshot += amt;
        map.set(item.label, (map.get(item.label) || 0) + amt);
      }
    });
    const rows = Array.from(map.entries()).map(([name, amount]) => ({ name, amount }));
    const alreadyPaid = Math.max(0, totalSnapshot - payable);
    return { rows, alreadyPaid };
  }, [step2Items, payable]);

  const addFlexible = () => {
    const head = heads.find(h => h.id === flexForm.headId);
    if (!head || !flexForm.amount) return;
    setFlexibleItems(prev => [
      ...prev,
      { id: Date.now(), headId: head.id, label: head.name, amount: Number(flexForm.amount), type: "flexible" },
    ]);
    setFlexForm({ headId: "", amount: "" });
  };

  const handleApplyScanned = (scanned) => {
    const matchedMonthKeys = new Set((scanned.matchedMonths || []).map(m => m.key));
    setSelectedMonths(monthRows.filter(m => matchedMonthKeys.has(m.key) && m.due > 0));
    const oneTimeKeys = (scanned.matchedOneTime || []).map(o => o.periodKey);
    setSelectedOneTimeIds(prev => Array.from(new Set([...prev, ...oneTimeKeys])));
    const flexToAdd = (scanned.matchedFlexible || []).map((f, idx) => ({
      id: Date.now() + idx,
      headId: f.headId,
      label: f.headName,
      amount: Number(f.amount || 0),
      type: "flexible",
    }));
    if (flexToAdd.length > 0) setFlexibleItems(prev => [...prev, ...flexToAdd]);
    const remarkParts = [];
    if (scanned.receiptRef) remarkParts.push(`Ref: ${scanned.receiptRef}`);
    if (scanned.date) remarkParts.push(`Date: ${scanned.date}`);
    setPayment(prev => ({
      ...prev,
      paidAmount: scanned.paidAmount ? String(scanned.paidAmount) : prev.paidAmount,
      payType: scanned.payType || prev.payType,
      discountValue: scanned.discountValue ? String(scanned.discountValue) : prev.discountValue,
      remark: remarkParts.length ? remarkParts.join(" | ") : prev.remark,
    }));
    toast.success("Receipt details applied! Review and save payment.");
  };

  const triggerSavePayment = () => {
    if (!student || payable <= 0 || !payment.paidAmount) return;
    if (Number(payment.paidAmount) > netPayable) {
      toast.error(`Paid amount cannot exceed net payable (₹${netPayable})`);
      return;
    }
    const totalFlexible = flexibleItems.reduce((s, f) => s + Number(f.amount), 0);
    if (Number(payment.paidAmount) + discountAmount < totalFlexible) {
      toast.error(`Paid amount + discount must cover ad-hoc fees (₹${totalFlexible})`);
      return;
    }
    const key = typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    setIdempotencyKey(key);
    setShowConfirmModal(true);
  };

  const savePayment = async () => {
    if (submitting) return;
    setSubmitting(true);
    setShowConfirmModal(false);
    setLoading(true);
    try {
      const res = await secureAxios.post("/api/school/fees/collect", {
        branch,
        branchInfo,
        appId: student.appId,
        studentId: student.id,
        studentName: student.name || "",
        className: student.className || "",
        section: student.section || "",
        sessionId,
        months: step2Items.filter(i => i.type === "month"),
        flexibleItems,
        payment,
        idempotencyKey,
      });
      setSavedReceipt({
        receiptNo: res.data.receiptNo,
        paymentId: res.data.paymentId,
        publicCode: res.data.publicCode,
        paidAmount: Number(payment.paidAmount),
        netPayable,
        discountAmount,
        balanceDue: finalDue,
        payType: payment.payType,
        paymentRefNo: payment.payType !== "cash" ? payment.paymentRefNo.trim() : "",
        remark: payment.remark,
        items: step2Items.map(i => ({ label: i.label, amount: i.amount })),
        collectedAt: new Date().toLocaleString(),
        studentId: student.id,
        appId: student.appId,
        studentName: student.name,
        className: student.className,
        section: student.section,
      });
      setShowSuccessModal(true);
      toast.success("Fee Submitted!");
    } catch (err) {
      toast.error("Failed: " + (err?.response?.data?.message || err.message));
    } finally {
      setSubmitting(false);
      setLoading(false);
    }
  };

  const handleCloseSuccess = () => {
    setShowSuccessModal(false);
    setSavedReceipt(null);
    scrollPageToTop();
    if (student) {
      setTimeout(() => loadStudentData(student), 20);
    }
  };

  const handlePrintRequest = async () => {
    setLoading(true);
    try {
      const q = query(
        collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "payments", "items"),
        where("receiptNo", "==", savedReceipt.receiptNo)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        setReceiptDocToPrint(snap.docs[0].data());
        setShowDownloadModal(true);
      } else {
        toast.error("Receipt not found in database.");
      }
    } catch (e) {
      toast.error("Failed to load receipt details.");
    } finally {
      setLoading(false);
    }
  };

  const confirmDownload = () => {
    if (!receiptDocToPrint || !savedReceipt) return;
    generateReceiptPDF({
      receipt: receiptDocToPrint,
      student: {
        ...savedReceipt,
        name: student.name,
        fatherName: student.fatherName,
        className: getClassName(student.className),
        sectionName: getSectionName(student.className, student.section),
      },
      schoolUser,
      branchInfo,
      options: pdfOptions,
    });
    setShowDownloadModal(false);
  };

  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const editable = canManage(schoolUser, "fee.operations.manage", currentPlan);

  return (
    <RequirePermission permission="fee.operations.view">
      <div className="max-w-7xl mx-auto space-y-4 pb-6">
        <div ref={topRef} className="scroll-mt-4 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <Wallet size={18} />
            </div>
            <div>
              <h1 className="text-base font-semibold text-(--text)">Fee Counter</h1>
              <p className="text-xs font-medium text-(--text-muted)">
                Search by App ID or Class &amp; Section to collect fees.
              </p>
            </div>
          </div>

          <div className="pt-1 pb-4 border-b-2 border-dashed border-(--border) flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium text-(--text-muted)">Search By</label>
              <div className="flex h-10 p-1 rounded-lg bg-(--bg-card) border border-(--border)">
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode("appId");
                    setSearchResults([]);
                  }}
                  className={`px-3 rounded-md text-xs font-medium transition cursor-pointer ${searchMode === "appId" ? "bg-(--primary) text-white" : "text-(--text-muted) hover:text-(--text)"}`}
                >
                  App ID
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode("class");
                    setStudent(null);
                  }}
                  className={`px-3 rounded-md text-xs font-medium transition cursor-pointer ${searchMode === "class" ? "bg-(--primary) text-white" : "text-(--text-muted) hover:text-(--text)"}`}
                >
                  Class-Wise
                </button>
              </div>
            </div>

            {searchMode === "appId" ? (
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Student App ID</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)" />
                    <input
                      className="input w-full h-10 pl-9 uppercase font-semibold text-sm"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value.toUpperCase())}
                      placeholder={branchInfo?.appitorCode ? `e.g. ${branchInfo.appitorCode}25001 or 25001` : "Enter App ID..."}
                      onKeyDown={e => e.key === "Enter" && searchStudent(searchQuery)}
                    />
                  </div>
                  <button className="btn-primary h-10 px-3.5 text-sm flex items-center justify-center gap-1.5" onClick={() => searchStudent(searchQuery)}>
                    <Search size={14} /> Find
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap sm:flex-nowrap gap-2 items-end">
                <div className="space-y-1 w-36">
                  <label className="text-xs font-medium text-(--text-muted)">Class</label>
                  <select
                    className="input w-full h-10 text-sm"
                    value={selectedClass}
                    onChange={e => {
                      setSelectedClass(e.target.value);
                      setSelectedSection("");
                      setSearchResults([]);
                    }}
                  >
                    <option value="">Select Class</option>
                    {classData?.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 w-36">
                  <label className="text-xs font-medium text-(--text-muted)">Section</label>
                  <select
                    className="input w-full h-10 text-sm"
                    value={selectedSection}
                    disabled={!selectedClass}
                    onChange={e => {
                      setSelectedSection(e.target.value);
                      setSearchResults([]);
                    }}
                  >
                    <option value="">Select Section</option>
                    {classData?.find(c => c.id === selectedClass)?.sections?.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <button className="btn-primary h-10 px-3.5 text-sm flex items-center justify-center gap-1.5" onClick={searchByClass}>
                  <Search size={14} /> List
                </button>
              </div>
            )}

            <div className="flex-1"></div>
            <div className="sm:w-36 space-y-1">
              <label className="text-xs font-medium text-(--text-muted)">Session</label>
              <select
                className="input w-full h-10 font-semibold text-sm"
                value={sessionId || ""}
                onChange={e => {
                  const id = e.target.value;
                  setSessionId(id);
                  setSessionMeta(sessionList?.find(s => s.id === id));
                  setStudent(null);
                }}
              >
                {sessionList?.map(s => (
                  <option key={s.id} value={s.id}>{s.id}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {searchResults.length > 0 && (
          <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
            <div className="px-5 py-3 bg-(--bg) border-b border-(--border) flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-(--text)">
                  {getClassName(selectedClass)} - {getSectionName(selectedClass, selectedSection)}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-(--primary-soft) text-(--primary)">
                  {searchResults.length} Students
                </span>
              </div>
              <span className="text-xs font-medium text-(--text-muted)">Sorted by Roll No</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left whitespace-nowrap">
                <thead>
                  <tr className="bg-(--bg-soft) border-b border-(--border)">
                    <th className="px-5 py-3.5 font-semibold text-(--text-muted)">Roll No</th>
                    <th className="px-5 py-3.5 font-semibold text-(--text-muted)">Student</th>
                    <th className="px-5 py-3.5 font-semibold text-(--text-muted)">Father / Guardian</th>
                    <th className="px-5 py-3.5 font-semibold text-(--text-muted)">Contact</th>
                    <th className="text-right px-5 py-3.5 font-semibold text-(--text-muted)">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {searchResults.map(s => (
                    <tr key={s.id} className="hover:bg-(--bg)/50 transition-colors">
                      <td className="px-5 py-3 font-mono font-semibold text-(--text)">
                        {s.rollNo ? String(s.rollNo).padStart(2, "0") : "--"}
                      </td>
                      <td className="px-5 py-3">
                        <div className="uppercase font-semibold font-mono text-xs text-(--primary)">{s.appId || "--"}</div>
                        <div className="font-semibold capitalize text-(--text)">{s.name || "--"}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="capitalize font-medium text-(--text)">{s.fatherName || s.guardianName || "--"}</div>
                        {s.motherName && (
                          <div className="text-xs capitalize font-medium text-(--text-muted)">Mother: {s.motherName}</div>
                        )}
                      </td>
                      <td className="px-5 py-3 font-mono text-sm font-semibold text-(--text-muted)">
                        {s.phone || s.fatherPhone || s.mobile || "--"}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handlePayFromList(s)}
                          className="btn-primary gap-1 py-2 px-4 text-xs font-semibold cursor-pointer"
                        >
                          <ChevronRight size={16} /> Collect Fee
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!student && searchResults.length === 0 && (
          <div className="bg-(--status-m-bg) border border-(--status-m-border) rounded-2xl p-6 flex items-start gap-4">
            <div className="bg-(--status-m-text)/10 p-3 rounded-full text-(--status-m-text) shrink-0">
              <Info size={22} />
            </div>
            <div className="text-sm text-(--status-m-text) space-y-1.5">
              <h3 className="font-semibold text-base">Quick 1-Screen Fee Collection</h3>
              <p className="leading-relaxed opacity-90">
                Search any student above. Their Class fee plan, Transport route, and Discounts load automatically - or click <strong>Scan Fee Receipt</strong> to auto-fill from a paper or UPI receipt photo.
              </p>
            </div>
          </div>
        )}

        {student && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 space-y-4">
              {heads.length === 0 && (
                <div className="p-3 rounded-xl bg-(--status-a-bg) border border-(--status-a-border) text-(--status-a-text) text-xs">
                  No fee heads configured for this branch yet. Visit <strong>Fee Setup</strong> to configure class rates.
                </div>
              )}

              <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-(--bg) border-b border-(--border) flex flex-wrap justify-between items-center gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-(--text)">Monthly Dues</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-(--primary-soft) text-(--primary) font-medium">
                      {selectedMonths.length} selected
                    </span>
                  </div>
                  {dueMonths.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedMonths(dueMonths)}
                        className="text-xs px-2.5 py-1 font-medium bg-(--bg-card) rounded-md border border-(--border) hover:border-(--primary) hover:text-(--primary) transition"
                      >
                        Select All Due ({dueMonths.length})
                      </button>
                      {selectedMonths.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedMonths([])}
                          className="text-xs px-2 py-1 font-medium bg-(--bg-card) rounded-md border border-(--border) text-(--text-muted) hover:text-(--text)"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="divide-y divide-(--border)">
                  {monthRows.map(m => {
                    const isSelected = selectedMonths.some(x => x.key === m.key);
                    const isPaid = m.total > 0 && m.due === 0;
                    const disabled = isPaid || m.due <= 0;
                    return (
                      <div
                        key={m.key}
                        onClick={() => {
                          if (!disabled) {
                            setSelectedMonths(prev =>
                              isSelected ? prev.filter(x => x.key !== m.key) : [...prev, m]
                            );
                          }
                        }}
                        className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm transition ${disabled ? "opacity-65 cursor-default" : "cursor-pointer hover:bg-(--bg)/60"
                          } ${isSelected ? "bg-(--primary-soft)/25" : ""}`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="shrink-0">
                            {isPaid ? (
                              <ShieldCheck className="text-emerald-600" size={17} />
                            ) : m.due > 0 ? (
                              <span className={isSelected ? "text-(--primary)" : "text-(--text-muted)"}>
                                {isSelected ? <CheckSquare size={17} /> : <Square size={17} />}
                              </span>
                            ) : (
                              <Square size={17} className="text-(--border)" />
                            )}
                          </div>
                          <span className="font-medium text-(--text) w-32 shrink-0">{m.label}</span>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {m.breakdown.length > 0 ? m.breakdown.map(b => (
                              <span
                                key={b.headId}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-(--bg) border border-(--border) text-[11px] font-medium text-(--text-muted)"
                              >
                                <span>{b.headName}</span>
                                <span className="text-(--text) tabular-nums">₹{b.amount}</span>
                              </span>
                            )) : (
                              <span className="text-xs font-medium text-(--text-muted)">No fee</span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 pl-7 sm:pl-0">
                          {isPaid ? (
                            <span className="text-xs font-medium px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                              Paid
                            </span>
                          ) : m.due > 0 ? (
                            <div className="inline-flex items-center gap-2">
                              {m.paid > 0 && (
                                <>
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                    Paid ₹{m.paid}
                                  </span>
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 border border-amber-500/20">
                                    Due
                                  </span>
                                </>
                              )}
                              <span className="font-semibold text-(--text) tabular-nums">₹{m.due}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-(--text-muted)">—</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {oneTimeRows.length > 0 && (
                <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-(--bg) border-b border-(--border) flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm text-(--text)">One-Time & Multi-Term Fees</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-(--primary-soft) text-(--primary) font-medium">
                        {selectedOneTimeIds.length} selected
                      </span>
                    </div>
                    {oneTimeRows.some(r => r.due > 0) && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedOneTimeIds(oneTimeRows.filter(r => r.due > 0).map(r => r.periodKey))}
                          className="text-xs font-medium px-2.5 py-1 bg-(--bg-card) rounded-md border border-(--border) hover:border-(--primary) hover:text-(--primary) transition"
                        >
                          Select All Due ({oneTimeRows.filter(r => r.due > 0).length})
                        </button>
                        {selectedOneTimeIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedOneTimeIds([])}
                            className="text-xs font-medium px-2 py-1 bg-(--bg-card) rounded-md border border-(--border) text-(--text-muted) hover:text-(--text)"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {oneTimeRows.map(r => {
                      const checked = selectedOneTimeIds.includes(r.periodKey);
                      const isPaid = r.due <= 0;
                      return (
                        <button
                          key={r.periodKey}
                          type="button"
                          disabled={isPaid}
                          onClick={() =>
                            setSelectedOneTimeIds(prev =>
                              checked ? prev.filter(x => x !== r.periodKey) : [...prev, r.periodKey]
                            )
                          }
                          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm transition text-left ${isPaid
                            ? "opacity-75 border-(--border) bg-(--bg)/40 cursor-default"
                            : checked
                              ? "cursor-pointer border-(--primary) bg-(--primary-soft)/35 ring-1 ring-(--primary)/20"
                              : "cursor-pointer border-(--border) hover:border-(--primary)/50 hover:bg-(--bg)/60"
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {isPaid ? (
                              <ShieldCheck size={17} className="text-green-500 shrink-0" />
                            ) : (
                              <span className={checked ? "text-(--primary) shrink-0" : "text-(--text-muted) shrink-0"}>
                                {checked ? <CheckSquare size={17} /> : <Square size={17} />}
                              </span>
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-(--text) truncate">{r.headName}</p>
                              <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium">
                                <span className="text-(--text-muted)">Total ₹{r.total}</span>
                                {r.paid > 0 && (
                                  <>
                                    <span className="text-(--border)">•</span>
                                    <span className="text-emerald-600">Paid ₹{r.paid}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          {isPaid ? (
                            <span className="text-xs font-medium px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 shrink-0">
                              Paid
                            </span>
                          ) : (
                            <div className="flex items-center gap-2 shrink-0">
                              {r.paid > 0 && (
                                <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 border border-amber-500/20">
                                  Due
                                </span>
                              )}
                              <span className="font-semibold text-(--text) tabular-nums">₹ {r.due}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {editable && (
                <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-(--bg) border-b border-(--border) flex items-center justify-between">
                    <span className="font-medium text-sm text-(--text)">Ad-hoc / Fine / Other Fee</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-(--primary-soft) text-(--primary) font-medium">
                      {flexibleItems.length} added
                    </span>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
                      <div className="flex-1 space-y-1">
                        <label className="text-xs font-medium text-(--text-muted)">Fee Head</label>
                        <select
                          className="input w-full h-10 text-sm"
                          value={flexForm.headId}
                          onChange={e => setFlexForm(p => ({ ...p, headId: e.target.value }))}
                        >
                          <option value="">Select Fee Head...</option>
                          {heads.filter(h => h.active !== false).map(h => (
                            <option key={h.id} value={h.id}>{h.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="w-full sm:w-36 space-y-1">
                        <label className="text-xs font-medium text-(--text-muted)">Amount (₹)</label>
                        <div className="relative">
                          <IndianRupee size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)" />
                          <input
                            type="number"
                            min="0"
                            className="input w-full h-10 pl-8 text-sm font-medium"
                            placeholder="0"
                            value={flexForm.amount}
                            onChange={e => setFlexForm(p => ({ ...p, amount: e.target.value }))}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={addFlexible}
                        className="btn-primary h-10 px-5 rounded-lg text-sm font-medium flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Plus size={15} /> Add Fee
                      </button>
                    </div>
                    {flexibleItems.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {flexibleItems.map(item => (
                          <div key={item.id} className="flex items-center justify-between text-sm px-3.5 py-2.5 rounded-xl bg-(--bg) border border-(--border)">
                            <span className="font-medium text-(--text) truncate">{item.label}</span>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="font-semibold tabular-nums text-(--text)">₹{item.amount}</span>
                              <button
                                type="button"
                                onClick={() => setFlexibleItems(prev => prev.filter(f => f.id !== item.id))}
                                className="p-1.5 rounded-lg text-(--danger) bg-(--danger)/5 hover:bg-(--danger)/15 transition cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-4 space-y-4">
              <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
                <div className="flex items-center justify-between bg-(--bg) px-4 py-2.5 border-b border-(--border)">
                  <span className="flex items-center gap-2 text-sm font-medium text-(--text)">
                    <User size={15} className="text-(--primary)" /> Student
                  </span>
                  <span className="text-xs font-medium px-2 py-0.5 rounded bg-(--primary-soft) text-(--primary)">
                    {student.appId}
                  </span>
                </div>
                <div className="p-4 space-y-1.5 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-(--text-muted)">Name</span>
                    <span className="font-medium capitalize text-(--text)">{student.name}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-(--text-muted)">Class & Section</span>
                    <span className="text-(--text)">{getClassName(student.className)} - {getSectionName(student.className, student.section)}</span>
                  </div>
                  {studentProfile?.transport?.enabled && (
                    <div className="flex justify-between items-center">
                      <span className="text-(--text-muted) flex items-center gap-1"><Bus size={13} /> Transport</span>
                      <span className="font-medium text-(--primary)">
                        {studentProfile.transport.routeName || "Custom"} (₹{studentProfile.transport.amount}/mo)
                      </span>
                    </div>
                  )}
                  {editable && (
                    <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-(--border)">
                      <button
                        type="button"
                        onClick={() => toast.info("Scan Receipt feature will be added soon!")}
                        className="h-9 px-3 rounded-md bg-(--primary-soft)/80 hover:bg-(--primary)/15 border border-(--primary)/30 text-(--primary) text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Sparkles size={14} fill="var(--primary)" /> Scan Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowOverrideModal(true)}
                        className="h-9 px-3 rounded-md bg-(--bg) hover:bg-(--border)/30 border border-(--border) text-(--text) text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Bus size={14} className="text-(--primary)" /> Transport Fee
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden">
                <div className="bg-(--bg) px-4 py-2.5 border-b border-(--border) flex items-center justify-between text-xs">
                  <span className="font-medium text-(--text) text-sm">Checkout</span>
                  <span className="text-(--text-muted)">{step2Items.length} items</span>
                </div>
                <div className="p-4 space-y-3.5 text-sm">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-(--text-muted)">Discount</label>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        className="input h-10 text-sm font-medium"
                        value={payment.discountType}
                        onChange={e => setPayment(p => ({ ...p, discountType: e.target.value }))}
                      >
                        <option value="flat">Flat (₹)</option>
                        <option value="percent">Percent (%)</option>
                      </select>
                      <div className="relative">
                        {payment.discountType === "percent" ? (
                          <Percent size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-(--text-muted)" />
                        ) : (
                          <IndianRupee size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-(--text-muted)" />
                        )}
                        <input
                          type="number"
                          min="0"
                          className="input w-full h-10 pl-7 text-sm font-medium text-right"
                          placeholder="0"
                          value={payment.discountValue}
                          onChange={e => setPayment(p => ({ ...p, discountValue: e.target.value }))}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-(--text-muted)">Payment Mode</label>
                    <div className="grid grid-cols-5 gap-1">
                      {PAY_MODES.map(m => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPayment(p => ({ ...p, payType: m.id, ...(m.id === "cash" ? { paymentRefNo: "" } : {}) }))}
                          className={`py-1.5 rounded-md text-[11px] font-medium border transition cursor-pointer ${payment.payType === m.id
                            ? "border-(--primary) bg-(--primary) text-white"
                            : "border-(--border) bg-(--bg)/50 text-(--text-muted) hover:text-(--text)"
                            }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-(--text)">Paid Amount (₹)</label>
                    <div className="flex gap-2 items-center">
                      <div className="relative flex-1">
                        <IndianRupee size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-(--primary) stroke-[2px]" />
                        <input
                          type="number"
                          min="0"
                          className="input tracking-tight w-full h-10 pl-9 font-semibold text-md border-(--primary)/60 bg-(--primary-soft)/10 text-(--text) focus:border-(--primary) focus:ring-2 focus:ring-(--primary)/20"
                          placeholder="0"
                          value={payment.paidAmount}
                          onChange={e => setPayment(p => ({ ...p, paidAmount: e.target.value }))}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={netPayable <= 0}
                        onClick={() => setPayment(p => ({ ...p, paidAmount: String(netPayable) }))}
                        className="h-10 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 text-xs font-semibold whitespace-nowrap transition cursor-pointer shadow-xs"
                      >
                        Pay Full
                      </button>
                    </div>
                  </div>

                  {payment.payType !== "cash" && PAY_REF_CONFIG[payment.payType] && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-(--text-muted)">
                        {PAY_REF_CONFIG[payment.payType].label}
                      </label>
                      <input
                        className="input w-full h-10 text-xs"
                        placeholder={PAY_REF_CONFIG[payment.payType].placeholder}
                        value={payment.paymentRefNo}
                        onChange={e => setPayment(p => ({ ...p, paymentRefNo: e.target.value }))}
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-(--text-muted)">Remark / Ref (Optional)</label>
                    <input
                      className="input w-full h-10 text-xs"
                      placeholder="Receipt ref or note"
                      value={payment.remark}
                      onChange={e => setPayment(p => ({ ...p, remark: e.target.value }))}
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-2 text-[13px] font-medium">
                    {checkoutBreakdown.rows.length === 0 ? (
                      <div className="flex justify-between text-(--text-muted)">
                        <span>No fees selected</span>
                        <span className="tabular-nums">₹0.00</span>
                      </div>
                    ) : (
                      checkoutBreakdown.rows.map(row => (
                        <div key={row.name} className="flex justify-between items-center text-(--text-muted)">
                          <span>{row.name}</span>
                          <span className="text-(--text) tabular-nums">₹{row.amount.toLocaleString()}</span>
                        </div>
                      ))
                    )}
                    {checkoutBreakdown.alreadyPaid > 0 && (
                      <div className="flex justify-between items-center text-(--text-muted)">
                        <span>Previously Paid</span>
                        <span className="tabular-nums">-₹{checkoutBreakdown.alreadyPaid.toLocaleString()}</span>
                      </div>
                    )}
                    {discountAmount > 0 && (
                      <div className="flex justify-between items-center text-emerald-600">
                        <span>Discount</span>
                        <span className="tabular-nums">-₹{discountAmount.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="pt-2.5 mt-1 border-t border-(--border) flex justify-between items-baseline">
                      <span className="text-sm font-bold text-(--text)">Total</span>
                      <span className="text-lg font-bold text-(--primary) tabular-nums">₹{netPayable.toLocaleString()}</span>
                    </div>
                    <div className="pt-2.5 border-t border-(--border) space-y-2 text-sm">
                      <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 font-semibold">
                        <span>Received</span>
                        <span className="tabular-nums">₹{Number(payment.paidAmount || 0).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-(--danger)/10 text-(--danger) font-semibold">
                        <span>Balance Due</span>
                        <span className="tabular-nums">₹{finalDue.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  {editable && (
                    <button
                      type="button"
                      disabled={payable <= 0 || !payment.paidAmount}
                      onClick={triggerSavePayment}
                      className="btn-primary w-full h-11 rounded-xl font-semibold text-sm flex items-center justify-center gap-2"
                    >
                      <CheckCircle size={16} /> Collect &amp; Save Fee
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
              <div className="flex items-center gap-2">
                <CheckCircle size={18} className="text-(--primary)" />
                <h3 className="font-semibold text-base text-(--text)">Confirm Fee Collection</h3>
              </div>
              <button onClick={() => setShowConfirmModal(false)} className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="flex items-center justify-between p-3 rounded-xl bg-(--bg) border border-(--border)">
                <div>
                  <p className="font-semibold capitalize text-(--text)">{student?.name}</p>
                  <p className="text-xs text-(--text-muted)">
                    Class {getClassName(student?.className)} - {getSectionName(student?.className, student?.section)}
                  </p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-(--primary-soft) text-(--primary)">
                  {student?.appId}
                </span>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                  Items ({step2Items.length})
                </p>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-(--border) divide-y divide-(--border)">
                  {step2Items.map(item => (
                    <div key={item.id} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-medium text-(--text) truncate pr-2">{item.label}</span>
                      <span className="font-semibold tabular-nums text-(--text)">₹{Number(item.amount).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-2 text-xs font-medium">
                <div className="flex justify-between text-(--text-muted)">
                  <span>Net Payable</span>
                  <span className="text-(--text) tabular-nums">₹{netPayable.toLocaleString()}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <span>Discount Applied</span>
                    <span className="tabular-nums">-₹{discountAmount.toLocaleString()}</span>
                  </div>
                )}
                <div className="pt-2.5 border-t border-(--border) space-y-2 text-sm">
                  <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 font-semibold">
                    <span className="flex items-center gap-2">
                      Receiving Now
                      <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-(--primary-soft) text-(--primary)">
                        {payment.payType}
                      </span>
                    </span>
                    <span className="tabular-nums">₹{Number(payment.paidAmount || 0).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-(--danger)/10 text-(--danger) font-semibold">
                    <span>Balance Due</span>
                    <span className="tabular-nums">₹{finalDue.toLocaleString()}</span>
                  </div>
                </div>
                {payment.payType !== "cash" && payment.paymentRefNo?.trim() && (
                  <div className="pt-1.5 border-t border-(--border) text-[11px] text-(--text-muted) flex justify-between gap-2">
                    <span>{PAY_REF_CONFIG[payment.payType]?.shortLabel || "Transaction ID"}</span>
                    <span className="font-semibold text-(--text)">{payment.paymentRefNo.trim()}</span>
                  </div>
                )}
                {payment.remark && (
                  <div className="pt-1.5 border-t border-(--border) text-[11px] text-(--text-muted)">
                    Remark: <span className="text-(--text)">{payment.remark}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-(--border) bg-(--bg)">
              <button onClick={() => setShowConfirmModal(false)} className="btn-outline">Cancel</button>
              <button onClick={savePayment} className="btn-primary flex items-center gap-1.5">
                <CheckCircle size={15} /> Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="p-5 bg-emerald-500/10 border-b border-emerald-500/20 text-center space-y-1.5">
              <CheckCircle size={40} className="text-emerald-600 mx-auto" />
              <h3 className="font-bold text-lg text-(--text) mb-0">Fee Collected Successfully!</h3>
              <p className="text-xs text-(--text-muted) font-medium">{savedReceipt?.collectedAt}</p>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-(--bg) border border-(--border)">
                <div>
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Receipt No</p>
                  <p className="font-bold text-sm text-(--text)">{savedReceipt?.receiptNo}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase tracking-wide font-medium text-(--text-muted)">Paid via <span className="uppercase">{savedReceipt?.payType}</span></p>
                  <p className="font-bold text-lg text-emerald-600 tabular-nums">₹{Number(savedReceipt?.paidAmount || 0).toLocaleString()}</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-(--bg) border border-(--border) space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Student</span>
                  <span className="font-semibold capitalize text-(--text)">{savedReceipt?.studentName} ({savedReceipt?.appId})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Class &amp; Section</span>
                  <span className="font-medium text-(--text)">
                    {getClassName(savedReceipt?.className)} - {getSectionName(savedReceipt?.className, savedReceipt?.section)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-(--text-muted)">Session</span>
                  <span className="font-medium text-(--text)">{sessionId}</span>
                </div>
                {savedReceipt?.paymentRefNo && (
                  <div className="flex justify-between">
                    <span className="text-(--text-muted)">{PAY_REF_CONFIG[savedReceipt.payType]?.shortLabel || "Transaction ID"}</span>
                    <span className="font-semibold text-(--text)">{savedReceipt.paymentRefNo}</span>
                  </div>
                )}
              </div>

              {savedReceipt?.items?.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)">
                    Paid For ({savedReceipt.items.length} items)
                  </p>
                  <div className="max-h-28 overflow-y-auto rounded-xl border border-(--border) divide-y divide-(--border) text-xs">
                    {savedReceipt.items.map((item, idx) => (
                      <div key={idx} className="px-3 py-1.5 flex justify-between">
                        <span className="text-(--text) truncate pr-2">{item.label}</span>
                        <span className="font-medium tabular-nums">₹{Number(item.amount).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 px-5 py-3.5 border-t border-(--border) bg-(--bg)">
              <button onClick={handlePrintRequest} className="btn-primary whitespace-nowrap text-xs font-semibold py-2.5 px-3 flex items-center justify-center gap-1.5">
                <Printer size={15} /> Print
              </button>
              <button
                type="button"
                onClick={() => setShowReceiptWaModal(true)}
                className="btn-primary bg-emerald-600 hover:bg-emerald-700 border-emerald-600 whitespace-nowrap text-xs font-semibold py-2.5 px-3 flex items-center justify-center gap-1.5"
              >
                <MessageSquare size={15} /> WhatsApp
              </button>
              <button onClick={handleCloseSuccess} className="btn-outline whitespace-nowrap text-xs font-semibold py-2.5 px-3">Done</button>
            </div>
          </div>
        </div>
      )}

      {showDownloadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-(--bg-card) border border-(--border) rounded-2xl overflow-hidden">
            <div className="flex justify-between items-center p-4 border-b border-(--border) bg-(--bg)">
              <h3 className="font-semibold text-sm">Print Receipt Options</h3>
              <button onClick={() => setShowDownloadModal(false)}><X size={18} /></button>
            </div>
            <div className="p-4 space-y-3 text-sm">
              <div>
                <p className="text-xs font-semibold text-(--text-muted) uppercase mb-1">Page Size</p>
                <div className="flex gap-2">
                  {["a4", "1/2", "1/3"].map(sz => (
                    <button
                      key={sz}
                      onClick={() => setPdfOptions({ ...pdfOptions, size: sz })}
                      className={`px-3 py-1.5 rounded-lg border text-xs uppercase ${pdfOptions.size === sz ? "border-(--primary) bg-(--primary) text-white" : "border-(--border)"}`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={confirmDownload} className="btn-primary w-full py-2.5">Generate PDF</button>
            </div>
          </div>
        </div>
      )}

      <ReceiptScannerModal
        open={showScannerModal}
        onClose={() => setShowScannerModal(false)}
        branch={branch}
        monthRows={monthRows}
        oneTimeRows={oneTimeRows}
        flexibleHeads={flexibleHeads}
        onApplyScanned={handleApplyScanned}
      />

      <StudentOverrideModal
        open={showOverrideModal}
        onClose={() => setShowOverrideModal(false)}
        branch={branch}
        student={student}
        sessionId={sessionId}
        routes={routes}
        profile={studentProfile}
        onSaved={(prof) => setStudentProfile(prof)}
      />

      <WhatsAppSendModal
        open={showReceiptWaModal}
        onClose={() => setShowReceiptWaModal(false)}
        branch={branch}
        triggerKey="fee_paid"
        title="Send Fee Receipt on WhatsApp"
        targetType="student"
        studentIds={savedReceipt?.studentId ? [savedReceipt.studentId] : []}
        initialParams={{
          studentName: savedReceipt?.studentName || "",
          amount: String(savedReceipt?.paidAmount || 0),
          receiptNo: savedReceipt?.receiptNo || "",
          paymentId: savedReceipt?.paymentId || "",
          publicCode: savedReceipt?.publicCode || "",
          date: new Date().toLocaleDateString("en-GB").replace(/\//g, "-"),
          schoolName: schoolUser?.schoolName || "School",
        }}
        headerText="Payment Received"
        buttonText="View Receipt"
        sampleText={`Dear Parent,\n*Rs. ${savedReceipt?.paidAmount || 0}* received as fees for *${savedReceipt?.studentName || "-"}* (Class ${`${getClassName(savedReceipt?.className)} ${getSectionName(savedReceipt?.className, savedReceipt?.section)}`.trim() || "-"}) on *${new Date().toLocaleDateString("en-GB").replace(/\//g, "-")}*.\nReceipt No: *${savedReceipt?.receiptNo || "-"}*.\n*${schoolUser?.schoolName || "-"}*\nThank you.`}
      />
    </RequirePermission>
  );
}
