import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";

export const DEFAULT_TRIGGERS = [
  {
    key: "absent_alert",
    metaName: "student_absent_english",
    languageCode: "en",
    label: "Absent Today Alert",
    category: "Attendance",
    targetPage: "attendance/absent",
    params: ["studentName", "classSection", "date", "day", "schoolName"],
    bodyText: "Dear Parent,\nYour ward *{{1}}* (Class {{2}}) has been marked *ABSENT* today, *{{3}}, {{4}}*, at *{{5}}*.\nPlease contact the school office for any queries.",
    examples: { studentName: "Amit Singh", classSection: "8 A", date: "28-12-2026", day: "Tuesday", schoolName: "Rising Star School" },
  },
  {
    key: "fee_due_general",
    metaName: "fee_due_general",
    languageCode: "en",
    label: "Fee Due Reminder",
    category: "Fees",
    targetPage: "fees/dues",
    params: ["studentName", "classSection", "period", "schoolName"],
    bodyText: "Dear Parent,\nThis is a gentle reminder that the *School Fee* for *{{1}}* (Class {{2}}) for *{{3}}* is currently pending at *{{4}}*.\nKindly clear the dues at your earliest convenience.\nThank You.",
    examples: { studentName: "Amit Singh", classSection: "8 A", period: "December 2026", schoolName: "Rising Star School" },
  },
  {
    key: "fee_due",
    metaName: "fee_due_reminder",
    languageCode: "en",
    label: "Fee Due Reminder",
    category: "Fees",
    targetPage: "fees/dues",
    params: ["amount", "studentName", "classSection", "period", "dueDate", "schoolName"],
    bodyText: "Dear Parent,\nTuition Fee of *Rs. {{1}}* for *{{2}}* (Class {{3}}) for {{4}} is due on {{5}} at *{{6}}*.\nKindly clear the dues on time to avoid late charges.",
    examples: { amount: "1500", studentName: "Amit Singh", classSection: "8 A", period: "December 2026", dueDate: "10-01-2027", schoolName: "Rising Star School" },
  },
  {
    key: "fee_paid",
    metaName: "fee_payment_receipt",
    languageCode: "en",
    label: "Fee Payment Receipt",
    category: "Fees",
    targetPage: "fees/receipts",
    params: ["amount", "studentName", "classSection", "schoolName", "date", "receiptNo"],
    bodyText: "*Payment Confirmed.*\nWe have received *Rs. {{1}}* towards fees for *{{2}}* (Class {{3}}) at *{{4}}* on {{5}}.\nReceipt No: *{{6}}*.\nThank you.",
    examples: { amount: "1500", studentName: "Amit Singh", classSection: "8 A", schoolName: "Rising Star School", date: "15-12-2026", receiptNo: "RCPT/A/2026-27/000102" },
  },
  {
    key: "exam_schedule",
    metaName: "exam_schedule_notice",
    languageCode: "en",
    label: "Exam Term Announcement",
    category: "Exams",
    targetPage: "exams/terms",
    params: ["schoolName", "examName", "studentName", "classSection", "startDate", "time"],
    bodyText: "Exam Notice from *{{1}}*:\nThe *{{2}}* examinations for *{{3}}* (Class {{4}}) begin on {{5}} at {{6}}.\nPlease ensure your ward reports timely.",
    examples: { schoolName: "Rising Star School", examName: "Annual Exam", studentName: "Amit Singh", classSection: "8 A", startDate: "10-03-2027", time: "09:00 AM" },
  },
  {
    key: "exam_timetable",
    metaName: "exam_subject_timetable",
    languageCode: "en",
    label: "Exam Subject Timetable",
    category: "Exams",
    targetPage: "exams/setup",
    params: ["schoolName", "examName", "studentName", "classSection", "subjects"],
    bodyText: "*Exam Schedule from {{1}}*\nThe *{{2}}* timetable for *{{3}}* (Class {{4}}) is out: *{{5}}*.\nPlease ensure your ward prepares accordingly.",
    examples: { schoolName: "Rising Star School", examName: "Annual Exam", studentName: "Amit Singh", classSection: "8 A", subjects: "Maths (10-03-2027), Science (12-03-2027), English (14-03-2027)" },
  },
  {
    key: "result_date",
    metaName: "exam_result_published",
    languageCode: "en",
    label: "Exam Result Published",
    category: "Exams",
    targetPage: "exams/reports",
    params: ["examName", "studentName", "classSection", "schoolName", "score"],
    bodyText: "*Result Update*\nThe *{{1}}* report card for *{{2}}* (Class {{3}}) has been published by *{{4}}*.\nOverall Score: *{{5}}*.\nCheck the App for subject-wise marks.",
    examples: { examName: "Annual Exam", studentName: "Amit Singh", classSection: "8 A", schoolName: "Rising Star School", score: "88% (A)" },
  },
  {
    key: "ptm_invite",
    metaName: "ptm_schedule_alert",
    languageCode: "en",
    label: "Parent-Teacher Meeting (PTM)",
    category: "Engagement",
    params: ["schoolName", "studentName", "classSection", "day", "date", "timeSlot"],
    bodyText: "*PTM Notice*\n*{{1}}* has scheduled a Parent-Teacher Meeting for *{{2}}* (Class {{3}}) on *{{4}}, {{5}}*, between {{6}}.\n*Your presence is requested.*",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", day: "Saturday", date: "20-12-2026", timeSlot: "10:00 AM - 01:00 PM" },
  },
  {
    key: "holiday_notice",
    metaName: "school_holiday_notice",
    languageCode: "en",
    label: "Holiday / Emergency Closure",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "day", "date", "reason", "reopenDate"],
    bodyText: "*Notice from {{1}}*:\nClasses for *{{2}}* (Class {{3}}) will remain closed on *{{4}}, {{5}}*, due to *{{6}}*. Regular classes will resume on *{{7}}*.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", day: "Friday", date: "25-12-2026", reason: "Christmas Holiday", reopenDate: "26-12-2026" },
  },
  {
    key: "holiday_range",
    metaName: "school_holiday_range",
    languageCode: "en",
    label: "Holiday Range Notice",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "fromDate", "toDate", "reason", "reopenDate"],
    bodyText: "*Holiday Notice from {{1}}*\nPlease be informed that classes for *{{2}}* (Class {{3}}) will remain closed from *{{4}} to {{5}}* on account of *{{6}}*. Regular classes will resume on {{7}}.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Samad", classSection: "VI A", fromDate: "12/12/2026", toDate: "17/12/2026", reason: "Diwali", reopenDate: "18/12/2026" },
  },
  {
    key: "attendance_shortage",
    metaName: "attendance_shortage_alert",
    languageCode: "en",
    label: "Low Attendance Alert",
    category: "Attendance",
    targetPage: "attendance/students",
    params: ["studentName", "classSection", "month", "attendancePercent"],
    bodyText: "*Attendance Alert*\nDear Parent, the attendance for *{{1}}* (Class {{2}}) for *{{3}}* is currently *{{4}}*.\nWhich is below the required minimum.\nKindly ensure regular attendance.\nThank you.",
    examples: { studentName: "Amit Singh", classSection: "8 A", month: "December 2026", attendancePercent: "62%" },
  },
  {
    key: "general_notice",
    metaName: "school_general_notice",
    languageCode: "en",
    label: "General School Notice",
    category: "Notices",
    targetPage: "communication/noticeboard",
    params: ["schoolName", "studentName", "classSection", "title", "message"],
    bodyText: "*Notice from {{1}}*\nDear Parent, regarding *{{2}}* (Class {{3}}), please note the update on *{{4}}*: {{5}}.\nPlease contact the school for any queries.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", title: "Winter Uniform", message: "Winter uniform is mandatory from Monday" },
  },
  {
    key: "holiday_short",
    metaName: "school_holiday_short",
    languageCode: "en",
    label: "Holiday Notice (Short)",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "day", "date", "reason"],
    bodyText: "*Holiday Notice from {{1}}*\nPlease be informed that classes for *{{2}}* (Class {{3}}) will remain closed on *{{4}}, {{5}}* on account of *{{6}}*.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", day: "Friday", date: "25-12-2026", reason: "Christmas Holiday" },
  },
  {
    key: "holiday_short_general",
    metaName: "school_holiday_short_general",
    languageCode: "en",
    label: "Holiday Notice (No Reason)",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "day", "date"],
    bodyText: "*Holiday Notice from {{1}}*\nPlease be informed that classes for *{{2}}* (Class {{3}}) will remain closed on *{{4}}, {{5}}*.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", day: "Friday", date: "25-12-2026" },
  },
  {
    key: "holiday_range_short",
    metaName: "school_holiday_range_short",
    languageCode: "en",
    label: "Holiday Range (Short)",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "fromDate", "toDate", "reason"],
    bodyText: "*Holiday Notice from {{1}}*\nPlease be informed that classes for *{{2}}* (Class {{3}}) will remain closed from *{{4}} to {{5}}* on account of *{{6}}*.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", fromDate: "12-12-2026", toDate: "17-12-2026", reason: "Winter Break" },
  },
  {
    key: "holiday_range_short_general",
    metaName: "school_holiday_range_short_general",
    languageCode: "en",
    label: "Holiday Range (No Reason)",
    category: "Holidays",
    targetPage: "holidays",
    params: ["schoolName", "studentName", "classSection", "fromDate", "toDate"],
    bodyText: "*Holiday Notice from {{1}}*\nPlease be informed that classes for *{{2}}* (Class {{3}}) will remain closed from *{{4}} to {{5}}*.\nThank you.",
    examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", fromDate: "12-12-2026", toDate: "17-12-2026" },
  },
  // {
  //   key: "daily_homework",
  //   metaName: "daily_homework_update",
  //   languageCode: "en",
  //   label: "Daily Homework / Diary",
  //   category: "Academics",
  //   params: ["schoolName", "studentName", "classSection", "date", "task"],
  //   bodyText: "*Daily Diary ({{1}})*\nHomework assigned for *{{2}}* (Class {{3}}) on {{4}} - *{{5}}*.\nPlease supervise completion before the next class.",
  //   examples: { schoolName: "Rising Star School", studentName: "Amit Singh", classSection: "8 A", date: "15-12-2026", task: "Maths Ex 4.2 Q1-Q5" },
  // },
];

