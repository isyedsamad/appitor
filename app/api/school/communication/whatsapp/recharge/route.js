import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";

const PLANS = {
  starter: { id: "starter", name: "Starter", price: 100, points: 400 },
  growth: { id: "growth", name: "Popular", price: 250, points: 1140 },
  value: { id: "value", name: "Value Pack", price: 500, points: 2500 },
};

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, planId, idempotencyKey } = body;
    const plan = PLANS[planId];
    if (!branch || !plan) {
      return NextResponse.json({ message: "Invalid branch or plan" }, { status: 400 });
    }
    const user = await verifyUser(req, "communication.whatsapp.view", false, branch);
    const schoolRef = adminDb.collection("schools").doc(user.schoolId);
    const branchRef = schoolRef.collection("branches").doc(branch);
    const [schoolSnap, branchSnap] = await Promise.all([schoolRef.get(), branchRef.get()]);
    const schoolName = schoolSnap.exists ? (schoolSnap.data().name || user.schoolId) : user.schoolId;
    const branchName = branchSnap.exists ? (branchSnap.data().name || branch) : branch;

    const reqRef = idempotencyKey
      ? adminDb.collection("whatsapp_recharge_requests").doc(String(idempotencyKey))
      : adminDb.collection("whatsapp_recharge_requests").doc();
    let isDuplicate = false;
    await adminDb.runTransaction(async tx => {
      if (idempotencyKey) {
        const existing = await tx.get(reqRef);
        if (existing.exists) {
          isDuplicate = true;
          return;
        }
      }
      tx.set(reqRef, {
        schoolId: user.schoolId,
        schoolName,
        branchId: branch,
        branchName,
        planId: plan.id,
        planName: plan.name,
        amount: plan.price,
        points: plan.points,
        status: "pending",
        requestedBy: {
          uid: user.uid,
          name: user.name || "School User",
          role: user.role || "",
        },
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      requestId: reqRef.id,
      plan,
      ...(isDuplicate ? { duplicate: true } : {}),
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to submit recharge request" }, { status: 500 });
  }
}
