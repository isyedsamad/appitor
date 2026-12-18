import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";

export async function POST(req) {
  try {
    const user = await verifyUser(req, "exam.setup.manage");
    const isAdmin = user.role?.toLowerCase() === 'admin' || user.role?.toLowerCase() === 'management';
    if (!isAdmin) {
      return NextResponse.json(
        { message: "You are not allowed to create exam setup" },
        { status: 403 }
      );
    }
    const body = await req.json();
    const { branch, session, termId, classId, sectionId, rows } = body;
    if (!branch || !session || !termId || !classId || !sectionId || !Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json(
        { message: "Invalid bulk setup payload" },
        { status: 400 }
      );
    }
    const setupRef = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("exams")
      .doc("items")
      .collection("exam_setups");
    const batch = adminDb.batch();
    const now = FieldValue.serverTimestamp();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const { subjectId, markingType, maxMarks, examDate, order } = row;
      if (!subjectId || !markingType) continue;
      if (!["grades", "marks"].includes(markingType)) continue;
      const cleanMaxMarks = (markingType === "marks" && maxMarks && Number(maxMarks) > 0) ? Number(maxMarks) : null;
      const docId = `${session}::${termId}::${classId}::${sectionId}::${subjectId}`;
      const docRef = setupRef.doc(docId);
      batch.set(
        docRef,
        {
          session,
          termId,
          classId,
          sectionId,
          subjectId,
          markingType,
          maxMarks: cleanMaxMarks,
          examDate: examDate || null,
          order: typeof order === "number" ? order : i,
          updatedAt: now,
          updatedBy: user.uid,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: user.uid
        },
        { merge: true }
      );
    }
    await batch.commit();
    return NextResponse.json(
      { message: "Exam setups saved successfully" },
      { status: 200 }
    );
  } catch (err) {
    console.error("EXAM SETUP BULK UPSERT ERROR:", err);
    return NextResponse.json(
      { message: err.message || "Internal server error" },
      { status: 500 }
    );
  }
}


export async function PUT(req) {
  try {
    const user = await verifyUser(req, "exam.setup.manage");
    const isAdmin = user.role?.toLowerCase() === 'admin' || user.role?.toLowerCase() === 'management';
    if (!isAdmin) {
      return NextResponse.json(
        { message: "You are not allowed to update exam setup" },
        { status: 403 }
      );
    }
    const body = await req.json();
    const { id, branch, session, termId, classId, sectionId, subjectId, markingType, maxMarks, examDate } = body;
    if (!id || !branch) {
      return NextResponse.json(
        { message: "Setup id and branch are required" },
        { status: 400 }
      );
    }
    if (markingType === "marks" && maxMarks !== undefined && maxMarks !== null && maxMarks !== "") {
      if (Number(maxMarks) <= 0) {
        return NextResponse.json(
          { message: "Invalid max marks" },
          { status: 400 }
        );
      }
    }
    const ref = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("exams")
      .doc("items")
      .collection("exam_setups")
      .doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json(
        { message: "Exam setup not found" },
        { status: 404 }
      );
    }
    const cleanMaxMarks = (markingType === "marks" && maxMarks && Number(maxMarks) > 0) ? Number(maxMarks) : null;
    await ref.update({
      session,
      termId,
      classId,
      sectionId,
      subjectId,
      markingType,
      maxMarks: cleanMaxMarks,
      examDate: examDate || null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: user.uid
    });
    return NextResponse.json(
      { message: "Exam setup updated successfully" },
      { status: 200 }
    );
  } catch (err) {
    console.error("EXAM SETUP UPDATE ERROR:", err);
    return NextResponse.json(
      { message: err.message || "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(req) {
  try {
    const user = await verifyUser(req, "exam.setup.manage");
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const branch = searchParams.get("branch");
    if (!id || !branch) {
      return NextResponse.json(
        { message: "Setup id and branch are required" },
        { status: 400 }
      );
    }
    const ref = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("exams")
      .doc("items")
      .collection("exam_setups")
      .doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json(
        { message: "Exam setup not found" },
        { status: 404 }
      );
    }
    await ref.delete();
    return NextResponse.json(
      { message: "Exam setup deleted successfully" },
      { status: 200 }
    );
  } catch (err) {
    console.error("EXAM SETUP DELETE ERROR:", err);
    return NextResponse.json(
      { message: err.message || "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PATCH(req) {
  try {
    const user = await verifyUser(req, "exam.setup.manage");
    const isAdmin = user.role?.toLowerCase() === 'admin' || user.role?.toLowerCase() === 'management';
    if (!isAdmin) {
      return NextResponse.json(
        { message: "You are not allowed to reorder exam setup" },
        { status: 403 }
      );
    }
    const body = await req.json();
    const { branch, session, termId, classId, sectionId, orderList } = body;
    if (!branch || !session || !termId || !classId || !sectionId || !Array.isArray(orderList) || orderList.length === 0) {
      return NextResponse.json(
        { message: "Invalid order payload" },
        { status: 400 }
      );
    }
    const setupRef = adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("exams")
      .doc("items")
      .collection("exam_setups");
    const docRefs = orderList.map(item =>
      setupRef.doc(`${session}::${termId}::${classId}::${sectionId}::${item.subjectId}`)
    );
    const snaps = await adminDb.getAll(...docRefs);
    const batch = adminDb.batch();
    const now = FieldValue.serverTimestamp();
    let updatedCount = 0;
    snaps.forEach((snap, idx) => {
      if (!snap.exists) return;
      const nextOrder = Number(orderList[idx]?.order ?? idx);
      if (snap.data()?.order === nextOrder) return;
      batch.update(snap.ref, {
        order: nextOrder,
        updatedAt: now,
        updatedBy: user.uid,
      });
      updatedCount++;
    });
    if (updatedCount > 0) {
      await batch.commit();
    }
    return NextResponse.json(
      { message: "Subject order saved", updatedCount },
      { status: 200 }
    );
  } catch (err) {
    console.error("EXAM SETUP ORDER PATCH ERROR:", err);
    return NextResponse.json(
      { message: err.message || "Internal server error" },
      { status: 500 }
    );
  }
}