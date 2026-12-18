import { NextResponse } from "next/server";
import crypto from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import {
  DEFAULT_TRIGGERS,
  dispatchWhatsAppCampaign,
  normalizePhone,
} from "@/lib/school/whatsapp/whatsappService";

function getDayName(dateStr) {
  if (!dateStr) return new Date().toLocaleDateString("en-US", { weekday: "long" });
  const parts = String(dateStr).split("-");
  const dt = parts.length === 3 && parts[0].length === 2
    ? new Date(`${parts[2]}-${parts[1]}-${parts[0]}`)
    : new Date(dateStr);
  if (isNaN(dt.getTime())) return new Date().toLocaleDateString("en-US", { weekday: "long" });
  return dt.toLocaleDateString("en-US", { weekday: "long" });
}

export async function POST(req) {
  try {
    const body = await req.json();
    const {
      branch,
      triggerKey,
      targetType = "student",
      studentIds = [],
      employeeIds = [],
      items = [],
      classId,
      sectionId,
      params = {},
      perStudentParams = {},
      dryRun = false,
      idempotencyKey,
    } = body;

    if (!branch || !triggerKey) {
      return NextResponse.json({ message: "Branch and triggerKey are required" }, { status: 400 });
    }

    const triggerDef = DEFAULT_TRIGGERS.find(t => t.key === triggerKey);
    if (!triggerDef) {
      return NextResponse.json({ message: `Unknown WhatsApp template "${triggerKey}"` }, { status: 400 });
    }

    const user = await verifyUser(req, "communication.whatsapp.manage", false, branch);
    const schoolRef = adminDb.collection("schools").doc(user.schoolId);
    const branchRef = schoolRef.collection("branches").doc(branch);

    const [schoolSnap, branchSnap, classesSnap] = await Promise.all([
      schoolRef.get(),
      branchRef.get(),
      branchRef.collection("classes").doc("data").get(),
    ]);

    const classList = classesSnap.exists ? (classesSnap.data().classData || []) : [];
    const resolveClassSection = (cid, sid) => {
      const cls = classList.find(c => c.id === cid);
      const sec = cls?.sections?.find(s => s.id === sid);
      return `${cls?.name || cid || ""} ${sec?.name || sid || ""}`.trim() || "-";
    };

    let recipients = [];
    if (targetType === "staff") {
      const empSnap = await branchRef.collection("meta").doc("employees").get();
      const allEmps = empSnap.exists ? empSnap.data().employees || [] : [];
      const filtered = Array.isArray(employeeIds) && employeeIds.length > 0
        ? allEmps.filter(e => employeeIds.includes(e.uid || e.id))
        : allEmps;
      recipients = filtered.map(e => ({
        id: e.uid || e.id,
        name: e.name,
        phone: e.mobile || e.phone,
      }));
    } else {
      const studentsCol = branchRef.collection("students");
      if (targetType === "student" && Array.isArray(items) && items.length > 0) {
        const uniqueIds = Array.from(new Set(items.map(i => i.studentId).filter(Boolean)));
        const chunks = [];
        for (let i = 0; i < uniqueIds.length; i += 10) chunks.push(uniqueIds.slice(i, i + 10));
        const snaps = await Promise.all(chunks.map(c => studentsCol.where("__name__", "in", c).get()));
        const studentMap = {};
        snaps.forEach(s => s.forEach(d => { studentMap[d.id] = { id: d.id, ...d.data() }; }));
        recipients = items
          .map(it => studentMap[it.studentId] ? { ...studentMap[it.studentId], itemParams: it.params || {} } : null)
          .filter(Boolean);
      } else if (targetType === "student" && studentIds.length > 0) {
        const uniqueIds = Array.from(new Set(studentIds.filter(Boolean)));
        const chunks = [];
        for (let i = 0; i < uniqueIds.length; i += 10) chunks.push(uniqueIds.slice(i, i + 10));
        const snaps = await Promise.all(chunks.map(c => studentsCol.where("__name__", "in", c).get()));
        const studentMap = {};
        snaps.forEach(s => s.forEach(d => { studentMap[d.id] = { id: d.id, ...d.data() }; }));
        recipients = studentIds.map(id => studentMap[id]).filter(Boolean);
      } else if (targetType === "class" && classId) {
        let q = studentsCol.where("className", "==", classId).where("status", "==", "active");
        if (sectionId) q = q.where("section", "==", sectionId);
        const snap = await q.get();
        recipients = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      } else if (targetType === "school") {
        const snap = await studentsCol.where("status", "==", "active").get();
        recipients = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      }
    }

    let validCount = 0;
    let skippedNoPhone = 0;
    let optedOutCount = 0;
    recipients.forEach(r => {
      if (r.whatsappOptOut) optedOutCount++;
      else if (normalizePhone(r.mobile || r.phone || r.fatherPhone)) validCount++;
      else skippedNoPhone++;
    });

    const availablePoints = Number(branchSnap.data()?.whatsappPoints || 0);
    if (dryRun) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        totalTargets: recipients.length,
        validCount,
        skippedNoPhone,
        optedOutCount,
        availablePoints,
        hasEnoughPoints: availablePoints >= validCount,
      });
    }

    if (triggerKey === "fee_paid" && recipients.length > 0) {
      await Promise.all(
        recipients.map(async r => {
          const existingCode = r.itemParams?.publicCode || params.publicCode;
          if (existingCode) {
            r.publicCode = existingCode;
            return;
          }
          const payId = r.itemParams?.paymentId || params.paymentId;
          if (!payId) return;
          const payRef = branchRef.collection("fees").doc("payments").collection("items").doc(payId);
          const paySnap = await payRef.get();
          if (!paySnap.exists) return;
          let code = paySnap.data()?.publicCode;
          if (!code) {
            code = crypto.randomBytes(7).toString("base64url");
            const batch = adminDb.batch();
            batch.update(payRef, { publicCode: code });
            batch.set(adminDb.collection("public_receipts").doc(code), {
              schoolId: user.schoolId,
              branchId: branch,
              paymentId: payId,
              receiptNo: paySnap.data()?.receiptNo || r.itemParams?.receiptNo || params.receiptNo || "",
              createdAt: FieldValue.serverTimestamp(),
            });
            await batch.commit();
          }
          r.publicCode = code;
        })
      );
    }

    const paramOrder = triggerDef.params || [];
    const schoolName = schoolSnap.data()?.name || "School";
    const result = await dispatchWhatsAppCampaign({
      schoolId: user.schoolId,
      branchId: branch,
      user,
      triggerKey,
      templateName: triggerDef.metaName,
      languageCode: triggerDef.languageCode || "en",
      recipients,
      idempotencyKey,
      buildButtonParams: (item) => {
        if (triggerKey === "fee_paid" && item.publicCode) {
          return [item.publicCode];
        }
        return [];
      },
      buildParams: (item) => {
        const custom = perStudentParams[item.id] || {};
        const dateVal = custom.date || params.date || params.startDate || new Date().toLocaleDateString("en-GB").replace(/\//g, "-");
        const merged = {
          studentName: item.name || "Student",
          classSection: resolveClassSection(item.className, item.section),
          date: dateVal,
          day: custom.day || params.day || getDayName(dateVal),
          schoolName,
          ...params,
          ...custom,
          ...(item.itemParams || {}),
        };
        return paramOrder.map(k => {
          const v = merged[k];
          const str = v === undefined || v === null ? "" : String(v).trim();
          return !str || str === "undefined" || str === "null" ? "-" : str;
        });
      },
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to send WhatsApp" }, { status: 400 });
  }
}
