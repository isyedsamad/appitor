import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyAppCheck } from "@/lib/verifyAppCheck";
import { verifySuperAdmin } from "@/lib/verifySuperAdmin";
import { FieldValue } from "firebase-admin/firestore";

export async function GET(req) {
  try {
    await verifySuperAdmin(req);
    const snap = await adminDb
      .collection("whatsapp_recharge_requests")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();
    return NextResponse.json({
      requests: snap.docs.map(d => ({ id: d.id, ...d.data() })),
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load recharge requests" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    await verifyAppCheck(req);
    const admin = await verifySuperAdmin(req);
    const body = await req.json();
    const { requestId, action = "approve" } = body;
    if (!requestId || !["approve", "reject"].includes(action)) {
      return NextResponse.json({ message: "Invalid payload" }, { status: 400 });
    }

    const reqRef = adminDb.collection("whatsapp_recharge_requests").doc(requestId);
    let newBalance = null;

    await adminDb.runTransaction(async tx => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists) throw new Error("Request not found");
      const reqData = reqSnap.data();
      if (reqData.status !== "pending") {
        throw new Error(`Request is already ${reqData.status}`);
      }

      if (action === "approve") {
        const branchRef = adminDb
          .collection("schools")
          .doc(reqData.schoolId)
          .collection("branches")
          .doc(reqData.branchId);
        const topBranchRef = adminDb.collection("branches").doc(reqData.branchId);
        const [branchSnap, topSnap] = await Promise.all([tx.get(branchRef), tx.get(topBranchRef)]);
        if (!branchSnap.exists) throw new Error("Branch not found");

        const current = Number(branchSnap.data().whatsappPoints || 0);
        const addPoints = Number(reqData.points || 0);
        newBalance = current + addPoints;

        tx.update(branchRef, {
          whatsappPoints: newBalance,
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (topSnap.exists) {
          tx.update(topBranchRef, {
            whatsappPoints: newBalance,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        const logRef = branchRef.collection("whatsapp_wallet_logs").doc();
        tx.set(logRef, {
          type: "credit",
          mode: "recharge",
          points: addPoints,
          balanceAfter: newBalance,
          branchId: reqData.branchId,
          reason: `UPI Recharge Approved: ₹${reqData.amount} (${addPoints} pts)`,
          actorId: admin.uid || "superadmin",
          actorName: admin.name || "Super Admin",
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.update(reqRef, {
          status: "approved",
          balanceAfter: newBalance,
          approvedBy: admin.name || "Super Admin",
          approvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.update(reqRef, {
          status: "rejected",
          approvedBy: admin.name || "Super Admin",
          approvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({ success: true, status: action === "approve" ? "approved" : "rejected", whatsappPoints: newBalance });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to process request" }, { status: 400 });
  }
}
