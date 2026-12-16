import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ message: "Forbidden" }, { status: 403 });
}

export async function POST(req) {
  try {
    const body = await req.json();
    const entries = body?.entry || [];

    for (const entry of entries) {
      const changes = entry?.changes || [];
      for (const change of changes) {
        const value = change?.value;
        const statuses = value?.statuses || [];
        for (const st of statuses) {
          const msgId = st?.id;
          const status = st?.status;
          if (!msgId || !status) continue;
          const refSnap = await adminDb.collection("whatsappMessageIndex").doc(msgId).get();
          if (!refSnap.exists) continue;
          const { schoolId, branchId, logId } = refSnap.data();
          if (!schoolId || !branchId || !logId) continue;
          const logRef = adminDb
            .collection("schools")
            .doc(schoolId)
            .collection("branches")
            .doc(branchId)
            .collection("communication")
            .doc("whatsapp")
            .collection("logs")
            .doc(logId);
          await adminDb.runTransaction(async tx => {
            const logSnap = await tx.get(logRef);
            if (!logSnap.exists) return;
            const prevStatus = logSnap.data()?.recipientStatuses?.[msgId]?.status;
            if (prevStatus === status) return;
            tx.set(
              logRef,
              {
                [`statusCounts.${status}`]: FieldValue.increment(1),
                [`recipientStatuses.${msgId}`]: {
                  status,
                  timestamp: st.timestamp || null,
                  error: st.errors?.[0]?.message || null,
                },
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          });
        }
      }
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err) {
    console.error("WhatsApp webhook error:", err);
    return NextResponse.json({ received: true }, { status: 200 });
  }
}
