import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";

async function resolveBranchForPhoneId(phoneNumberId) {
  if (!phoneNumberId) return null;
  const snap = await adminDb
    .collection("branches")
    .where("whatsappPhoneNumberId", "==", String(phoneNumberId))
    .limit(1)
    .get();
  if (!snap.empty) {
    const docSnap = snap.docs[0];
    const data = docSnap.data();
    if (data?.schoolId) {
      return { schoolId: data.schoolId, branchId: docSnap.id };
    }
  }
  if (
    String(phoneNumberId) === String(process.env.WHATSAPP_PHONE_NUMBER_ID || "") &&
    process.env.DEFAULT_WHATSAPP_SCHOOL_ID &&
    process.env.DEFAULT_WHATSAPP_BRANCH_ID
  ) {
    return {
      schoolId: process.env.DEFAULT_WHATSAPP_SCHOOL_ID,
      branchId: process.env.DEFAULT_WHATSAPP_BRANCH_ID,
    };
  }
  return null;
}

async function findStudentByPhone(branchRef, rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!last10) return null;
  const studentsCol = branchRef.collection("students");
  const mobileSnap = await studentsCol.where("mobile", "==", last10).limit(1).get();
  let stuDoc = mobileSnap.empty ? null : mobileSnap.docs[0];
  if (!stuDoc) {
    const phoneSnap = await studentsCol.where("phone", "==", last10).limit(1).get();
    if (!phoneSnap.empty) stuDoc = phoneSnap.docs[0];
  }
  if (!stuDoc) return null;
  const s = stuDoc.data();
  return {
    studentId: stuDoc.id,
    studentName: s.name || "",
    appId: s.appId || "",
    className: s.className || "",
    section: s.section || "",
  };
}

function extractMessageText(msg) {
  if (!msg) return "";
  if (msg.type === "text") return msg.text?.body || "";
  if (msg.type === "button") return msg.button?.text || "[Button Reply]";
  if (msg.type === "interactive") {
    return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || "[Interactive Reply]";
  }
  return `[${msg.type || "media"}]`;
}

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

        const inboundMessages = value?.messages || [];
        if (inboundMessages.length > 0) {
          const phoneNumberId = value?.metadata?.phone_number_id || "";
          const targetBranch = await resolveBranchForPhoneId(phoneNumberId);
          if (!targetBranch) continue;
          const branchRef = adminDb
            .collection("schools")
            .doc(targetBranch.schoolId)
            .collection("branches")
            .doc(targetBranch.branchId);
          const chatsCol = branchRef.collection("communication").doc("whatsapp").collection("chats");

          for (const msg of inboundMessages) {
            const fromPhone = String(msg?.from || "").replace(/\D/g, "");
            const msgId = msg?.id;
            if (!fromPhone || !msgId) continue;
            const contactProfile = (value?.contacts || []).find(c => String(c.wa_id || "").replace(/\D/g, "") === fromPhone);
            const senderName = contactProfile?.profile?.name || "";
            const msgText = extractMessageText(msg);
            const chatRef = chatsCol.doc(fromPhone);
            const msgRef = chatRef.collection("messages").doc(msgId);

            const preChatSnap = await chatRef.get();
            let studentMatch = null;
            if (!preChatSnap.exists || !preChatSnap.data()?.studentId) {
              studentMatch = await findStudentByPhone(branchRef, fromPhone);
            }

            await adminDb.runTransaction(async tx => {
              const msgSnap = await tx.get(msgRef);
              if (msgSnap.exists) return;
              tx.set(msgRef, {
                id: msgId,
                direction: "in",
                type: msg.type || "text",
                text: msgText,
                senderName,
                timestamp: msg.timestamp || null,
                createdAt: FieldValue.serverTimestamp(),
              });
              tx.set(
                chatRef,
                {
                  phone: fromPhone,
                  ...(senderName ? { contactName: senderName } : {}),
                  phoneNumberId: String(phoneNumberId),
                  lastMessage: msgText,
                  lastDirection: "in",
                  lastMessageAt: FieldValue.serverTimestamp(),
                  lastInboundAt: FieldValue.serverTimestamp(),
                  unreadCount: FieldValue.increment(1),
                  ...(studentMatch || {}),
                },
                { merge: true }
              );
            });
          }
        }
      }
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err) {
    console.error("WhatsApp webhook error:", err);
    return NextResponse.json({ received: true }, { status: 200 });
  }
}
