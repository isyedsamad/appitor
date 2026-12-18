import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { DEFAULT_TRIGGERS, PRINCIPAL_SUMMARY_TEMPLATES } from "@/lib/school/whatsapp/whatsappService";

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const branch = searchParams.get("branch");
    if (!branch) {
      return NextResponse.json({ message: "Branch is required" }, { status: 400 });
    }
    const user = await verifyUser(req, "communication.whatsapp.view", false, branch);
    const branchRef = adminDb.collection("schools").doc(user.schoolId).collection("branches").doc(branch);
    const waDoc = branchRef.collection("communication").doc("whatsapp");

    const [branchSnap, dashSnap, logsSnap, walletSnap, unreadSnap] = await Promise.all([
      branchRef.get(),
      branchRef.collection("analytics").doc("dashboard").get(),
      waDoc.collection("logs").orderBy("createdAt", "desc").limit(15).get(),
      branchRef.collection("whatsapp_wallet_logs").orderBy("createdAt", "desc").limit(15).get(),
      waDoc.collection("chats").where("unreadCount", ">", 0).count().get(),
    ]);

    const rawPrincipal = branchSnap.data()?.principalSummary || {};
    const principalPhones = Array.isArray(rawPrincipal.phones) && rawPrincipal.phones.length > 0
      ? rawPrincipal.phones
      : (rawPrincipal.phone ? [rawPrincipal.phone] : []);

    return NextResponse.json({
      whatsappPoints: Number(branchSnap.data()?.whatsappPoints || 0),
      totalStudents: Number(dashSnap.data()?.studentCount || 0),
      unreadChats: Number(unreadSnap.data()?.count || 0),
      templates: DEFAULT_TRIGGERS,
      principalTemplates: PRINCIPAL_SUMMARY_TEMPLATES,
      principalSummary: {
        phone: principalPhones[0] || "",
        phones: principalPhones,
        attendanceEnabled: Boolean(rawPrincipal.attendanceEnabled),
        feeEnabled: Boolean(rawPrincipal.feeEnabled),
      },
      logs: logsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      walletLogs: walletSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load WhatsApp hub" }, { status: 500 });
  }
}
