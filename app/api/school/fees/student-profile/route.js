import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, studentId, sessionId, transport, discount, customHeadAmounts, exemptHeadIds } = body;
    if (!branch || !studentId || !sessionId) {
      return NextResponse.json({ message: "Missing required fields" }, { status: 400 });
    }
    const user = await verifyUser(req, "fee.operations.manage", false, branch);
    const ref = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("fees")
      .doc("student_profiles")
      .collection("items")
      .doc(`${studentId}_${sessionId}`);
    await ref.set({
      studentId,
      sessionId,
      transport: {
        enabled: Boolean(transport?.enabled),
        routeId: transport?.routeId || null,
        routeName: transport?.routeName || null,
        amount: Math.max(0, Number(transport?.amount || 0)),
      },
      discount: {
        type: discount?.type === "percent" ? "percent" : "flat",
        value: Math.max(0, Number(discount?.value || 0)),
        reason: String(discount?.reason || "").trim(),
      },
      customHeadAmounts: customHeadAmounts || {},
      exemptHeadIds: Array.isArray(exemptHeadIds) ? exemptHeadIds : [],
      updatedBy: user.uid,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to save student fee profile" }, { status: 500 });
  }
}
