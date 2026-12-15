export function resolveStudentMonthlyRows({ student, heads, profile, dues, months }) {
  if (!student || !months?.length) return [];
  const exempt = new Set(profile?.exemptHeadIds || []);
  const custom = profile?.customHeadAmounts || {};
  const classId = student.className;
  const baseMonthlyHeads = (heads || []).filter(
    h => h.active !== false && !exempt.has(h.id) && h.billingCycle === "monthly"
  );
  return months.map(m => {
    const dueEntry = (dues || []).find(d => d.period === m.key);
    let breakdown = [];
    let total = 0;
    let paid = 0;
    let status = "due";
    if (dueEntry) {
      breakdown = [...(dueEntry.headsSnapshot || [])];
      total = Number(dueEntry.total || 0);
      paid = Number(dueEntry.paid || 0);
      status = dueEntry.status || "due";
    } else {
      baseMonthlyHeads.forEach(h => {
        let amt = 0;
        if (custom[h.id] !== undefined && custom[h.id] !== null && custom[h.id] !== "") {
          amt = Number(custom[h.id]);
        } else if (h.pricingMode === "class_wise") {
          amt = Number(h.classAmounts?.[classId] || 0);
        } else if (h.pricingMode === "per_student" && h.name.toLowerCase().includes("transport")) {
          amt = profile?.transport?.enabled ? Number(profile.transport.amount || 0) : 0;
        }
        if (amt > 0) {
          breakdown.push({ headId: h.id, headName: h.name, amount: amt });
          total += amt;
        }
      });
      if (profile?.transport?.enabled && Number(profile.transport.amount || 0) > 0) {
        const hasTransportHead = breakdown.some(b => b.headName.toLowerCase().includes("transport"));
        if (!hasTransportHead) {
          const tAmt = Number(profile.transport.amount);
          breakdown.push({ headId: "transport_override", headName: "Transport Fee", amount: tAmt });
          total += tAmt;
        }
      }
    }
    const due = Math.max(0, total - paid);
    if (total > 0 && paid >= total) status = "paid";
    else if (paid > 0) status = "partial";
    return { ...m, breakdown, total, paid, due, status };
  });
}

export function resolveStudentOneTimeRows({ student, heads, profile, dues }) {
  if (!student) return [];
  const exempt = new Set(profile?.exemptHeadIds || []);
  const custom = profile?.customHeadAmounts || {};
  const classId = student.className;
  const oneTimeHeads = (heads || []).filter(
    h => h.active !== false && !exempt.has(h.id) && ["one_time", "yearly", "multi_term"].includes(h.billingCycle)
  );
  const rows = [];
  oneTimeHeads.forEach(h => {
    const defaultAmt = custom[h.id] !== undefined && custom[h.id] !== ""
      ? Number(custom[h.id])
      : Number(h.classAmounts?.[classId] || 0);
    if (h.billingCycle === "multi_term") {
      const count = Math.max(2, Number(h.termCount || h.terms?.length || 2));
      for (let i = 0; i < count; i++) {
        const periodKey = `term-${h.id}-${i + 1}`;
        const dueEntry = (dues || []).find(d => d.period === periodKey);
        const total = dueEntry ? Number(dueEntry.total || 0) : defaultAmt;
        const paid = dueEntry ? Number(dueEntry.paid || 0) : 0;
        const due = Math.max(0, total - paid);
        const status = total > 0 && paid >= total ? "paid" : paid > 0 ? "partial" : "due";
        if (total > 0 || paid > 0) {
          rows.push({
            headId: h.id,
            headName: `${h.name} (#${i + 1})`,
            frequency: `${i + 1} of ${count}`,
            periodKey,
            total,
            paid,
            due,
            status,
          });
        }
      }
      return;
    }
    const periodKey = `${h.billingCycle}-${h.id}`;
    const dueEntry = (dues || []).find(d => d.period === periodKey);
    const total = dueEntry ? Number(dueEntry.total || 0) : defaultAmt;
    const paid = dueEntry ? Number(dueEntry.paid || 0) : 0;
    const due = Math.max(0, total - paid);
    const status = total > 0 && paid >= total ? "paid" : paid > 0 ? "partial" : "due";
    if (total > 0 || paid > 0) {
      rows.push({
        headId: h.id,
        headName: h.name,
        frequency: h.billingCycle,
        periodKey,
        total,
        paid,
        due,
        status,
      });
    }
  });
  return rows;
}
