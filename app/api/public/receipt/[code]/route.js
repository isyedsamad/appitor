import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";

export async function GET(req, context) {
  try {
    const { code } = await context.params;
    const cleanCode = String(code || "").trim();
    if (!cleanCode) {
      return NextResponse.json({ message: "Receipt code is required" }, { status: 400 });
    }

    const linkSnap = await adminDb.collection("public_receipts").doc(cleanCode).get();
    if (!linkSnap.exists || linkSnap.data()?.revoked) {
      return NextResponse.json({ message: "Receipt not found" }, { status: 404 });
    }

    const { schoolId, branchId, paymentId } = linkSnap.data();
    const schoolRef = adminDb.collection("schools").doc(schoolId);
    const branchRef = schoolRef.collection("branches").doc(branchId);
    const paymentRef = branchRef.collection("fees").doc("payments").collection("items").doc(paymentId);

    const [schoolSnap, branchSnap, paySnap, classesSnap] = await Promise.all([
      schoolRef.get(),
      branchRef.get(),
      paymentRef.get(),
      branchRef.collection("classes").doc("data").get(),
    ]);

    if (!paySnap.exists) {
      return NextResponse.json({ message: "Receipt record not found" }, { status: 404 });
    }

    const payData = paySnap.data();
    let studentData = null;
    if (payData.studentId) {
      const stuSnap = await branchRef.collection("students").doc(payData.studentId).get();
      if (stuSnap.exists) studentData = stuSnap.data();
    }

    const classList = classesSnap.exists ? (classesSnap.data().classData || []) : [];
    const cid = payData.className || studentData?.className || "";
    const sid = payData.section || studentData?.section || "";
    const clsObj = classList.find(c => c.id === cid);
    const secObj = clsObj?.sections?.find(s => s.id === sid);
    const classLabel = clsObj?.name || cid || "-";
    const sectionLabel = secObj?.name || sid || "-";

    const schoolData = schoolSnap.exists ? schoolSnap.data() : {};
    const branchData = branchSnap.exists ? branchSnap.data() : {};

    const createdAtIso = payData.createdAt?.toDate
      ? payData.createdAt.toDate().toISOString()
      : new Date().toISOString();

    return NextResponse.json({
      school: {
        name: schoolData.name || "School",
        logo: schoolData.logo || "",
      },
      branchInfo: {
        name: branchData.name || "",
        address: branchData.address || "",
        phone: branchData.phone || "",
        email: branchData.email || "",
        branchCode: branchData.branchCode || branchData.appitorCode || "",
      },
      student: {
        name: payData.studentName || studentData?.name || "Student",
        appId: payData.appId || studentData?.appId || "-",
        fatherName: studentData?.fatherName || "-",
        rollNo: studentData?.rollNo || "-",
        className: classLabel,
        sectionName: sectionLabel,
      },
      receipt: {
        id: paySnap.id,
        receiptNo: payData.receiptNo || "-",
        paidAmount: Number(payData.paidAmount ?? payData.amount ?? 0),
        refundedAmount: Number(payData.refundedAmount || 0),
        discount: payData.discount || null,
        paymentMode: payData.paymentMode || "cash",
        paymentRefNo: payData.paymentRefNo || "",
        remark: payData.remark || "",
        collectedBy: payData.collectedBy?.name || "",
        items: (payData.items || []).map(it => ({
          type: it.type || "month",
          period: it.period || "",
          label: it.label || "",
          name: it.name || "",
          amount: Number(it.amount ?? 0),
          payable: it.payable !== undefined ? Number(it.payable) : Number(it.amount ?? 0),
          headsSnapshot: it.headsSnapshot || null,
        })),
        createdAt: createdAtIso,
      },
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load receipt" }, { status: 500 });
  }
}
