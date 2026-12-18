import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  PRINCIPAL_SUMMARY_TEMPLATES,
  dispatchWhatsAppCampaign,
  normalizePhone,
} from "@/lib/school/whatsapp/whatsappService";

function getIstDateInfo() {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
    .format(now)
    .replace(/\//g, "-");
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
  }).format(now);
  return { dateStr, weekday };
}

function isAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const auth = req.headers.get("authorization") || "";
  const { searchParams } = new URL(req.url);
  return auth === `Bearer ${secret}` || searchParams.get("secret") === secret;
}

async function handleCron(req) {
  try {
    if (!isAuthorized(req)) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type");
    const force = searchParams.get("force") === "true";
    if (!["attendance", "fee"].includes(type)) {
      return NextResponse.json({ message: "Invalid summary type" }, { status: 400 });
    }

    const { dateStr, weekday } = getIstDateInfo();
    if (weekday === "Sunday" && !force) {
      return NextResponse.json({ success: true, skipped: true, reason: "Sunday", date: dateStr });
    }

    const field = type === "attendance" ? "attendanceEnabled" : "feeEnabled";
    const schedSnap = await adminDb.collection("whatsapp_principal_schedules").where(field, "==", true).get();

    const targetMap = new Map();
    schedSnap.docs.forEach(d => {
      const data = d.data() || {};
      const bId = data.branchId || d.id;
      if (data.schoolId && bId) {
        targetMap.set(bId, {
          schoolId: data.schoolId,
          branchId: bId,
          phone: data.phone || "",
          phones: data.phones || [],
        });
      }
    });

    try {
      const cgSnap = await adminDb
        .collectionGroup("branches")
        .where(`principalSummary.${field}`, "==", true)
        .get();
      cgSnap.docs.forEach(d => {
        const bId = d.id;
        const sId = d.ref.parent?.parent?.id;
        const ps = d.data()?.principalSummary || {};
        if (sId && bId && !targetMap.has(bId)) {
          targetMap.set(bId, {
            schoolId: sId,
            branchId: bId,
            phone: ps.phone || "",
            phones: ps.phones || [],
            needsBackfill: ps,
          });
        }
      });
    } catch {
      const schoolsSnap = await adminDb.collection("schools").get();
      await Promise.all(
        schoolsSnap.docs.map(async sDoc => {
          const bSnap = await sDoc.ref
            .collection("branches")
            .where(`principalSummary.${field}`, "==", true)
            .get();
          bSnap.docs.forEach(d => {
            const bId = d.id;
            const ps = d.data()?.principalSummary || {};
            if (!targetMap.has(bId)) {
              targetMap.set(bId, {
                schoolId: sDoc.id,
                branchId: bId,
                phone: ps.phone || "",
                phones: ps.phones || [],
                needsBackfill: ps,
              });
            }
          });
        })
      );
    }

    const triggerKey = type === "attendance" ? "principal_attendance_summary" : "principal_fee_summary";
    const tpl = PRINCIPAL_SUMMARY_TEMPLATES.find(t => t.key === triggerKey);
    const systemUser = { uid: "system-cron", name: "Daily Auto Summary", role: "system" };

    const results = [];
    for (const target of targetMap.values()) {
      const { schoolId, branchId, phone, phones, needsBackfill } = target;
      if (needsBackfill) {
        adminDb
          .collection("whatsapp_principal_schedules")
          .doc(branchId)
          .set({ schoolId, branchId, ...needsBackfill }, { merge: true })
          .catch(() => {});
      }
      const rawPhones = Array.isArray(phones) && phones.length > 0 ? phones : (phone ? [phone] : []);
      const validPhones = Array.from(new Set(rawPhones.map(p => normalizePhone(p)).filter(Boolean))).slice(0, 3);
      if (!schoolId || !branchId || validPhones.length === 0) {
        results.push({ branchId, status: "skipped", reason: "Invalid phone or branch" });
        continue;
      }

      try {
        const branchRef = adminDb.collection("schools").doc(schoolId).collection("branches").doc(branchId);
        let paramsList = [];

        if (type === "attendance") {
          const [classesSnap, attSnap, empAttSnap] = await Promise.all([
            branchRef.collection("classes").doc("data").get(),
            branchRef.collection("attendance").where("type", "==", "student").where("date", "==", dateStr).get(),
            branchRef.collection("attendance").doc(`employee_${dateStr}`).get(),
          ]);
          const classData = classesSnap.exists ? classesSnap.data().classData || [] : [];
          const totalSections = classData.reduce((sum, c) => sum + Math.max(1, c.sections?.length || 0), 0);
          let present = 0;
          let absent = 0;
          attSnap.forEach(d => {
            const records = d.data()?.records || {};
            Object.values(records).forEach(st => {
              if (st === "P") present++;
              else if (st === "A") absent++;
            });
          });
          let empPresent = 0;
          let empAbsent = 0;
          if (empAttSnap.exists) {
            const empRecords = empAttSnap.data()?.records || {};
            Object.values(empRecords).forEach(st => {
              if (st === "P") empPresent++;
              else if (st === "A") empAbsent++;
            });
          }
          paramsList = [
            dateStr,
            String(present),
            String(absent),
            `${attSnap.size}/${totalSections}`,
            String(empPresent).padStart(2, "0"),
            String(empAbsent).padStart(2, "0"),
          ];
        } else {
          const daySnap = await branchRef.collection("fees").doc("day_book").collection("items").doc(dateStr).get();
          const data = daySnap.exists ? daySnap.data() : {};
          const collected = Number(data?.collections?.total || 0);
          const cash = Number(data?.collections?.cash || 0);
          const online = Math.max(0, collected - cash);
          const refunded = Number(data?.refunds?.total || 0);
          const expense = Number(data?.expenses?.total || 0);
          const netBalance = collected - refunded - expense;
          paramsList = [
            dateStr,
            `Rs. ${collected}`,
            `Rs. ${refunded}`,
            `Rs. ${expense}`,
            `Rs. ${netBalance}`,
            `Rs. ${cash}`,
            `Rs. ${online}`,
          ];
        }

        const res = await dispatchWhatsAppCampaign({
          schoolId,
          branchId,
          user: systemUser,
          triggerKey,
          templateName: tpl.metaName,
          languageCode: tpl.languageCode || "en",
          recipients: validPhones.map((p, idx) => ({ id: `principal_${idx + 1}`, name: `Principal ${idx + 1}`, phone: p })),
          buildParams: () => paramsList,
          idempotencyKey: force ? "" : `principal_${type}_${branchId}_${dateStr}`,
          chargePoints: false,
        });
        results.push({
          branchId,
          status: res.duplicate ? "duplicate" : res.sentCount > 0 ? "sent" : "failed",
          sentCount: res.sentCount || 0,
          failedCount: res.failedCount || 0,
          ...(res.failedSample?.length ? { errors: res.failedSample } : {}),
        });
      } catch (err) {
        results.push({ branchId, status: "error", message: err.message });
      }
    }

    return NextResponse.json({ success: true, type, date: dateStr, results });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Cron execution failed" }, { status: 500 });
  }
}

export async function GET(req) {
  return handleCron(req);
}

export async function POST(req) {
  return handleCron(req);
}
