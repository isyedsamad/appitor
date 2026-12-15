import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { formatDate, formatMonth } from "@/lib/dateUtils";

const ALLOWED_PAY_TYPES = ["cash", "upi", "card", "netbanking", "wallet", "cheque"];

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, paymentId, receiptNo, appId, studentId, sessionId, refundItems, remark, payType } = body;

    if (!branch || !paymentId || !studentId || !sessionId || !refundItems || !payType) {
      return NextResponse.json({ message: "Invalid refund payload" }, { status: 400 });
    }

    const safePayType = String(payType).toLowerCase();
    if (!ALLOWED_PAY_TYPES.includes(safePayType)) {
      return NextResponse.json({ message: "Invalid refund payment mode" }, { status: 400 });
    }

    const validRefundEntries = Object.entries(refundItems).filter(([_, amount]) => {
      const val = Number(amount);
      return !isNaN(val) && val > 0;
    });

    if (validRefundEntries.length === 0) {
      return NextResponse.json({ message: "Refund amount must be greater than 0" }, { status: 400 });
    }

    const requestedTotal = validRefundEntries.reduce((s, [_, amt]) => s + Number(amt), 0);
    if (isNaN(requestedTotal) || requestedTotal <= 0) {
      return NextResponse.json({ message: "Invalid refund amount" }, { status: 400 });
    }

    const user = await verifyUser(req, "fee.operations.manage", false, branch);
    const nowTs = Timestamp.now();
    const nowServer = FieldValue.serverTimestamp();

    const schoolRef = adminDb.collection("schools").doc(user.schoolId);
    const branchRef = schoolRef.collection("branches").doc(branch);
    const paymentRef = branchRef.collection("fees").doc("payments").collection("items").doc(paymentId);
    const refundRef = branchRef.collection("fees").doc("refunds").collection("items").doc();
    const summaryRef = branchRef.collection("fees").doc("session_summaries").collection("items").doc(`${studentId}_${sessionId}`);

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

    await adminDb.runTransaction(async tx => {
      const [paymentSnap, summarySnap] = await Promise.all([
        tx.get(paymentRef),
        tx.get(summaryRef),
      ]);

      if (!paymentSnap.exists) throw new Error("PAYMENT_NOT_FOUND");
      if (!summarySnap.exists) throw new Error("SUMMARY_NOT_FOUND");

      const paymentData = paymentSnap.data();
      const paymentItems = paymentData.items || [];
      const summary = summarySnap.data();

      const cashPaid = Number(paymentData.paidAmount || 0);
      const alreadyRefunded = Number(paymentData.refundedAmount || 0);
      const remainingCash = Math.max(0, cashPaid - alreadyRefunded);

      if (requestedTotal > remainingCash) {
        throw new Error(`OVER_REFUND: Cannot refund more cash than originally paid (Remaining: ₹${remainingCash})`);
      }

      const neededDuesInfo = [];
      for (const [itemKey, refundAmount] of validRefundEntries) {
        const pItem = paymentItems.find(i => (i.type === "month" ? i.period === itemKey : i.id?.toString() === itemKey));
        if (!pItem) {
          throw new Error(`INVALID_ITEM: ${itemKey} not found in this payment.`);
        }
        if (pItem.type === "month") {
          const duesRef = branchRef.collection("fees").doc("dues").collection("items").doc(`${studentId}_${sessionId}_${itemKey}`);
          neededDuesInfo.push({ itemKey, duesRef, refundAmount: Number(refundAmount) });
        }
      }

      const [bookSnapshots, duesSnapshots] = await Promise.all([
        Promise.all(refs.map(ref => tx.get(ref))),
        Promise.all(neededDuesInfo.map(info => tx.get(info.duesRef))),
      ]);

      let calculatedTotalRefund = 0;
      summary.totals = summary.totals || { totalFee: 0, totalPaid: 0, totalDue: 0 };

      for (const [itemKey, refundAmountRaw] of validRefundEntries) {
        const refundAmount = Number(refundAmountRaw);
        const pItem = paymentItems.find(i => (i.type === "month" ? i.period === itemKey : i.id?.toString() === itemKey));
        const maxRefundable = Number(pItem.amount || 0) - Number(pItem.refundedAmount || 0);

        if (refundAmount > maxRefundable) {
          throw new Error(`OVER_REFUND: Cannot refund more than ₹${maxRefundable} for ${itemKey}`);
        }

        pItem.refundedAmount = Number(pItem.refundedAmount || 0) + refundAmount;
        calculatedTotalRefund += refundAmount;

        if (pItem.type === "month") {
          const duesInfo = neededDuesInfo.find(info => info.itemKey === itemKey);
          const index = neededDuesInfo.indexOf(duesInfo);
          const duesSnap = duesSnapshots[index];

          if (duesSnap.exists) {
            const dues = duesSnap.data();
            const newPaid = Math.max(Number(dues.paid || 0) - refundAmount, 0);
            const newDue = Math.max(0, Number(dues.total || 0) - newPaid);
            const newStatus = newPaid === 0 ? "due" : newPaid >= Number(dues.total || 0) ? "paid" : "partial";
            tx.set(
              duesInfo.duesRef,
              {
                paid: newPaid,
                due: newDue,
                status: newStatus,
                updatedAt: nowServer,
              },
              { merge: true }
            );
          }

          if (summary.months?.[itemKey]) {
            const newPaid = Math.max(Number(summary.months[itemKey].paid || 0) - refundAmount, 0);
            const mTotal = Number(summary.months[itemKey].total || 0);
            const newStatus = newPaid === 0 ? "due" : newPaid >= mTotal ? "paid" : "partial";
            summary.months[itemKey].paid = newPaid;
            summary.months[itemKey].status = newStatus;
            summary.months[itemKey].lastRefundAt = nowTs;
          }
        } else if (pItem.type === "flexible") {
          const flexIdx = summary.flexible?.findIndex(f => f.id?.toString() === itemKey);
          if (flexIdx !== undefined && flexIdx !== -1 && summary.flexible) {
            summary.flexible[flexIdx].refundedAmount = Number(summary.flexible[flexIdx].refundedAmount || 0) + refundAmount;
          }
        }

        summary.totals.totalPaid = Math.max(0, Number(summary.totals.totalPaid || 0) - refundAmount);
      }

      if (calculatedTotalRefund <= 0 || calculatedTotalRefund > remainingCash) {
        throw new Error("INVALID_REFUND_AMOUNT");
      }

      const totalMonthFees = Object.values(summary.months || {}).reduce((s, m) => s + Number(m.total || 0), 0);
      const totalFlexFees = (summary.flexible || []).reduce((s, f) => s + Number(f.amount || 0), 0);
      summary.totals.totalFee = totalMonthFees + totalFlexFees;
      summary.totals.totalDue = Math.max(0, summary.totals.totalFee - summary.totals.totalPaid);
      summary.updatedAt = nowServer;

      bookSnapshots.forEach((snap, index) => {
        const ref = refs[index];
        if (!snap.exists) {
          tx.set(ref, {
            ...emptyBook,
            refunds: {
              ...emptyBook.refunds,
              total: calculatedTotalRefund,
              [safePayType]: calculatedTotalRefund,
            },
            net: -calculatedTotalRefund,
            transactions: 1,
            transactionsRefund: 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(ref, {
            "refunds.total": FieldValue.increment(calculatedTotalRefund),
            [`refunds.${safePayType}`]: FieldValue.increment(calculatedTotalRefund),
            net: FieldValue.increment(-calculatedTotalRefund),
            transactions: FieldValue.increment(1),
            transactionsRefund: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });

      const refundLedgerRef = branchRef.collection("fees").doc("ledger").collection("items").doc();
      tx.set(refundLedgerRef, {
        type: "refund",
        direction: "debit",
        amount: calculatedTotalRefund,
        studentId,
        appId,
        sessionId,
        receiptNo,
        refundRef: `RFND/${receiptNo}/${refundLedgerRef.id.slice(-4)}`,
        paymentMode: safePayType,
        remark: remark || "",
        linkedPaymentId: paymentId,
        createdAt: nowServer,
        createdDay: formatDate(new Date()),
        createdMonth: formatMonth(new Date()),
        createdBy: { id: user.uid, name: user.name, role: user.role },
      });

      tx.set(summaryRef, summary, { merge: true });

      tx.set(
        paymentRef,
        {
          items: paymentItems,
          refundedAmount: FieldValue.increment(calculatedTotalRefund),
          lastRefundAt: nowServer,
        },
        { merge: true }
      );

      tx.set(refundRef, {
        paymentId,
        receiptNo,
        studentId,
        appId,
        sessionId,
        refundItems,
        totalRefund: calculatedTotalRefund,
        remark: remark || "",
        payType: safePayType,
        refundedBy: { id: user.uid, name: user.name, role: user.role },
        createdAt: nowServer,
      });
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err.message === "PAYMENT_NOT_FOUND") {
      return NextResponse.json({ message: "Payment not found" }, { status: 404 });
    }
    if (err.message === "SUMMARY_NOT_FOUND") {
      return NextResponse.json({ message: "Session summary missing" }, { status: 400 });
    }
    if (err.message === "INVALID_REFUND_AMOUNT" || err.message.startsWith("INVALID_ITEM") || err.message.startsWith("OVER_REFUND")) {
      return NextResponse.json({ message: err.message }, { status: 400 });
    }
    console.error("Refund API error:", err);
    return NextResponse.json({ message: "Refund failed" }, { status: 500 });
  }
}