export function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export async function sendWhatsAppTemplate({ to, templateName, languageCode = "en", parameters = [], phoneNumberId: customPhoneNumberId }) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = customPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    throw new Error("WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing in .env");
  }
  const components = parameters.length > 0
    ? [{
      type: "body",
      parameters: parameters.map(val => {
        const str = val === undefined || val === null ? "" : String(val).trim();
        return { type: "text", text: !str || str === "undefined" || str === "null" ? "-" : str };
      }),
    }]
    : [];
  // console.log("[WhatsApp Send]", { to, templateName, languageCode, phoneNumberId });
  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode },
        ...(components.length > 0 ? { components } : {}),
      },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    const errMsg = data?.error?.message || "Meta API request failed";
    return { ok: false, error: errMsg };
  }
  return { ok: true, messageId: data?.messages?.[0]?.id || null };
}

export async function dispatchWhatsAppCampaign({
  schoolId,
  branchId,
  user,
  triggerKey,
  templateName,
  languageCode = "en",
  recipients,
  buildParams,
  idempotencyKey,
}) {
  const validRecipients = [];
  let skippedNoPhone = 0;
  let optedOutCount = 0;

  for (const r of recipients) {
    if (r.whatsappOptOut) {
      optedOutCount++;
      continue;
    }
    const phone = normalizePhone(r.mobile || r.phone || r.fatherPhone);
    if (!phone) {
      skippedNoPhone++;
      continue;
    }
    validRecipients.push({ ...r, normalizedPhone: phone });
  }

  if (validRecipients.length === 0) {
    throw new Error("No valid WhatsApp phone numbers found for the selected recipients.");
  }

  const branchRef = adminDb.collection("schools").doc(schoolId).collection("branches").doc(branchId);
  const topBranchRef = adminDb.collection("branches").doc(branchId);
  const walletLogsCol = branchRef.collection("whatsapp_wallet_logs");
  const idemRef = idempotencyKey ? branchRef.collection("whatsapp_idempotency").doc(String(idempotencyKey)) : null;
  const requiredPoints = validRecipients.length;
  let balanceAfterDebit = 0;
  let branchPhoneNumberId = null;
  let cachedResult = null;

  await adminDb.runTransaction(async tx => {
    const reads = [tx.get(branchRef), tx.get(topBranchRef)];
    if (idemRef) reads.push(tx.get(idemRef));
    const [branchSnap, topSnap, idemSnap] = await Promise.all(reads);
    if (idemSnap?.exists) {
      const idemData = idemSnap.data();
      if (idemData?.status === "completed" && idemData.result) {
        cachedResult = idemData.result;
        return;
      }
      if (idemData?.status === "processing") {
        throw new Error("Duplicate request already in progress");
      }
    }
    if (!branchSnap.exists) throw new Error("Branch not found");
    branchPhoneNumberId = branchSnap.data().whatsappPhoneNumberId || null;
    const currentPoints = Number(branchSnap.data().whatsappPoints || 0);
    if (currentPoints < requiredPoints) {
      throw new Error(`Insufficient WhatsApp Points (Need ${requiredPoints}, Available ${currentPoints})`);
    }
    balanceAfterDebit = currentPoints - requiredPoints;
    tx.update(branchRef, { whatsappPoints: balanceAfterDebit });
    if (topSnap.exists) {
      tx.update(topBranchRef, { whatsappPoints: balanceAfterDebit });
    }
    tx.set(walletLogsCol.doc(), {
      type: "debit",
      points: requiredPoints,
      balanceAfter: balanceAfterDebit,
      reason: `WhatsApp: ${triggerKey} (${requiredPoints} msgs)`,
      branchId,
      actorId: user.uid,
      actorName: user.name || "Admin",
      createdAt: FieldValue.serverTimestamp(),
    });
    if (idemRef) {
      tx.set(idemRef, {
        status: "processing",
        triggerKey,
        actorId: user.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  });
  if (cachedResult) {
    return { ...cachedResult, duplicate: true };
  }

  const sentIds = [];
  const failedItems = [];
  const CHUNK = 20;

  for (let i = 0; i < validRecipients.length; i += CHUNK) {
    const slice = validRecipients.slice(i, i + CHUNK);
    const results = await Promise.all(
      slice.map(async item => {
        try {
          const parameters = buildParams(item);
          const res = await sendWhatsAppTemplate({
            to: item.normalizedPhone,
            templateName,
            languageCode,
            parameters,
            phoneNumberId: branchPhoneNumberId,
          });
          return { item, res };
        } catch (err) {
          return { item, res: { ok: false, error: err.message } };
        }
      })
    );
    results.forEach(({ item, res }) => {
      if (res.ok && res.messageId) {
        sentIds.push(res.messageId);
      } else {
        failedItems.push({ name: item.name || item.appId, phone: item.normalizedPhone, error: res.error });
      }
    });
  }

  const refundPoints = failedItems.length;
  let finalBalance = balanceAfterDebit;
  const logRef = adminDb
    .collection("schools")
    .doc(schoolId)
    .collection("branches")
    .doc(branchId)
    .collection("communication")
    .doc("whatsapp")
    .collection("logs")
    .doc();

  await adminDb.runTransaction(async tx => {
    if (refundPoints > 0) {
      const [snap, topSnap] = await Promise.all([tx.get(branchRef), tx.get(topBranchRef)]);
      const curr = Number(snap.data()?.whatsappPoints || 0);
      finalBalance = curr + refundPoints;
      tx.update(branchRef, { whatsappPoints: finalBalance });
      if (topSnap.exists) {
        tx.update(topBranchRef, { whatsappPoints: finalBalance });
      }
      tx.set(walletLogsCol.doc(), {
        type: "credit",
        points: refundPoints,
        balanceAfter: finalBalance,
        reason: `Auto-refund for ${refundPoints} failed WhatsApp sends`,
        branchId,
        actorId: "system",
        actorName: "System",
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.set(logRef, {
      triggerKey,
      templateName,
      totalTargets: recipients.length,
      validCount: validRecipients.length,
      sentCount: sentIds.length,
      failedCount: failedItems.length,
      skippedNoPhone,
      optedOutCount,
      pointsUsed: sentIds.length,
      statusCounts: { sent: sentIds.length, delivered: 0, read: 0, failed: failedItems.length },
      failedSample: failedItems.slice(0, 10),
      sentBy: { id: user.uid, name: user.name || "Admin", role: user.role },
      createdAt: FieldValue.serverTimestamp(),
    });
    if (idemRef) {
      tx.set(
        idemRef,
        {
          status: "completed",
          result: {
            logId: logRef.id,
            sentCount: sentIds.length,
            failedCount: failedItems.length,
            skippedNoPhone,
            optedOutCount,
            pointsUsed: sentIds.length,
            remainingPoints: finalBalance,
          },
          completedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  });

  if (sentIds.length > 0) {
    const indexPromises = [];
    for (let i = 0; i < sentIds.length; i += 450) {
      const batch = adminDb.batch();
      sentIds.slice(i, i + 450).forEach(msgId => {
        batch.set(adminDb.collection("whatsappMessageIndex").doc(msgId), {
          schoolId,
          branchId,
          logId: logRef.id,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
      indexPromises.push(batch.commit());
    }
    await Promise.all(indexPromises);
  }

  return {
    logId: logRef.id,
    sentCount: sentIds.length,
    failedCount: failedItems.length,
    skippedNoPhone,
    optedOutCount,
    pointsUsed: sentIds.length,
    remainingPoints: finalBalance,
  };
}
