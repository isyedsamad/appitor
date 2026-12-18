import { NextResponse } from "next/server";
import crypto from "crypto";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { formatDate, formatMonth } from "@/lib/dateUtils";

const ALLOWED_PAY_TYPES = ["cash", "upi", "card", "netbanking", "wallet", "cheque"];

export async function POST(req) {
  try {
    const body = await req.json();
    const {
      branch,
      branchInfo,
      studentId,
      appId,
      studentName = "",
      className = "",
      section = "",
      sessionId,
      months = [],
      flexibleItems = [],
      payment,
      idempotencyKey,
    } = body;

    if (!branch || !studentId || !appId || !sessionId || !payment?.paidAmount || !branchInfo) {
      return NextResponse.json({ message: "Invalid payload" }, { status: 400 });
    }

    const payType = String(payment.payType || "cash").toLowerCase();
    if (!ALLOWED_PAY_TYPES.includes(payType)) {
      return NextResponse.json({ message: "Invalid payment mode" }, { status: 400 });
    }
    const paymentRefNo = payType !== "cash" ? String(payment.paymentRefNo || "").trim() : "";

    const user = await verifyUser(req, "fee.operations.manage", false, branch);
    const nowTs = Timestamp.now();
    const nowServer = FieldValue.serverTimestamp();
    const paidAmount = Number(payment.paidAmount);
    if (isNaN(paidAmount) || paidAmount <= 0) {
      return NextResponse.json({ message: "Invalid payment amount detected, transactions blocked to protect the ledger." }, { status: 400 });
    }

    const branchCode = branchInfo.branchCode || branchInfo.appitorCode || "BRN";
    let receiptNo = "";
    let publicCode = crypto.randomBytes(7).toString("base64url");
    let isDuplicate = false;

    const schoolRef = adminDb.collection("schools").doc(user.schoolId);
    const branchRef = schoolRef.collection("branches").doc(branch);
    const counterRef = branchRef.collection("fees").doc("counters").collection("items").doc("receipts");
    const summaryRef = branchRef.collection("fees").doc("session_summaries").collection("items").doc(`${studentId}_${sessionId}`);
    const paymentsCol = branchRef.collection("fees").doc("payments").collection("items");
    const safeKey = idempotencyKey ? String(idempotencyKey).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) : "";
    const paymentRef = safeKey ? paymentsCol.doc(safeKey) : paymentsCol.doc();

    const dayId = formatDate();
    const monthId = formatMonth();
    const dayRef = branchRef.collection("fees").doc("day_book").collection("items").doc(dayId);
    const monthRef = branchRef.collection("fees").doc("month_book").collection("items").doc(monthId);
    const sessionRef = branchRef.collection("fees").doc("session_book").collection("items").doc(sessionId);
    const refs = [dayRef, monthRef, sessionRef];
    const emptyBook = {
      date: dayId,
      month: monthId,
      session: sessionId,
      collections: { total: 0, cash: 0, upi: 0, card: 0, netbanking: 0, wallet: 0, cheque: 0 },
      refunds: { total: 0, cash: 0, upi: 0, card: 0, netbanking: 0, wallet: 0, cheque: 0 },
      net: 0,
      transactions: 0,
      transactionsCollection: 0,
      transactionsRefund: 0,
    };

    const ledgerRef = branchRef.collection("fees").doc("ledger").collection("items").doc();

    const normalizedMonthsInput = months
      .map(m => {
        const amt = Number(m.amount);
        const period = m.key || m.period;
        if (!period || isNaN(amt) || amt <= 0) throw new Error(`Invalid amount for month: ${period || "unknown"}`);
        return {
          period,
          amount: amt,
          headsSnapshot: m.headsSnapshot || [],
          duesRef: branchRef.collection("fees").doc("dues").collection("items").doc(`${studentId}_${sessionId}_${period}`),
        };
      })
      .sort((a, b) => {
        const getScore = (p) => {
          if (p.startsWith("occasional-")) return 1;
          if (p.startsWith("one-time-") || p.startsWith("one_time-") || p.startsWith("onetime-")) return 2;
          return 3;
        };
        const scoreA = getScore(a.period);
        const scoreB = getScore(b.period);
        if (scoreA !== scoreB) return scoreA - scoreB;
        return a.period.localeCompare(b.period);
      });

    await adminDb.runTransaction(async tx => {
      const [existingPaymentSnap, counterSnap, summarySnap, bookSnapshots, duesSnapshots] = await Promise.all([
        safeKey ? tx.get(paymentRef) : Promise.resolve(null),
        tx.get(counterRef),
        tx.get(summaryRef),
        Promise.all(refs.map(ref => tx.get(ref))),
        Promise.all(normalizedMonthsInput.map(m => tx.get(m.duesRef))),
      ]);

      if (existingPaymentSnap?.exists) {
        receiptNo = existingPaymentSnap.data().receiptNo;
        publicCode = existingPaymentSnap.data().publicCode || "";
        isDuplicate = true;
        return;
      }

      const current = counterSnap.exists ? counterSnap.data().current || 0 : 0;
      const next = current + 1;

      const totalFlexibleAmount = flexibleItems.reduce((s, f) => {
        const amt = Number(f.amount);
        if (isNaN(amt) || amt <= 0) throw new Error("Invalid flexible fee amount");
        return s + amt;
      }, 0);

      const summary = summarySnap.exists
        ? summarySnap.data()
        : {
          studentId,
          appId,
          sessionId,
          months: {},
          flexible: [],
          totals: { totalFee: 0, totalPaid: 0, totalDue: 0 },
        };
      summary.months = summary.months || {};
      summary.flexible = summary.flexible || [];
      summary.totals = summary.totals || { totalFee: 0, totalPaid: 0, totalDue: 0 };

      let totalMonthsDue = 0;
      const resolvedMonths = normalizedMonthsInput.map((m, idx) => {
        const dueSnap = duesSnapshots[idx];
        const dueData = dueSnap?.exists ? dueSnap.data() : null;
        const summaryMonth = summary.months[m.period];
        const total = dueData ? Number(dueData.total || 0) : (summaryMonth ? Number(summaryMonth.total || 0) : m.amount);
        const paid = dueData ? Number(dueData.paid || 0) : (summaryMonth ? Number(summaryMonth.paid || 0) : 0);
        const pending = Math.max(0, total - paid);
        totalMonthsDue += pending;
        return {
          ...m,
          existing: {
            total,
            paid,
            status: summaryMonth?.status || dueData?.status || "due",
            lastPaidAt: summaryMonth?.lastPaidAt || dueData?.lastPaidAt || null,
            headsSnapshot: (dueData?.headsSnapshot?.length ? dueData.headsSnapshot : null)
              || (summaryMonth?.headsSnapshot?.length ? summaryMonth.headsSnapshot : null)
              || m.headsSnapshot,
          },
          pending,
        };
      });

      const totalFeeToSettle = totalFlexibleAmount + totalMonthsDue;
      const discountValue = Number(payment.discountValue || 0);
      if (isNaN(discountValue) || discountValue < 0) throw new Error("Invalid discount value");

      const discountAmount =
        payment.discountType === "percent"
          ? Math.round((totalFeeToSettle * discountValue) / 100)
          : discountValue;

      if (totalFeeToSettle <= 0) {
        throw new Error("Selected fee items are already paid");
      }
      if (paidAmount + discountAmount > totalFeeToSettle) {
        throw new Error(`Paid amount + discount cannot exceed net payable (₹${totalFeeToSettle})`);
      }

      let remaining = paidAmount + discountAmount;
      if (flexibleItems.length && remaining < totalFlexibleAmount) {
        throw new Error("Paid amount must clear flexible fees first");
      }

      bookSnapshots.forEach((snap, index) => {
        const ref = refs[index];
        if (!snap.exists) {
          tx.set(ref, {
            ...emptyBook,
            collections: {
              ...emptyBook.collections,
              total: paidAmount,
              [payType]: paidAmount,
            },
            net: paidAmount,
            transactions: 1,
            transactionsCollection: 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(ref, {
            "collections.total": FieldValue.increment(paidAmount),
            [`collections.${payType}`]: FieldValue.increment(paidAmount),
            net: FieldValue.increment(paidAmount),
            transactions: FieldValue.increment(1),
            transactionsCollection: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });

      tx.set(counterRef, { current: next, updatedAt: nowServer }, { merge: true });
      receiptNo = `RCPT/${branchCode}/${sessionId}/${String(next).padStart(6, "0")}`;

      const allocations = [];
      for (const f of flexibleItems) {
        const fAmt = Number(f.amount);
        allocations.push({
          type: "flexible",
          id: f.id,
          headId: f.headId,
          label: f.label,
          amount: fAmt,
          payable: fAmt,
          paidAt: nowTs,
        });
        summary.flexible.push({
          id: f.id,
          headId: f.headId,
          name: f.label,
          amount: fAmt,
          status: "paid",
          paidAt: nowTs,
        });
        remaining -= fAmt;
        summary.totals.totalPaid += fAmt;
      }

      for (const { period, amount, duesRef, existing, pending } of resolvedMonths) {
        const payNow = pending > 0 ? Math.min(pending, remaining) : 0;
        existing.paid += payNow;
        existing.status = existing.paid >= existing.total ? "paid" : (existing.paid > 0 ? "partial" : "due");
        if (payNow > 0) existing.lastPaidAt = nowTs;

        summary.months[period] = existing;

        tx.set(
          duesRef,
          {
            studentId,
            appId,
            sessionId,
            period,
            headsSnapshot: existing.headsSnapshot,
            total: existing.total,
            paid: existing.paid,
            due: Math.max(0, existing.total - existing.paid),
            status: existing.status,
            lastPaidAt: payNow > 0 ? nowTs : (existing.lastPaidAt || null),
            updatedAt: nowServer,
          },
          { merge: true }
        );

        if (payNow > 0) {
          allocations.push({
            type: "month",
            period,
            headsSnapshot: existing.headsSnapshot,
            label: period,
            amount: payNow,
            payable: amount,
            paidAt: nowTs,
          });
          remaining -= payNow;
          summary.totals.totalPaid += payNow;
        }
      }

      summary.totals.totalDiscount = (summary.totals.totalDiscount || 0) + discountAmount;
      const totalMonthFees = Object.values(summary.months).reduce((s, m) => s + Number(m.total || 0), 0);
      const totalFlexFees = summary.flexible.reduce((s, f) => s + Number(f.amount || 0), 0);
      summary.totals.totalFee = totalMonthFees + totalFlexFees;
      summary.totals.totalDue = Math.max(0, summary.totals.totalFee - summary.totals.totalPaid);
      summary.lastPaymentAt = nowServer;
      summary.updatedAt = nowServer;

      if (discountAmount > 0) {
        tx.set(branchRef.collection("fees").doc("ledger").collection("items").doc(), {
          type: "discount",
          direction: "debit",
          amount: discountAmount,
          studentId,
          appId,
          sessionId,
          receiptNo,
          remark: payment.remark || "Fee Discount",
          createdAt: nowServer,
          createdDay: formatDate(),
          createdMonth: formatMonth(),
          createdBy: { id: user.uid, name: user.name, role: user.role },
        });
      }

      tx.set(ledgerRef, {
        type: "payment",
        direction: "credit",
        amount: paidAmount,
        studentId,
        appId,
        sessionId,
        receiptNo,
        paymentMode: payType,
        ...(paymentRefNo ? { paymentRefNo } : {}),
        remark: payment.remark || "",
        createdAt: nowServer,
        createdDay: formatDate(),
        createdMonth: formatMonth(),
        createdBy: { id: user.uid, name: user.name, role: user.role },
      });

      tx.set(summaryRef, summary, { merge: true });

      tx.set(paymentRef, {
        receiptNo,
        publicCode,
        studentId,
        appId,
        studentName,
        className,
        section,
        sessionId,
        collectedBy: { id: user.uid, name: user.name, role: user.role },
        items: allocations,
        paidAmount,
        discount: {
          type: payment.discountType,
          value: payment.discountValue || 0,
          amount: discountAmount,
          baseAmount: totalFeeToSettle,
        },
        remark: payment.remark || "",
        paymentMode: payType,
        ...(paymentRefNo ? { paymentRefNo } : {}),
        createdAt: nowServer,
      });

      tx.set(adminDb.collection("public_receipts").doc(publicCode), {
        schoolId: user.schoolId,
        branchId: branch,
        paymentId: paymentRef.id,
        receiptNo,
        createdAt: nowServer,
      });
    });

    return NextResponse.json({
      success: true,
      receiptNo,
      paymentId: paymentRef.id,
      publicCode,
      duplicate: isDuplicate,
    });
  } catch (err) {
    console.error("Fee collect transaction error:", err);
    return NextResponse.json({ message: err.message || "Failed to collect fee" }, { status: 500 });
  }
}
