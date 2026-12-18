import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyAppCheck } from "@/lib/verifyAppCheck";
import { verifySuperAdmin } from "@/lib/verifySuperAdmin";
import { FieldValue } from "firebase-admin/firestore";
import { DEFAULT_TRIGGERS } from "@/lib/school/whatsapp/whatsappService";

export async function GET(req) {
  try {
    await verifyAppCheck(req);
    await verifySuperAdmin(req);
    const snap = await adminDb.collection("whatsappTemplates").get();
    const savedMap = {};
    snap.forEach(d => {
      savedMap[d.id] = { key: d.id, ...d.data() };
    });
    const templates = DEFAULT_TRIGGERS.map(t => ({
      ...t,
      metaName: savedMap[t.key]?.metaName || "",
      languageCode: savedMap[t.key]?.languageCode || "en",
      metaStatus: savedMap[t.key]?.metaStatus || "UNMAPPED",
      enabled: savedMap[t.key]?.enabled !== false,
      bodyText: savedMap[t.key]?.bodyText || t.bodyText,
      examples: savedMap[t.key]?.examples || t.examples,
    }));
    return NextResponse.json({ templates });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load global templates" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    await verifyAppCheck(req);
    await verifySuperAdmin(req);
    const body = await req.json();
    const { action, triggerKey, metaName, languageCode = "en", enabled = true, bodyText } = body;
    const col = adminDb.collection("whatsappTemplates");

    if (action === "sync_meta") {
      const token = process.env.WHATSAPP_ACCESS_TOKEN;
      const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
      if (!token || !wabaId) {
        return NextResponse.json(
          { message: "WHATSAPP_ACCESS_TOKEN or WHATSAPP_BUSINESS_ACCOUNT_ID missing in .env" },
          { status: 503 }
        );
      }
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${wabaId}/message_templates?limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const metaData = await metaRes.json();
      if (!metaRes.ok) {
        return NextResponse.json({ message: metaData?.error?.message || "Meta sync failed" }, { status: 502 });
      }
      const metaTemplates = metaData.data || [];
      const savedSnap = await col.get();
      const batch = adminDb.batch();
      savedSnap.forEach(docSnap => {
        const mName = docSnap.data().metaName;
        if (!mName) return;
        const found = metaTemplates.find(mt => mt.name === mName);
        batch.set(docSnap.ref, {
          metaStatus: found ? found.status : "NOT_FOUND",
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      await batch.commit();
      return NextResponse.json({
        success: true,
        metaTemplates: metaTemplates.map(m => ({ name: m.name, status: m.status, language: m.language })),
      });
    }

    if (!triggerKey) {
      return NextResponse.json({ message: "triggerKey is required" }, { status: 400 });
    }
    const def = DEFAULT_TRIGGERS.find(t => t.key === triggerKey);
    await col.doc(triggerKey).set({
      metaName: String(metaName || "").trim(),
      languageCode: String(languageCode || "en").trim(),
      enabled: Boolean(enabled),
      bodyText: bodyText ? String(bodyText) : (def?.bodyText || ""),
      metaStatus: metaName ? "MAPPED" : "UNMAPPED",
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to save global template" }, { status: 500 });
  }
}
