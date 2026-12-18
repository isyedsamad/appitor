import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue, Timestamp } from "firebase-admin/firestore";

const WINDOW_MS = 24 * 60 * 60 * 1000;

function toIso(val) {
  if (!val) return null;
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  if (val._seconds) return new Date(val._seconds * 1000).toISOString();
  return null;
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const branch = searchParams.get("branch");
    const phone = searchParams.get("phone");
    const countOnly = searchParams.get("countOnly") === "true";
    const cursor = searchParams.get("cursor");
    const pageLimit = Math.min(30, Math.max(1, Number(searchParams.get("limit") || (phone ? 25 : 15))));

    if (!branch) {
      return NextResponse.json({ message: "Branch is required" }, { status: 400 });
    }
    const user = await verifyUser(req, "communication.whatsapp.view", false, branch);
    const chatsCol = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("communication")
      .doc("whatsapp")
      .collection("chats");

    if (countOnly) {
      const countSnap = await chatsCol.where("unreadCount", ">", 0).count().get();
      return NextResponse.json({ unreadChats: Number(countSnap.data()?.count || 0) });
    }

    if (phone) {
      const chatRef = chatsCol.doc(String(phone));
      const [chatSnap, msgSnap] = await Promise.all([
        chatRef.get(),
        chatRef.collection("messages").orderBy("createdAt", "desc").limit(pageLimit).get(),
      ]);
      if (!chatSnap.exists) {
        return NextResponse.json({ message: "Chat not found" }, { status: 404 });
      }
      const chatData = chatSnap.data();
      if (Number(chatData.unreadCount || 0) > 0) {
        await chatRef.update({ unreadCount: 0 });
      }
      const messages = msgSnap.docs
        .map(d => ({
          id: d.id,
          ...d.data(),
          createdAt: toIso(d.data().createdAt),
        }))
        .reverse();

      return NextResponse.json({
        chat: {
          id: chatSnap.id,
          ...chatData,
          unreadCount: 0,
          lastMessageAt: toIso(chatData.lastMessageAt),
          lastInboundAt: toIso(chatData.lastInboundAt),
        },
        messages,
      });
    }

    let q = chatsCol.orderBy("lastMessageAt", "desc");
    if (cursor) {
      const cursorMs = Number(cursor);
      if (!isNaN(cursorMs) && cursorMs > 0) {
        q = q.startAfter(Timestamp.fromMillis(cursorMs));
      }
    }
    const snap = await q.limit(pageLimit + 1).get();
    const docs = snap.docs.slice(0, pageLimit);
    const hasMore = snap.docs.length > pageLimit;
    const lastDoc = docs[docs.length - 1];
    const nextCursor = hasMore && lastDoc?.data()?.lastMessageAt?.toMillis
      ? String(lastDoc.data().lastMessageAt.toMillis())
      : null;

    const chats = docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        lastMessageAt: toIso(data.lastMessageAt),
        lastInboundAt: toIso(data.lastInboundAt),
      };
    });

    return NextResponse.json({ chats, hasMore, nextCursor });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load chats" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, phone, text } = body;
    const cleanText = String(text || "").trim();
    const cleanPhone = String(phone || "").replace(/\D/g, "");
    if (!branch || !cleanPhone || !cleanText) {
      return NextResponse.json({ message: "Branch, phone, and message text are required" }, { status: 400 });
    }

    const user = await verifyUser(req, "communication.whatsapp.manage", false, branch);
    const branchRef = adminDb.collection("schools").doc(user.schoolId).collection("branches").doc(branch);
    const chatRef = branchRef.collection("communication").doc("whatsapp").collection("chats").doc(cleanPhone);

    const [branchSnap, chatSnap] = await Promise.all([branchRef.get(), chatRef.get()]);
    if (!chatSnap.exists) {
      return NextResponse.json({ message: "Conversation not found" }, { status: 404 });
    }

    const chatData = chatSnap.data();
    const lastInboundMs = chatData.lastInboundAt?.toMillis ? chatData.lastInboundAt.toMillis() : 0;
    if (!lastInboundMs || Date.now() - lastInboundMs >= WINDOW_MS) {
      return NextResponse.json(
        { message: "24-hour customer reply window has expired. Only template messages can be sent." },
        { status: 400 }
      );
    }

    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = branchSnap.data()?.whatsappPhoneNumberId || chatData.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (!token || !phoneNumberId) {
      return NextResponse.json({ message: "WhatsApp API credentials missing" }, { status: 503 });
    }

    const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "text",
        text: { body: cleanText },
      }),
    });
    const metaJson = await metaRes.json();
    if (!metaRes.ok) {
      return NextResponse.json({ message: metaJson?.error?.message || "Failed to send WhatsApp reply" }, { status: 502 });
    }

    const msgId = metaJson?.messages?.[0]?.id || chatRef.collection("messages").doc().id;
    const msgRef = chatRef.collection("messages").doc(msgId);
    const nowIso = new Date().toISOString();

    const batch = adminDb.batch();
    batch.set(msgRef, {
      id: msgId,
      direction: "out",
      type: "text",
      text: cleanText,
      sentBy: { id: user.uid, name: user.name || "Admin", role: user.role || "" },
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.update(chatRef, {
      lastMessage: cleanText,
      lastDirection: "out",
      lastMessageAt: FieldValue.serverTimestamp(),
      unreadCount: 0,
    });
    await batch.commit();

    return NextResponse.json({
      success: true,
      message: {
        id: msgId,
        direction: "out",
        type: "text",
        text: cleanText,
        sentBy: { id: user.uid, name: user.name || "Admin" },
        createdAt: nowIso,
      },
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to send reply" }, { status: 500 });
  }
}
