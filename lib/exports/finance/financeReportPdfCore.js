import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDateSlash } from "@/lib/dateUtils";

const MODES = ["cash", "upi", "card", "netbanking", "wallet", "cheque"];

function fmtRs(val) {
  return `Rs. ${Number(val || 0).toLocaleString("en-IN")}`;
}

function formatMonthLabel(raw) {
  if (!raw) return "-";
  const parts = String(raw).split("-");
  if (parts.length === 2 && parts[0].length === 2 && parts[1].length === 4) {
    const dt = new Date(Number(parts[1]), Number(parts[0]) - 1, 1);
    if (!isNaN(dt.getTime())) {
      return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
  }
  return String(raw);
}

function createReportDoc({ schoolName, branchInfo, reportTitle, periodLabel, accentRgb = [228, 80, 17] }) {
  const doc = new jsPDF("p", "mm", "a4");
  const pageWidth = doc.internal.pageSize.width;
  const margin = 12;

  doc.setFillColor(...accentRgb);
  doc.rect(0, 0, pageWidth, 2.5, "F");

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 2.5, pageWidth, 27.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text((schoolName || "APPITOR SCHOOL").toUpperCase(), margin, 14);

  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(branchInfo?.name || "Main Campus", margin, 21.5);

  const periodText = String(periodLabel || "-");
  const pillW = Math.max(52, doc.getTextWidth(periodText) + 18);
  const pillX = pageWidth - margin - pillW;

  doc.setFillColor(30, 41, 59);
  doc.roundedRect(pillX, 7.5, pillW, 17, 2.5, 2.5, "F");
  doc.setDrawColor(...accentRgb);
  doc.setLineWidth(0.5);
  doc.roundedRect(pillX, 7.5, pillW, 17, 2.5, 2.5, "D");

  doc.setFontSize(6.8);
  doc.setTextColor(203, 213, 225);
  doc.text("REPORT PERIOD", pillX + pillW / 2, 12.8, { align: "center" });

  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text(periodText, pillX + pillW / 2, 20.5, { align: "center" });

  let currentY = 39;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(reportTitle.toUpperCase(), margin, currentY);

  doc.setFontSize(11);
  doc.setTextColor(...accentRgb);
  doc.text(periodText, pageWidth - margin, currentY, { align: "right" });

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.line(margin, currentY + 3.5, pageWidth - margin, currentY + 3.5);

  return { doc, pageWidth, margin, startY: currentY + 9 };
}

function drawMetricCards(doc, margin, pageWidth, y, cards) {
  const gap = 3.5;
  const cardW = (pageWidth - margin * 2 - gap * (cards.length - 1)) / cards.length;
  const cardH = 22;

  cards.forEach((c, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(...c.bg);
    doc.setDrawColor(...c.border);
    doc.setLineWidth(0.45);
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, "FD");

    doc.setFillColor(...c.color);
    doc.roundedRect(x + 4, y + 3.2, 10, 1.3, 0.6, 0.6, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(c.label.toUpperCase(), x + 4, y + 9.2);

    doc.setFontSize(12);
    doc.setTextColor(...c.color);
    doc.text(c.raw ? String(c.value) : fmtRs(c.value), x + 4, y + 17);
  });

  return y + cardH + 9;
}

function drawPaymentModeBreakdownFromRecords(doc, margin, y, records, accentRgb = [37, 99, 235]) {
  const map = {};
  MODES.forEach(m => {
    map[m] = { col: 0, ref: 0, count: 0 };
  });

  (records || []).forEach(r => {
    const mode = String(r.paymentMode || r.payType || r.mode || "cash").toLowerCase();
    if (!map[mode]) map[mode] = { col: 0, ref: 0, count: 0 };
    const amt = Math.abs(Number(r.paidAmount ?? r.amount ?? 0));
    if (r.type === "refund") {
      map[mode].ref += amt;
    } else if (r.type !== "discount" && r.type !== "payroll") {
      map[mode].col += amt;
    }
    map[mode].count += 1;
  });

  const entries = Object.entries(map).filter(([m, v]) => MODES.includes(m) || v.count > 0);
  let totCol = 0;
  let totRef = 0;
  let totCount = 0;

  const body = entries.map(([m, v]) => {
    totCol += v.col;
    totRef += v.ref;
    totCount += v.count;
    return [
      m === "netbanking" ? "NET BANKING" : m.toUpperCase(),
      String(v.count),
      fmtRs(v.col),
      fmtRs(v.ref),
      fmtRs(v.col - v.ref),
    ];
  });
  body.push(["TOTAL", String(totCount), fmtRs(totCol), fmtRs(totRef), fmtRs(totCol - totRef)]);

  if (y > doc.internal.pageSize.height - 60) {
    doc.addPage();
    y = 18;
  }

  const nextY = drawSectionHeading(doc, margin, y, "Payment Mode Breakdown", accentRgb);
  autoTable(doc, {
    startY: nextY,
    margin: { left: margin, right: margin },
    head: [["Payment Mode", "Txns", "Collections", "Refunds", "Net Amount"]],
    body,
    theme: "grid",
    styles: { fontSize: 8, fontStyle: "bold", cellPadding: 2.6, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: "center" },
      2: { halign: "right", textColor: [5, 150, 105] },
      3: { halign: "right", textColor: [220, 38, 38] },
      4: { halign: "right", textColor: [15, 23, 42] },
    },
    didParseCell: data => {
      if (data.section === "body" && data.row.index === body.length - 1) {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.textColor = [30, 58, 138];
      }
    },
  });

  return doc.lastAutoTable.finalY + 9;
}

