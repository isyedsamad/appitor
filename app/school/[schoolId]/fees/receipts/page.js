"use client";

import { useEffect, useState } from "react";
import { Search, History, Calendar, User, ArrowDown, Download, Printer, FileText, ChevronRight, X, Hash, FileWarning, MessageCircleWarning, Receipt, MessageSquare, CircleAlert } from "lucide-react";
import { collection, query, where, orderBy, limit, startAfter, getDocs, doc, getDoc, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { toast } from "react-toastify";
import { generateReceiptPDF } from "@/lib/exports/fees/receiptPdf";
import { formatDateSlash } from "@/lib/dateUtils";
import WhatsAppSendModal from "@/components/school/communication/WhatsAppSendModal";

const PAGE_SIZE = 10;
const toDayRange = (date) => {
    const d = new Date(date);
    const start = new Date(d.setHours(0, 0, 0, 0));
    const end = new Date(d.setHours(23, 59, 59, 999));
    return {
        start: Timestamp.fromDate(start),
        end: Timestamp.fromDate(end),
    };
};

export default function FeeReceiptsPage() {
    const { schoolUser, setLoading, currentSession, sessionList, classData } = useSchool();
    const { branch, branchInfo } = useBranch();
    const [searchType, setSearchType] = useState("date");
    const [queryText, setQueryText] = useState("");
    const [rows, setRows] = useState([]);
    const [lastDoc, setLastDoc] = useState(null);
    const [hasMore, setHasMore] = useState(false);
    const [showDownloadModal, setShowDownloadModal] = useState(false);
    const [selectedReceipt, setSelectedReceipt] = useState(null);
    const [pdfOptions, setPdfOptions] = useState({ size: '1/2', copies: 2 });
    const [selectedReceiptIds, setSelectedReceiptIds] = useState([]);
    const [waReceipts, setWaReceipts] = useState([]);

    const getClassName = id => (id ? (classData?.find(c => c.id === id)?.name || id) : "");
    const getSectionName = (cid, sid) => (cid && sid ? (classData?.find(c => c.id === cid)?.sections?.find(s => s.id === sid)?.name || sid) : "");
    const receiptPrefix = currentSession ? `RCPT/${branchInfo?.branchCode || branchInfo?.appitorCode || "BRN"}/${currentSession}/` : "";

    useEffect(() => {
        if (!queryText && searchType === 'date') {
            const today = new Date().toISOString().split('T')[0];
            setQueryText(today);
        }
    }, [searchType]);

    const searchReceipts = async (loadMore = false) => {
        if (!queryText) {
            toast.error("Enter search value");
            return;
        }
        setLoading(true);
        if (!loadMore) setSelectedReceiptIds([]);
        try {
            const baseRef = collection(db, "schools", schoolUser.schoolId, "branches", branch, "fees", "payments", "items");
            let q;

            if (searchType === "date") {
                const { start, end } = toDayRange(queryText);
                q = query(
                    baseRef,
                    where("createdAt", ">=", start),
                    where("createdAt", "<=", end),
                    orderBy("createdAt", "desc"),
                    ...(loadMore && lastDoc ? [startAfter(lastDoc)] : []),
                    limit(PAGE_SIZE)
                );
            } else if (searchType === "receipt") {
                let formattedReceipt = queryText.trim().toUpperCase();
                if (receiptPrefix && !formattedReceipt.startsWith("RCPT/")) {
                    formattedReceipt = `${receiptPrefix}${formattedReceipt}`;
                }
                const parts = formattedReceipt.split("/");
                const lastPart = parts[parts.length - 1] || "";
                if (/^\d+$/.test(lastPart) && lastPart.length < 6) {
                    parts[parts.length - 1] = lastPart.padStart(6, "0");
                    formattedReceipt = parts.join("/");
                }
                if (formattedReceipt !== queryText) setQueryText(formattedReceipt);
                q = query(
                    baseRef,
                    where("receiptNo", "==", formattedReceipt),
                    orderBy("createdAt", "desc"),
                    ...(loadMore && lastDoc ? [startAfter(lastDoc)] : []),
                    limit(PAGE_SIZE)
                );
            } else {
                const raw = queryText.trim().toUpperCase();
                const bCode = String(branchInfo?.appitorCode || "").trim().toUpperCase();
                const formattedId = bCode && !raw.startsWith(bCode) ? `${bCode}${raw}` : raw;
                if (formattedId !== queryText) setQueryText(formattedId);
                q = query(
                    baseRef,
                    where("appId", "==", formattedId),
                    orderBy("createdAt", "desc"),
                    ...(loadMore && lastDoc ? [startAfter(lastDoc)] : []),
                    limit(PAGE_SIZE)
                );
            }

            const snap = await getDocs(q);
            const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));

            setRows(loadMore ? [...rows, ...data] : data);
            setLastDoc(snap.docs[snap.docs.length - 1] || null);
            setHasMore(snap.docs.length === PAGE_SIZE);

            if (!loadMore && data.length === 0) {
                toast.info("No receipts found for this search.");
            }
        } catch (e) {
            console.error(e);
            toast.error("Search failed");
        } finally {
            setLoading(false);
        }
    };

    const handleDownloadRequest = async (receipt) => {
        const studentDocId = receipt.studentId || receipt.uid;
        if (!studentDocId) {
            toast.error("Invalid receipt data: missing student ID");
            return;
        }

        setLoading(true);
        if (!loadMore) setSelectedReceiptIds([]);
        try {
            const studentRef = doc(db, "schools", schoolUser.schoolId, "branches", branch, "students", studentDocId);
            const studentSnap = await getDoc(studentRef);

            if (!studentSnap.exists()) {
                toast.error("Student details not found");
                return;
            }

            setSelectedReceipt({
                receipt,
                student: studentSnap.data()
            });
            setShowDownloadModal(true);
        } catch (error) {
            console.error(error);
            toast.error("Failed to load details");
        } finally {
            setLoading(false);
        }
    };

    const confirmDownload = () => {
        const studentInfo = selectedReceipt.student;
        const className = classData?.find(c => c.id === studentInfo.className)?.name || studentInfo.className || "N/A";
        const sectionName = classData?.find(c => c.id === studentInfo.className)?.sections?.find(s => s.id === studentInfo.section)?.name || studentInfo.section || "N/A";

        generateReceiptPDF({
            receipt: selectedReceipt.receipt,
            student: {
                ...studentInfo,
                className,
                sectionName
            },
            schoolUser,
            branchInfo,
            options: pdfOptions
        });
        setShowDownloadModal(false);
    };

    return (
        <RequirePermission permission="fee.reports.view">
            <div className="space-y-5">
                <div className="flex items-start gap-3">
                    <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
                        <Receipt size={20} />
                    </div>
                    <div>
                        <h1 className="text-lg font-semibold text-(--text)">Fee Receipts</h1>
                        <p className="text-xs font-semibold text-(--text-muted)">
                            Search and reprint payment receipts
                        </p>
                    </div>
                </div>
                <div className="space-y-4">
                    <div className="flex overflow-hidden w-fit">
                        {["date", "student", "receipt"].map(t => (
                            <button
                                key={t}
                                onClick={() => {
                                    setSearchType(t);
                                    setQueryText(t === 'date' ? new Date().toISOString().split('T')[0] : t === 'receipt' ? receiptPrefix : "");
                                    setRows([]);
                                    setLastDoc(null);
                                    setSelectedReceiptIds([]);
                                }}
                                className={`px-4 py-2 text-sm font-medium border rounded-none
                                    ${searchType === t ? "bg-(--primary) text-white border-(--primary)" : "bg-(--bg-card) border-(--border)"}
                                    ${t === "date" ? "rounded-l-md" : t === "receipt" ? "rounded-r-md" : ""}`}
                            >
                                {t === "date" ? (<><Calendar size={16} /> Date</>) : t === "student" ? (<><User size={16} /> App ID</>) : (<><Hash size={16} /> Receipt No</>)}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-1 flex-col sm:flex-row gap-3 items-start sm:items-end">
                        <div className="flex flex-1 w-full max-w-lg gap-2 items-end">
                            {searchType === "date" ? (
                                <div className="flex flex-col flex-1">
                                    <p className="text-sm text-(--text-muted) font-medium">Select Date</p>
                                    <input
                                        type="date"
                                        className="input"
                                        value={queryText}
                                        onChange={e => setQueryText(e.target.value)}
                                    />
                                </div>
                            ) : searchType === "receipt" ? (
                                <div className="flex flex-col flex-1">
                                    <p className="text-sm text-(--text-muted) font-medium">Receipt Number</p>
                                    <input
                                        className="input"
                                        placeholder={receiptPrefix ? `${receiptPrefix}000001` : "e.g. RCPT/BRN/2026-27/000001"}
                                        value={queryText}
                                        onChange={e => setQueryText(e.target.value.toUpperCase())}
                                        onKeyDown={e => e.key === "Enter" && searchReceipts()}
                                    />
                                </div>
                            ) : (
                                <div className="flex flex-col flex-1">
                                    <p className="text-sm text-(--text-muted) font-medium">Student App ID</p>
                                    <input
                                        className="input"
                                        placeholder="e.g. A25001"
                                        value={queryText}
                                        onChange={e => setQueryText(e.target.value.toUpperCase())}
                                        onKeyDown={e => e.key === "Enter" && searchReceipts()}
                                    />
                                </div>
                            )}
                            <button
                                onClick={() => searchReceipts()}
                                disabled={!queryText}
                                className="btn-primary"
                            >
                                <Search size={18} /> Search
                            </button>
                        </div>
                        <div className="md:flex-1"></div>
                    </div>
                </div>
                {selectedReceiptIds.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-(--bg-card) border border-emerald-500/25 shadow-xs">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-600/20">
                                <MessageSquare size={18} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-sm font-semibold text-(--text)">WhatsApp Fee Receipts</p>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700">
                                        {selectedReceiptIds.length} Selected
                                    </span>
                                </div>
                                <p className="text-xs font-medium text-(--text-muted)">
                                    Send fee payment receipts on WhatsApp for {selectedReceiptIds.length} selected payment{selectedReceiptIds.length > 1 ? "s" : ""} in one click
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setWaReceipts(rows.filter(r => selectedReceiptIds.includes(r.id) && r.studentId))}
                            className="px-5 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 shadow-sm shadow-emerald-600/20 transition cursor-pointer"
                        >
                            <MessageSquare size={14} /> Send WhatsApp Receipt ({selectedReceiptIds.length})
                        </button>
                    </div>
                )}
                <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden shadow-sm">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-(--bg-soft)">
                                <tr>
                                    <th className="px-4 py-3 w-10 text-left">
                                        <input
                                            type="checkbox"
                                            className="w-4 h-4 accent-(--primary) cursor-pointer"
                                            checked={rows.length > 0 && selectedReceiptIds.length === rows.length}
                                            onChange={e => setSelectedReceiptIds(e.target.checked ? rows.map(r => r.id) : [])}
                                        />
                                    </th>
                                    <th className="px-4 py-3 text-left">Receipt No</th>
                                    <th className="px-4 py-3 text-left">Student Info</th>
                                    <th className="px-4 py-3 text-left">Date</th>
                                    <th className="px-4 py-3 text-right">Amount</th>
                                    <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-10 text-center text-(--text-muted)">
                                            <CircleAlert size={50} className="mx-auto mb-4 text-(--primary)/50" />
                                            No receipts found. Search by Date, App ID or Receipt No.
                                        </td>
                                    </tr>
                                ) : (
                                    rows.map(r => (
                                        <tr key={r.id} className="border-t border-(--border) hover:bg-(--bg-soft)/50 transition-colors">
                                            <td className="px-4 py-2">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 accent-(--primary) cursor-pointer"
                                                    checked={selectedReceiptIds.includes(r.id)}
                                                    onChange={() => setSelectedReceiptIds(prev => prev.includes(r.id) ? prev.filter(x => x !== r.id) : [...prev, r.id])}
                                                />
                                            </td>
                                            <td className="px-4 py-2 font-semibold">
                                                {r.receiptNo}
                                            </td>
                                            <td className="px-4 py-2">
                                                <div className="flex flex-col">
                                                    <span className="font-semibold text-(--text)">{r.appId}</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-2 text-(--text-muted) font-medium">
                                                {formatDateSlash(r.createdAt?.toDate())}
                                            </td>
                                            <td className="px-4 py-2 text-right font-bold text-(--primary)">
                                                <div>₹ {(r.paidAmount || r.amount)?.toLocaleString()}</div>
                                                {Number(r.refundedAmount || 0) > 0 && (
                                                    <div className="text-[11px] font-medium text-(--danger)">
                                                        Refunded: ₹ {Number(r.refundedAmount).toLocaleString()}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-2 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => r.studentId && setWaReceipts([r])}
                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition"
                                                    >
                                                        <MessageSquare size={13} /> WA
                                                    </button>
                                                    <button
                                                        onClick={() => handleDownloadRequest(r)}
                                                        className="btn-outline font-medium py-1.5 px-3 text-xs flex gap-2 bg-(--status-p-bg) text-(--status-p-text) border-(--status-p-border)"
                                                    >
                                                        <Printer size={14} /> Print
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                    {hasMore && (
                        <div className="flex justify-center p-4 border-t border-(--border)">
                            <button
                                onClick={() => searchReceipts(true)}
                                className="btn-secondary flex gap-2"
                            >
                                Load More <ArrowDown size={16} />
                            </button>
                        </div>
                    )}
                </div>
            </div>
            {showDownloadModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-(--bg-card) w-full max-w-md rounded-2xl border border-(--border) shadow-2xl overflow-hidden">
                        <div className="p-4 border-b border-(--border) flex justify-between items-center bg-(--bg-soft)">
                            <h3 className="font-bold flex items-center gap-2">
                                <Printer size={18} className="text-(--primary)" /> Print Receipt
                            </h3>
                            <button onClick={() => setShowDownloadModal(false)} className="p-1.5 hover:bg-(--border) rounded-full">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-5 space-y-6">
                            <div className="space-y-2">
                                <p className="text-[11px] font-bold text-(--text-muted) uppercase">Layout Size</p>
                                <div className="grid grid-cols-2 gap-2">
                                    {[
                                        { id: 'a4', label: 'Full A4' },
                                        { id: '1/2', label: '1/2 A4' },
                                        // { id: '1/3', label: '1/3 A4' },
                                        // { id: '1/4', label: '1/4 A4' },
                                    ].map(sz => (
                                        <button
                                            key={sz.id}
                                            onClick={() => setPdfOptions({ ...pdfOptions, size: sz.id, copies: 1 })}
                                            className={`p-3 rounded-xl border text-sm font-semibold transition-all
                                                ${pdfOptions.size === sz.id ? "border-(--primary) bg-(--primary-soft) text-(--primary)" : "border-(--border) hover:border-(--text-muted)"}`}
                                        >
                                            {sz.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <p className="text-[11px] font-bold text-(--text-muted) uppercase">Copies on Page</p>
                                <div className="flex gap-2">
                                    {[1, 2, 3, 4].map(num => {
                                        const disabled = (pdfOptions.size === 'a4' && num > 1) ||
                                            (pdfOptions.size === '1/2' && num > 2) ||
                                            (pdfOptions.size === '1/3' && num > 3);
                                        return (
                                            <button
                                                key={num}
                                                disabled={disabled}
                                                onClick={() => setPdfOptions({ ...pdfOptions, copies: num })}
                                                className={`w-10 h-10 rounded-lg border font-bold transition-all flex items-center justify-center
                                                ${pdfOptions.copies === num ? "border-(--primary) bg-(--primary) text-white" : "border-(--border) text-(--text-muted)"}
                                                ${disabled ? "opacity-0 pointer-events-none" : ""}`}
                                            >
                                                {num}
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>

                            <div className="bg-(--bg-soft) p-3 rounded-xl border border-(--border) text-sm space-y-1">
                                <div className="flex justify-between">
                                    <span className="text-(--text-muted)">Receipt:</span>
                                    <span className="font-semibold">{selectedReceipt?.receipt.receiptNo}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-(--text-muted)">Paid:</span>
                                    <span className="font-bold text-(--primary)">₹{(selectedReceipt?.receipt?.paidAmount || selectedReceipt?.receipt?.amount)?.toLocaleString()}</span>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 bg-(--bg-soft) border-t border-(--border)">
                            <button
                                onClick={confirmDownload}
                                className="btn-primary w-full py-3 font-semibold shadow-lg shadow-(--primary-soft)/20"
                            >
                                Generate PDF
                            </button>
                        </div>
                    </div>
                </div>
            )}
            <WhatsAppSendModal
                open={waReceipts.length > 0}
                onClose={() => setWaReceipts([])}
                branch={branch}
                triggerKey="fee_paid"
                title="Send Fee Receipt on WhatsApp"
                targetType="student"
                studentIds={waReceipts.map(r => r.studentId).filter(Boolean)}
                items={waReceipts.filter(r => r.studentId).map(r => ({
                    id: r.id,
                    studentId: r.studentId,
                    params: {
                        amount: String(r.paidAmount || r.amount || 0),
                        receiptNo: r.receiptNo || "",
                        date: r.createdAt?.toDate ? formatDateSlash(r.createdAt.toDate()).replace(/\//g, "-") : new Date().toLocaleDateString("en-GB").replace(/\//g, "-"),
                    },
                }))}
                initialParams={{
                    schoolName: schoolUser?.schoolName || "School",
                }}
                headerText="Payment Confirmed"
                sampleText={waReceipts[0] ? `*Rs. ${waReceipts[0].paidAmount || waReceipts[0].amount || 0}* received towards the fees for *${waReceipts[0].studentName || "-"}* (Class ${`${getClassName(waReceipts[0].className)} ${getSectionName(waReceipts[0].className, waReceipts[0].section)}`.trim() || "-"}) at *${schoolUser?.schoolName || "-"}* on ${waReceipts[0].createdAt?.toDate ? formatDateSlash(waReceipts[0].createdAt.toDate()).replace(/\//g, "-") : new Date().toLocaleDateString("en-GB").replace(/\//g, "-")}.\nReceipt No: *${waReceipts[0].receiptNo || "-"}*.\nThank you.` : ""}
            />
        </RequirePermission>
    );
}
