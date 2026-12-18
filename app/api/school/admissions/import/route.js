import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";
import { incrementStudentCount } from "@/lib/school/analyticsUtils";

function parseDobAndPassword(dobStr) {
  if (!dobStr) return { dob: "", password: "" };
  const cleanStr = String(dobStr).trim().replace(/\//g, "-");
  const parts = cleanStr.split("-");
  if (parts.length === 3) {
    let day, month, year;
    if (parts[0].length === 4) {
      year = parts[0];
      month = parts[1].padStart(2, "0");
      day = parts[2].padStart(2, "0");
    } else {
      day = parts[0].padStart(2, "0");
      month = parts[1].padStart(2, "0");
      year = parts[2];
    }
    const normalizedDob = `${day}-${month}-${year}`;
    const password = `${day}${month}${year}`;
    return { dob: normalizedDob, password };
  }
  return { dob: cleanStr, password: cleanStr.replace(/\D/g, "") };
}

export async function POST(req) {
  const createdUids = [];
  try {
    const user = await verifyUser(req, "admission.import.manage");
    const body = await req.json();
    const { branch, sessionId, classId, sectionId, students, branchCode } = body;
    if (!branchCode || !branch || !sessionId || !classId || !sectionId || !Array.isArray(students)) {
      return NextResponse.json({ message: "Invalid payload" }, { status: 400 });
    }

    if (students.length === 0) {
      return NextResponse.json({ message: "No students provided" }, { status: 400 });
    }

    const admissionSet = new Set();
    for (const s of students) {
      if (!s.admissionId || !s.name || !s.dob) {
        return NextResponse.json(
          { message: "admissionId, name and dob are required for all students" },
          { status: 400 }
        );
      }

      if (admissionSet.has(s.admissionId)) {
        return NextResponse.json(
          { message: `Duplicate admissionId in file: ${s.admissionId}` },
          { status: 400 }
        );
      }

      admissionSet.add(s.admissionId);
    }

    const branchSnap = await adminDb.collection("branches").doc(branch).get();
    const branchName = branchSnap.exists ? (branchSnap.data().name || "Main Campus") : "Main Campus";

    const headsSnap = await adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("fees")
      .doc("heads")
      .collection("items")
      .where("category", "==", "transport")
      .where("status", "==", "active")
      .get();

    const transportHead = headsSnap.docs[0];
    const transportHeadId = transportHead ? transportHead.id : null;

    const lastRollSnap = await adminDb
      .collection("schools")
      .doc(user.schoolId)
      .collection("branches")
      .doc(branch)
      .collection("students")
      .where("className", "==", classId)
      .where("section", "==", sectionId)
      .where("currentSession", "==", sessionId)
      .orderBy("rollNo", "desc")
      .limit(1)
      .get();

    let nextRoll = lastRollSnap.empty
      ? 1
      : (lastRollSnap.docs[0].data().rollNo || 0) + 1;

    const preparedStudents = [];
    for (const s of students) {
      const appId = branchCode.toUpperCase() + s.admissionId;
      const email = `${appId}@${user.schoolCode.toLowerCase()}.appitor`;
      const { dob: normalizedDob, password } = parseDobAndPassword(s.dob);

      const authUser = await adminAuth.createUser({
        email,
        password,
        displayName: s.name.trim(),
      });

      createdUids.push(authUser.uid);
      preparedStudents.push({
        uid: authUser.uid,
        email,
        appId,
        rollNo: nextRoll++,
        ...s,
        dob: normalizedDob,
        admissionId: s.admissionId.toString().trim(),
        name: s.name.trim(),
        fatherName: s.fatherName?.toString().trim() || "",
        motherName: s.motherName?.toString().trim() || "",
        gender: s.gender?.toString().trim() || "",
        mobile: (s.mobile ?? s.phone ?? "").toString().trim() || null,
        address: s.address?.toString().trim() || "",
        transport: s.transport || "no",
        transportFee: Number(s.transportFee) || 0,
        templateId: s.templateId || "",
        templateName: s.templateName || "",
      });
    }

    await adminDb.runTransaction(async (tx) => {
      const rosterRef = adminDb
        .collection("schools")
        .doc(user.schoolId)
        .collection("branches")
        .doc(branch)
        .collection("meta")
        .doc(`${classId}_${sectionId}_${sessionId}`);

      const metaRef = adminDb
        .collection("schools")
        .doc(user.schoolId)
        .collection("branches")
        .doc(branch)
        .collection("fees")
        .doc("metadata")
        .collection("selectiveAssignments")
        .doc(sessionId);

      const [rosterSnap, metaSnap] = await Promise.all([
        tx.get(rosterRef),
        tx.get(metaRef),
      ]);

      let rosterStudents = [];
      if (rosterSnap.exists) {
        rosterStudents = rosterSnap.data().students || [];
      }

      for (const s of preparedStudents) {
        const studentData = {
          uid: s.uid,
          admissionId: s.admissionId,
          appId: s.appId,
          name: s.name,
          fatherName: s.fatherName,
          motherName: s.motherName,
          gender: s.gender,
          mobile: s.mobile,
          address: s.address,
          dob: s.dob,
          email: s.email,
          className: classId,
          section: sectionId,
          rollNo: s.rollNo,
          rollAssignedAt: FieldValue.serverTimestamp(),
          rollAssignedBy: user.uid,
          schoolId: user.schoolId,
          branchId: branch,
          branchIds: [branch],
          currentBranch: branch,
          branchNames: [branchName],
          status: "active",
          currentSession: sessionId,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          createdBy: user.uid,
          transport: s.transport,
          transportFee: s.transportFee,
          academicHistory: [
            {
              session: sessionId,
              className: classId,
              section: sectionId,
              action: "admitted",
            },
          ],
        };

        const schoolUserRef = adminDb.collection("schoolUsers").doc(s.uid);
        const studentRef = adminDb
          .collection("schools")
          .doc(user.schoolId)
          .collection("branches")
          .doc(branch)
          .collection("students")
          .doc(s.uid);

        tx.set(schoolUserRef, {
          ...studentData,
          role: "student",
          roleId: "student",
        });

        tx.set(studentRef, studentData);

        if (s.templateId && s.templateName) {
          const assignmentRef = adminDb
            .collection("schools")
            .doc(user.schoolId)
            .collection("branches")
            .doc(branch)
            .collection("fees")
            .doc("assignments")
            .collection("items")
            .doc();

          tx.set(assignmentRef, {
            studentId: s.uid,
            studentName: s.name,
            className: classId,
            section: sectionId,
            templateId: s.templateId,
            templateName: s.templateName,
            sessionId: sessionId,
            status: "active",
            assignedAt: FieldValue.serverTimestamp(),
            assignedBy: user.uid,
          });
        }

        rosterStudents.push({
          uid: s.uid,
          name: s.name,
          appId: s.appId,
          rollNo: s.rollNo,
          status: "active",
          dob: s.dob,
          gender: s.gender || "",
        });
      }

      if (!rosterSnap.exists) {
        tx.set(rosterRef, {
          classId,
          sectionId,
          students: rosterStudents,
          count: rosterStudents.length,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.update(rosterRef, {
          students: rosterStudents,
          count: rosterStudents.length,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let selections = {};
      if (metaSnap.exists) {
        selections = metaSnap.data().selections || {};
      }
      if (transportHeadId) {
        if (!selections[classId]) {
          selections[classId] = {};
        }
        if (!selections[classId][transportHeadId]) {
          selections[classId][transportHeadId] = [];
        }
        for (const s of preparedStudents) {
          if (s.transport === "yes") {
            if (!selections[classId][transportHeadId].includes(s.uid)) {
              selections[classId][transportHeadId].push(s.uid);
            }
          } else {
            selections[classId][transportHeadId] = selections[classId][transportHeadId].filter(id => id !== s.uid);
          }
        }
      }
      tx.set(metaRef, { selections, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

      await incrementStudentCount(tx, adminDb, user.schoolId, branch, preparedStudents.length);
    });

    return NextResponse.json({
      success: true,
      count: preparedStudents.length,
    });
  } catch (err) {
    console.error("BULK IMPORT ERROR:", err);
    for (const uid of createdUids) {
      try {
        await adminAuth.deleteUser(uid);
      } catch { }
    }
    if (err.code === "auth/email-already-exists") {
      return NextResponse.json(
        { message: "Admission ID already exists" },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { message: "Failed to import students" },
      { status: 500 }
    );
  }
}
