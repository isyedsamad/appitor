import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifyUser } from "@/lib/verifyUser";
import { FieldValue } from "firebase-admin/firestore";

const DEFAULT_HEADS = [
  { name: "Tuition Fee", billingCycle: "monthly", pricingMode: "class_wise" },
  { name: "Admission Fee", billingCycle: "one_time", pricingMode: "class_wise" },
  { name: "Exam Fee", billingCycle: "yearly", pricingMode: "class_wise" },
  { name: "Transport Fee", billingCycle: "monthly", pricingMode: "per_student" },
  { name: "Late Fine", billingCycle: "on_demand", pricingMode: "on_demand" },
];

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const branch = searchParams.get("branch");
    if (!branch) {
      return NextResponse.json({ message: "Branch is required" }, { status: 400 });
    }
    const user = await verifyUser(req, "fee.setup.view", false, branch);
    const feesRef = adminDb.collection("schools").doc(user.schoolId).collection("branches").doc(branch).collection("fees");
    const [headsSnap, routesSnap] = await Promise.all([
      feesRef.doc("config_heads").collection("items").orderBy("createdAt", "asc").get(),
      feesRef.doc("config_routes").collection("items").orderBy("createdAt", "asc").get(),
    ]);
    return NextResponse.json({
      heads: headsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      routes: routesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to load fee setup" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, action, heads, routes, head, route, id } = body;
    if (!branch || !action) {
      return NextResponse.json({ message: "Branch and action are required" }, { status: 400 });
    }
    const user = await verifyUser(req, "fee.setup.manage", false, branch);
    const feesRef = adminDb.collection("schools").doc(user.schoolId).collection("branches").doc(branch).collection("fees");
    const now = FieldValue.serverTimestamp();
    if (action === "seed_defaults") {
      const batch = adminDb.batch();
      const headsCol = feesRef.doc("config_heads").collection("items");
      DEFAULT_HEADS.forEach(item => {
        const ref = headsCol.doc();
        batch.set(ref, {
          name: item.name,
          billingCycle: item.billingCycle,
          pricingMode: item.pricingMode,
          classAmounts: {},
          active: true,
          createdAt: now,
          updatedAt: now,
        });
      });
      await batch.commit();
      return NextResponse.json({ success: true });
    }
    if (action === "save_matrix" && Array.isArray(heads)) {
      const batch = adminDb.batch();
      const headsCol = feesRef.doc("config_heads").collection("items");
      heads.forEach(h => {
        const ref = h.id ? headsCol.doc(h.id) : headsCol.doc();
        const cleanAmounts = {};
        if (h.classAmounts && typeof h.classAmounts === "object") {
          Object.entries(h.classAmounts).forEach(([cid, val]) => {
            const num = Number(val);
            if (!isNaN(num) && num >= 0) cleanAmounts[cid] = num;
          });
        }
        batch.set(ref, {
          name: String(h.name || "").trim(),
          billingCycle: h.billingCycle || "monthly",
          pricingMode: h.pricingMode || "class_wise",
          termCount: h.billingCycle === "multi_term" ? Math.max(2, Number(h.termCount || 2)) : 1,
          classAmounts: cleanAmounts,
          active: h.active !== false,
          updatedAt: now,
          ...(h.id ? {} : { createdAt: now }),
        }, { merge: true });
      });
      await batch.commit();
      return NextResponse.json({ success: true });
    }
    if (action === "upsert_head" && head?.name) {
      const headsCol = feesRef.doc("config_heads").collection("items");
      const ref = head.id ? headsCol.doc(head.id) : headsCol.doc();
      await ref.set({
        name: String(head.name).trim(),
        billingCycle: head.billingCycle || "monthly",
        pricingMode: head.pricingMode || "class_wise",
        termCount: head.billingCycle === "multi_term" ? Math.max(2, Number(head.termCount || 2)) : 1,
        classAmounts: head.classAmounts || {},
        active: head.active !== false,
        updatedAt: now,
        ...(head.id ? {} : { createdAt: now }),
      }, { merge: true });
      return NextResponse.json({ success: true, id: ref.id });
    }
    if (action === "delete_head" && id) {
      await feesRef.doc("config_heads").collection("items").doc(id).delete();
      return NextResponse.json({ success: true });
    }
    if (action === "upsert_route" && route?.name) {
      const routesCol = feesRef.doc("config_routes").collection("items");
      const ref = route.id ? routesCol.doc(route.id) : routesCol.doc();
      await ref.set({
        name: String(route.name).trim(),
        amount: Math.max(0, Number(route.amount || 0)),
        active: route.active !== false,
        updatedAt: now,
        ...(route.id ? {} : { createdAt: now }),
      }, { merge: true });
      return NextResponse.json({ success: true, id: ref.id });
    }
    if (action === "delete_route" && id) {
      await feesRef.doc("config_routes").collection("items").doc(id).delete();
      return NextResponse.json({ success: true });
    }
    if (action === "bulk_routes" && Array.isArray(routes)) {
      const batch = adminDb.batch();
      const routesCol = feesRef.doc("config_routes").collection("items");
      routes.forEach(r => {
        const ref = r.id ? routesCol.doc(r.id) : routesCol.doc();
        batch.set(ref, {
          name: String(r.name || "").trim(),
          amount: Math.max(0, Number(r.amount || 0)),
          active: r.active !== false,
          updatedAt: now,
          ...(r.id ? {} : { createdAt: now }),
        }, { merge: true });
      });
      await batch.commit();
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ message: "Invalid action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ message: err.message || "Failed to update fee setup" }, { status: 500 });
  }
}
