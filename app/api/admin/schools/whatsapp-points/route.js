import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyAppCheck } from "@/lib/verifyAppCheck";
import { verifySuperAdmin } from "@/lib/verifySuperAdmin";
import { FieldValue } from "firebase-admin/firestore";

export async function POST(req) {
  try {
    await verifyAppCheck(req);
    const admin = await verifySuperAdmin(req);
    const body = await req.json();
    const { schoolId, branchId, mode = "add", points, note = "", idempotencyKey } = body;
    const amt = Number(points);
    if (!schoolId || !branchId || isNaN(amt) || amt < 0 || !["add", "deduct", "set"].includes(mode)) {
      return NextResponse.json({ message: "Invalid payload" }, { status: 400 });
    }
    const branchRef = adminDb.collection("schools").doc(schoolId).collection("branches").doc(branchId);
    const topBranchRef = adminDb.collection("branches").doc(branchId);
    const logRef = branchRef.collection("whatsapp_wallet_logs").doc();
    const idemRef = idempotencyKey ? branchRef.collection("whatsapp_wallet_idempotency").doc(String(idempotencyKey)) : null;
    let newBalance = 0;
    let isDuplicate = false;

    await adminDb.runTransaction(async tx => {
      const reads = [tx.get(branchRef), tx.get(topBranchRef)];
      if (idemRef) reads.push(tx.get(idemRef));
      const [snap, topSnap, idemSnap] = await Promise.all(reads);
      if (!snap.exists) throw new Error("Branch not found");
      if (idemSnap?.exists) {
        newBalance = Number(snap.data().whatsappPoints || 0);
        isDuplicate = true;
        return;
      }
      const current = Number(snap.data().whatsappPoints || 0);
      if (mode === "add") newBalance = current + amt;
      else if (mode === "deduct") newBalance = Math.max(0, current - amt);
      else newBalance = amt;

      tx.update(branchRef, { whatsappPoints: newBalance, updatedAt: FieldValue.serverTimestamp() });
      if (topSnap.exists) {
        tx.update(topBranchRef, { whatsappPoints: newBalance, updatedAt: FieldValue.serverTimestamp() });
      }
      tx.set(logRef, {
        type: mode === "deduct" ? "debit" : "credit",
        mode,
        points: amt,
        balanceAfter: newBalance,
        branchId,
        reason: note.trim() || `Super Admin ${mode} (${amt} pts)`,
        actorId: admin.uid || "superadmin",
        actorName: admin.name || "Super Admin",
        createdAt: FieldValue.serverTimestamp(),
      });
      if (idemRef) {
        tx.set(idemRef, {
          mode,
          points: amt,
          balanceAfter: newBalance,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      whatsappPoints: newBalance,
      ...(isDuplicate ? { duplicate: true } : {}),
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to update WhatsApp points" }, { status: 500 });
  }
}
