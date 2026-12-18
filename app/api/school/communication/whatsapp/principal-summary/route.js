import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";
import { normalizePhone } from "@/lib/school/whatsapp/whatsappService";

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, phone = "", phones, attendanceEnabled = false, feeEnabled = false } = body;
    if (!branch) {
      return NextResponse.json({ message: "Branch is required" }, { status: 400 });
    }
    const rawList = Array.isArray(phones) ? phones : (phone ? [phone] : []);
    const cleanPhones = Array.from(
      new Set(rawList.map(p => String(p || "").trim()).filter(Boolean))
    );
    if (cleanPhones.length > 3) {
      return NextResponse.json({ message: "Maximum 3 Principal WhatsApp numbers allowed" }, { status: 400 });
    }
    for (const p of cleanPhones) {
      if (!normalizePhone(p)) {
        return NextResponse.json({ message: `Invalid mobile number: ${p}` }, { status: 400 });
      }
    }
    if ((attendanceEnabled || feeEnabled) && cleanPhones.length === 0) {
      return NextResponse.json({ message: "At least 1 valid mobile number is required to enable Principal Summary" }, { status: 400 });
    }
    const user = await verifyUser(req, "communication.whatsapp.manage", false, branch);
    const branchRef = adminDb.collection("schools").doc(user.schoolId).collection("branches").doc(branch);
    const scheduleRef = adminDb.collection("whatsapp_principal_schedules").doc(branch);

    const payload = {
      phone: cleanPhones[0] || "",
      phones: cleanPhones,
      attendanceEnabled: Boolean(attendanceEnabled),
      feeEnabled: Boolean(feeEnabled),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const batch = adminDb.batch();
    batch.set(branchRef, { principalSummary: payload }, { merge: true });
    batch.set(
      scheduleRef,
      {
        schoolId: user.schoolId,
        branchId: branch,
        ...payload,
      },
      { merge: true }
    );
    await batch.commit();

    return NextResponse.json({
      success: true,
      principalSummary: {
        phone: cleanPhones[0] || "",
        phones: cleanPhones,
        attendanceEnabled: Boolean(attendanceEnabled),
        feeEnabled: Boolean(feeEnabled),
      },
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to update Principal Summary settings" }, { status: 500 });
  }
}