function drawSectionHeading(doc, margin, y, title, accentRgb = [228, 80, 17]) {
  doc.setFillColor(...accentRgb);
  doc.rect(margin, y - 3.5, 2, 4.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(title.toUpperCase(), margin + 4, y);
  return y + 4;
}

function stampFooters(doc) {
  const totalPages = doc.internal.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;
  const margin = 12;
  const generatedAt = new Date().toLocaleString("en-IN");

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Generated: ${generatedAt}  |  Page ${p} of ${totalPages}`, margin, pageHeight - 7.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text("Powered by Appitor", pageWidth - margin, pageHeight - 7.5, { align: "right" });
  }
}

export function generateDayBookReportPdf({ schoolName, branchInfo, dayData, selectedDate }) {
  const dateObj = selectedDate instanceof Date ? selectedDate : new Date(selectedDate);
  const dateLabel = isNaN(dateObj.getTime())
    ? String(selectedDate || "-")
    : dateObj.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  const { doc, pageWidth, margin, startY } = createReportDoc({
    schoolName,
    branchInfo,
    reportTitle: "Daily Day Book",
    periodLabel: dateLabel,
    accentRgb: [5, 150, 105],
  });

  const colTotal = dayData?.collections?.total || 0;
  const refTotal = dayData?.refunds?.total || 0;
  const expTotal = dayData?.expenses?.total || 0;
  const netVal = dayData?.net ?? colTotal - refTotal - expTotal;

  let y = drawMetricCards(doc, margin, pageWidth, startY, [
    { label: "Total Collection", value: colTotal, color: [5, 150, 105], bg: [236, 253, 245], border: [167, 243, 208] },
    { label: "Total Refunds", value: refTotal, color: [220, 38, 38], bg: [254, 242, 242], border: [254, 202, 202] },
    { label: "Total Expenses", value: expTotal, color: [217, 119, 6], bg: [255, 251, 235], border: [253, 230, 138] },
    { label: "Net Balance", value: netVal, color: [67, 56, 202], bg: [238, 242, 255], border: [199, 210, 254] },
  ]);

  y = drawSectionHeading(doc, margin, y, "Payment Mode Collection & Refund Breakdown", [5, 150, 105]);
  const modeBody = MODES.map(m => {
    const c = dayData?.collections?.[m] || 0;
    const r = dayData?.refunds?.[m] || 0;
    return [m.toUpperCase(), fmtRs(c), fmtRs(r), fmtRs(c - r)];
  });
  modeBody.push(["TOTAL", fmtRs(colTotal), fmtRs(refTotal), fmtRs(colTotal - refTotal)]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Payment Mode", "Collections", "Refunds", "Net Inflow"]],
    body: modeBody,
    theme: "grid",
    styles: { fontSize: 8.5, fontStyle: "bold", cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: "right", textColor: [5, 150, 105] },
      2: { halign: "right", textColor: [220, 38, 38] },
      3: { halign: "right", textColor: [15, 23, 42] },
    },
    didParseCell: data => {
      if (data.row.index === modeBody.length - 1) {
        data.cell.styles.fillColor = [236, 253, 245];
        data.cell.styles.textColor = [15, 23, 42];
      }
    },
  });

  y = doc.lastAutoTable.finalY + 9;
  y = drawSectionHeading(doc, margin, y, "Expense & Cash Closing Summary", [217, 119, 6]);
  const payrollExp = dayData?.expenses?.payroll || 0;
  const otherExp = Math.max(0, expTotal - payrollExp);
  const cashNet = (dayData?.collections?.cash || 0) - (dayData?.refunds?.cash || 0);
  const onlineCol = colTotal - (dayData?.collections?.cash || 0);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Particulars", "Amount"]],
    body: [
      ["Cash Collection (Net of Cash Refunds)", fmtRs(cashNet)],
      ["Online / Bank / UPI Collection", fmtRs(onlineCol)],
      ["Payroll Expenses", fmtRs(payrollExp)],
      ["Other Operational Expenses", fmtRs(otherExp)],
      ["Final Day Net Balance", fmtRs(netVal)],
    ],
    theme: "grid",
    styles: { fontSize: 8.5, fontStyle: "bold", cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: { 1: { halign: "right" } },
    didParseCell: data => {
      if (data.row.index === 4) {
        data.cell.styles.fillColor = [238, 242, 255];
        data.cell.styles.textColor = [67, 56, 202];
      }
    },
  });

  stampFooters(doc);
  window.open(doc.output("bloburl"), "_blank");
}

export function generateReceiptRegisterPdf({ schoolName, branchInfo, receipts, dateLabel }) {
  const { doc, pageWidth, margin, startY } = createReportDoc({
    schoolName,
    branchInfo,
    reportTitle: "Daily Receipt Register",
    periodLabel: dateLabel,
    accentRgb: [37, 99, 235],
  });

  const valid = (receipts || []).filter(r => r.status !== "cancelled");
  const totalCollected = valid
    .filter(r => r.type !== "refund")
    .reduce((s, r) => s + Number(r.paidAmount || r.amount || 0), 0);
  const totalRefunded = valid
    .filter(r => r.type === "refund")
    .reduce((s, r) => s + Math.abs(Number(r.paidAmount || r.amount || 0)), 0);
  const netVal = totalCollected - totalRefunded;

  let y = drawMetricCards(doc, margin, pageWidth, startY, [
    { label: "Total Collected", value: totalCollected, color: [5, 150, 105], bg: [236, 253, 245], border: [167, 243, 208] },
    { label: "Total Refunded", value: totalRefunded, color: [220, 38, 38], bg: [254, 242, 242], border: [254, 202, 202] },
    { label: "Net Collection", value: netVal, color: [37, 99, 235], bg: [239, 246, 255], border: [191, 219, 254] },
    { label: "Receipts Count", value: valid.length, raw: true, color: [15, 23, 42], bg: [248, 250, 252], border: [203, 213, 225] },
  ]);

  y = drawSectionHeading(doc, margin, y, "Transaction-Wise Fee Receipt Register", [37, 99, 235]);

  const rows = valid.map((r, idx) => {
    const amt = Number(r.paidAmount || r.amount || 0);
    const modeStr = String(r.payType || r.mode || "cash").toUpperCase();
    const refStr = r.paymentRefNo ? `${modeStr} (${r.paymentRefNo})` : modeStr;
    return [
      String(idx + 1).padStart(2, "0"),
      r.receiptNo || "-",
      `${r.studentName || "-"}${r.appId ? ` (${r.appId})` : ""}`,
      refStr,
      r.collectedBy?.name || "-",
      r.type === "refund" ? "REFUND" : "FEE",
      fmtRs(Math.abs(amt)),
    ];
  });
  rows.push(["", "", "GRAND TOTAL (NET)", "", "", `${valid.length} Txns`, fmtRs(netVal)]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "Receipt No", "Student (App ID)", "Mode / Ref", "Collected By", "Type", "Amount"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 7.5, fontStyle: "bold", cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      5: { halign: "center" },
      6: { halign: "right" },
    },
    didParseCell: data => {
      if (data.row.index === rows.length - 1) {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.textColor = [30, 58, 138];
      }
    },
  });

  y = doc.lastAutoTable.finalY + 9;
  drawPaymentModeBreakdownFromRecords(doc, margin, y, valid, [37, 99, 235]);

  stampFooters(doc);
  window.open(doc.output("bloburl"), "_blank");
}

export function generateExpenseRegisterPdf({ schoolName, branchInfo, expenses, periodLabel }) {
  const { doc, pageWidth, margin, startY } = createReportDoc({
    schoolName,
    branchInfo,
    reportTitle: "Expense Register",
    periodLabel,
    accentRgb: [217, 119, 6],
  });

  const active = (expenses || []).filter(e => e.status !== "voided");
  const voidedCount = (expenses || []).length - active.length;
  const totalExp = active.reduce((s, e) => s + Number(e.amount || 0), 0);

  const catTotals = {};
  active.forEach(e => {
    const cat = e.category || "General";
    catTotals[cat] = (catTotals[cat] || 0) + Number(e.amount || 0);
  });
  const topCat = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || "-";

  let y = drawMetricCards(doc, margin, pageWidth, startY, [
    { label: "Total Expenses", value: totalExp, color: [217, 119, 6], bg: [255, 251, 235], border: [253, 230, 138] },
    { label: "Active Vouchers", value: active.length, raw: true, color: [15, 23, 42], bg: [248, 250, 252], border: [203, 213, 225] },
    { label: "Top Category", value: topCat, raw: true, color: [67, 56, 202], bg: [238, 242, 255], border: [199, 210, 254] },
    { label: "Voided", value: voidedCount, raw: true, color: [220, 38, 38], bg: [254, 242, 242], border: [254, 202, 202] },
  ]);

  y = drawSectionHeading(doc, margin, y, "Expense Vouchers Breakdown", [217, 119, 6]);
  const rows = active.map((e, idx) => [
    String(idx + 1).padStart(2, "0"),
    e.date || "-",
    e.category || "General",
    e.remark || "-",
    String(e.payType || "cash").toUpperCase(),
    fmtRs(e.amount),
  ]);
  rows.push(["", "", "TOTAL EXPENSES", "", `${active.length} Entries`, fmtRs(totalExp)]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "Date", "Category", "Particulars / Remark", "Mode", "Amount"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 8, fontStyle: "bold", cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      4: { halign: "center" },
      5: { halign: "right", textColor: [180, 83, 9] },
    },
    didParseCell: data => {
      if (data.row.index === rows.length - 1) {
        data.cell.styles.fillColor = [255, 251, 235];
        data.cell.styles.textColor = [146, 64, 14];
      }
    },
  });

  stampFooters(doc);
  window.open(doc.output("bloburl"), "_blank");
}

export function generateUnifiedFinanceReportPdf({ branchInfo, schoolName, summary, trend = [], mode = "month", label }) {
  const isMonth = mode === "month";
  const collectionsVal = isMonth ? (summary?.collections?.total || 0) : (summary?.collections || 0);
  const refundsVal = isMonth ? (summary?.refunds?.total || 0) : (summary?.refunds || 0);
  const expensesVal = isMonth ? (summary?.expenses?.total || 0) : (summary?.expenses || 0);
  const netVal = summary?.net ?? collectionsVal - refundsVal - expensesVal;

  const { doc, pageWidth, margin, startY } = createReportDoc({
    schoolName,
    branchInfo,
    reportTitle: isMonth ? "Monthly Financial Report" : "Annual Session Statement",
    periodLabel: isMonth ? formatMonthLabel(label) : `Session ${label}`,
    accentRgb: isMonth ? [228, 80, 17] : [67, 56, 202],
  });

  let y = drawMetricCards(doc, margin, pageWidth, startY, [
    { label: "Total Collections", value: collectionsVal, color: [5, 150, 105], bg: [236, 253, 245], border: [167, 243, 208] },
    { label: "Total Refunds", value: refundsVal, color: [220, 38, 38], bg: [254, 242, 242], border: [254, 202, 202] },
    { label: "Total Expenses", value: expensesVal, color: [217, 119, 6], bg: [255, 251, 235], border: [253, 230, 138] },
    { label: "Net Surplus", value: netVal, color: [67, 56, 202], bg: [238, 242, 255], border: [199, 210, 254] },
  ]);

  if (isMonth && summary?.collections) {
    y = drawSectionHeading(doc, margin, y, "Payment Mode Distribution", [228, 80, 17]);
    const modeRows = MODES.map(m => {
      const c = summary.collections?.[m] || 0;
      const r = summary.refunds?.[m] || 0;
      return [m.toUpperCase(), fmtRs(c), fmtRs(r), fmtRs(c - r)];
    });
    modeRows.push(["TOTAL", fmtRs(collectionsVal), fmtRs(refundsVal), fmtRs(collectionsVal - refundsVal)]);

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [["Mode", "Collections", "Refunds", "Net Inflow"]],
      body: modeRows,
      theme: "grid",
      styles: { fontSize: 8.5, fontStyle: "bold", cellPadding: 3, textColor: [30, 41, 59] },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        1: { halign: "right", textColor: [5, 150, 105] },
        2: { halign: "right", textColor: [220, 38, 38] },
        3: { halign: "right" },
      },
      didParseCell: data => {
        if (data.row.index === modeRows.length - 1) {
          data.cell.styles.fillColor = [255, 247, 237];
          data.cell.styles.textColor = [154, 52, 18];
        }
      },
    });
    y = doc.lastAutoTable.finalY + 9;
  }

  if (trend && trend.length > 0) {
    y = drawSectionHeading(doc, margin, y, isMonth ? "Month Ledger Summary" : "Month-By-Month Financial Ledger", [67, 56, 202]);
    const tableRows = trend.map(t => [
      t.label,
      fmtRs(t.collections?.total || 0),
      fmtRs(t.refunds?.total || 0),
      fmtRs(t.expenses?.total || 0),
      fmtRs(t.expenses?.payroll || 0),
      fmtRs(t.net || 0),
    ]);
    if (!isMonth) {
      tableRows.push([
        "ANNUAL TOTAL",
        fmtRs(collectionsVal),
        fmtRs(refundsVal),
        fmtRs(expensesVal),
        fmtRs(summary?.payroll || 0),
        fmtRs(netVal),
      ]);
    }

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [["Period", "Collections", "Refunds", "Expenses", "Payroll", "Net Surplus"]],
      body: tableRows,
      theme: "grid",
      styles: { fontSize: 8, fontStyle: "bold", cellPadding: 2.8, textColor: [30, 41, 59] },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        1: { halign: "right", textColor: [5, 150, 105] },
        2: { halign: "right", textColor: [220, 38, 38] },
        3: { halign: "right", textColor: [217, 119, 6] },
        4: { halign: "right" },
        5: { halign: "right", textColor: [67, 56, 202] },
      },
      didParseCell: data => {
        if (!isMonth && data.row.index === tableRows.length - 1) {
          data.cell.styles.fillColor = [238, 242, 255];
          data.cell.styles.textColor = [55, 48, 163];
        }
      },
    });
    y = doc.lastAutoTable.finalY + 9;
  }

  const refundRatio = collectionsVal > 0 ? ((refundsVal / collectionsVal) * 100).toFixed(1) : "0.0";
  const bestMonth = trend.length > 0
    ? trend.reduce((a, b) => ((b.net || 0) > (a.net || 0) ? b : a), trend[0])
    : null;

  y = drawSectionHeading(doc, margin, y, "Executive Summary", [15, 23, 42]);
  const insights = [
    bestMonth ? `Peak Performance Period: ${bestMonth.label} with Net Surplus of ${fmtRs(bestMonth.net || 0)}.` : null,
    `Total Outflow (Refunds + Expenses): ${fmtRs(refundsVal + expensesVal)} across the selected period.`,
    `Refund-to-Collection Ratio: ${refundRatio}% (${Number(refundRatio) < 10 ? "Healthy Retention" : "Monitor Refunds"}).`,
  ].filter(Boolean);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  insights.forEach((line, i) => {
    doc.text(`• ${line}`, margin + 2, y + 3 + i * 5.5);
  });

  stampFooters(doc);
  window.open(doc.output("bloburl"), "_blank");
}

export function generateFeeLedgerReportPdf({ branchInfo, schoolName, transactions = [], filters = {}, summary = {} }) {
  let periodLabel = filters.label || "-";
  if (!filters.label && filters.startDate && filters.endDate) {
    const sLabel = formatDateSlash(new Date(filters.startDate));
    const eLabel = formatDateSlash(new Date(filters.endDate));
    periodLabel = filters.startDate === filters.endDate ? sLabel : `${sLabel} - ${eLabel}`;
  }

  const { doc, pageWidth, margin, startY } = createReportDoc({
    schoolName,
    branchInfo,
    reportTitle: "Fee Ledger Report",
    periodLabel,
    accentRgb: [37, 99, 235],
  });

  let y = drawMetricCards(doc, margin, pageWidth, startY, [
    { label: "Total Collections", value: summary.totalPaid || 0, color: [5, 150, 105], bg: [236, 253, 245], border: [167, 243, 208] },
    { label: "Total Refunds", value: summary.totalRefund || 0, color: [220, 38, 38], bg: [254, 242, 242], border: [254, 202, 202] },
    { label: "Net Balance", value: summary.netBalance || 0, color: [37, 99, 235], bg: [239, 246, 255], border: [191, 219, 254] },
    { label: "Transactions", value: transactions.length, raw: true, color: [15, 23, 42], bg: [248, 250, 252], border: [203, 213, 225] },
  ]);

  y = drawSectionHeading(doc, margin, y, "Transaction Ledger Entries", [37, 99, 235]);

  const rows = transactions.map((t, idx) => [
    String(idx + 1).padStart(2, "0"),
    t.receiptNo || "-",
    String(t.appId || "-").toUpperCase(),
    t.createdAt?.toDate ? formatDateSlash(t.createdAt.toDate()) : "-",
    String(t.paymentMode || "CASH").toUpperCase(),
    String(t.type || "PAYMENT").toUpperCase(),
    fmtRs(Math.abs(Number(t.amount || 0))),
  ]);
  rows.push(["", "", "NET LEDGER BALANCE", "", `${transactions.length} Txns`, "", fmtRs(summary.netBalance || 0)]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "Receipt No", "App ID", "Date", "Mode", "Type", "Amount"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 7.5, fontStyle: "bold", cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      5: { halign: "center" },
      6: { halign: "right" },
    },
    didParseCell: data => {
      if (data.section === "body" && data.row.index === rows.length - 1) {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.textColor = [30, 58, 138];
        return;
      }
      if (data.section === "body" && data.column.index === 5) {
        if (data.cell.raw === "REFUND") {
          data.cell.styles.textColor = [220, 38, 38];
        } else if (data.cell.raw === "PAYROLL") {
          data.cell.styles.textColor = [217, 119, 6];
        } else {
          data.cell.styles.textColor = [5, 150, 105];
        }
      }
    },
  });

  y = doc.lastAutoTable.finalY + 9;
  drawPaymentModeBreakdownFromRecords(doc, margin, y, transactions, [37, 99, 235]);

  stampFooters(doc);
  window.open(doc.output("bloburl"), "_blank");
}
