import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";
import { incrementEmployeeCount } from "@/lib/school/analyticsUtils";

export async function POST(req) {
  let createdUid = null;
  try {
    const body = await req.json();
    const { name, mobile, email, gender, roleId, role, salary, branchIds, branchNames } = body;
    if (!name || !mobile || !roleId || !branchIds?.length) {
      return NextResponse.json(
        { message: "Missing required fields" },
        { status: 400 }
      );
    }

    const primaryBranch = branchIds[0];
    const user = await verifyUser(req, "employee.admit.manage", false, primaryBranch);

    const schoolRef = adminDb.collection("schools").doc(user.schoolId);
    const branchRef = schoolRef.collection("branches").doc(primaryBranch);

    const cleanName = name.replace(/\s+/g, '').toLowerCase().slice(0, 4);
    const last4Mobile = mobile.slice(-4);
    const generatedPassword = `${cleanName}@${last4Mobile}`;

    const branchSnap = await branchRef.get();
    const schoolSnap = await schoolRef.get();

    if (!branchSnap.exists || !schoolSnap.exists) {
      return NextResponse.json(
        { message: "Branch or School not found" },
        { status: 404 }
      );
    }

    const branchData = branchSnap.data();
    const schoolData = schoolSnap.data();
    const nextCounter = (branchData.employeeCounter || 0) + 1;

    const employeeId = `${schoolData.code}-${branchData.appitorCode}E${1000 + nextCounter}`;
    const authEmail = `${employeeId.toLowerCase()}@${schoolData.code.toLowerCase()}.appitor`;

    const authUser = await adminAuth.createUser({
      email: authEmail,
      password: generatedPassword,
      displayName: name,
      disabled: false,
    });

    const uid = authUser.uid;
    createdUid = uid;

    await adminDb.runTransaction(async (tx) => {
      const schoolUserRef = adminDb.collection("schoolUsers").doc(uid);
      const employeeRef = adminDb
        .collection("schools")
        .doc(user.schoolId)
        .collection("branches")
        .doc(primaryBranch)
        .collection("employees")
        .doc(uid);

      const metaEmployeesRef = adminDb
        .collection("schools")
        .doc(user.schoolId)
        .collection("branches")
        .doc(primaryBranch)
        .collection("meta")
        .doc("employees");

      const latestBranchSnap = await tx.get(branchRef);
      const latestCounter = latestBranchSnap.data()?.employeeCounter || 0;
      if (latestCounter !== (nextCounter - 1)) {
        throw new Error("Employee counter updated concurrently. Please try again.");
      }

      const metaSnap = await tx.get(metaEmployeesRef);

      const baseEmployeeData = {
        uid,
        employeeId,
        name,
        mobile,
        email: email || null,
        gender: gender || null,
        roleId,
        role,
        salary: salary || null,
        schoolId: user.schoolId,
        schoolCode: schoolData.code,
        branchIds,
        currentBranch: primaryBranch,
        branchNames,
        status: "active",
        createdBy: user.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(schoolUserRef, baseEmployeeData);
      tx.set(employeeRef, {
        ...baseEmployeeData,
        password: generatedPassword,
      });

      tx.update(branchRef, { employeeCounter: nextCounter });

      await incrementEmployeeCount(tx, adminDb, user.schoolId, primaryBranch, 1);

      const metaEntry = {
        uid,
        employeeId,
        name,
        mobile,
        roleId,
        role,
        status: "active",
      };

      if (!metaSnap.exists) {
        tx.set(metaEmployeesRef, {
          employees: [metaEntry],
          count: 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        const data = metaSnap.data();
        const employees = data.employees || [];
        employees.push(metaEntry);
        tx.update(metaEmployeesRef, {
          employees,
          count: employees.length,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: "Employee admitted successfully",
      employeeId,
      password: generatedPassword
    });
  } catch (err) {
    console.error("ADMIT EMPLOYEE ERROR:", err);
    if (createdUid) {
      try {
        await adminAuth.deleteUser(createdUid);
      } catch (rollbackErr) {
        console.error("FAILED TO ROLLBACK AUTH USER:", rollbackErr);
      }
    }
    return NextResponse.json(
      { message: "Failed: " + err.message },
      { status: 500 }
    );
  }
}
