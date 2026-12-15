import { NextResponse } from "next/server";
import { verifyUser } from "@/lib/verifyUser";

const ALLOWED_PAY_TYPES = ["cash", "upi", "card", "netbanking", "wallet", "cheque"];

function buildPrompt(context) {
  const pendingMonths = context?.pendingMonths || [];
  const oneTimeDues = context?.oneTimeDues || [];
  const flexibleHeads = context?.flexibleHeads || [];

  return `You are an accurate school fee receipt parser.
Read the uploaded fee receipt image and extract the payment details as strict JSON.

VALID SCHOOL FEE OPTIONS (Match receipt line items ONLY against these):
1. Pending Monthly Dues:
${JSON.stringify(pendingMonths)}

2. Pending One-Time Dues:
${JSON.stringify(oneTimeDues)}

3. Active Flexible Fee Heads:
${JSON.stringify(flexibleHeads)}

RULES:
- Return ONLY valid JSON matching the exact schema below.
- "payType" must be one of: "cash", "upi", "card", "netbanking", "wallet", "cheque". Default to "cash" if unclear.
- Match monthly fees (e.g. "Tuition", "Oct", "October", "Monthly Fee") to "matchedMonths" using the exact "key" and "label" from Pending Monthly Dues.
- Match one-time fees (e.g. "Admission Fee") to "matchedOneTime" using the exact "periodKey" and "headName" from Pending One-Time Dues.
- Match other valid heads (e.g. "Exam", "Fine", "Book", "Transport") to "matchedFlexible" using the exact "id" -> "headId" and "name" -> "headName" from Active Flexible Fee Heads. Handle minor spelling mistakes (e.g. "Tution" -> "Tuition Fee").
- If a fee item on the receipt does NOT match any item in the 3 lists above, put it in "unmatchedItems" with "exists": false.
- All amounts must be numbers (no currency symbols).
- If "paidAmount" is missing on the receipt, sum the matched + unmatched item amounts.

JSON SCHEMA:
{
  "paidAmount": number,
  "payType": "cash" | "upi" | "card" | "netbanking" | "wallet" | "cheque",
  "receiptRef": string | null,
  "date": string | null,
  "discountValue": number,
  "matchedMonths": [{ "key": string, "label": string, "amount": number }],
  "matchedOneTime": [{ "periodKey": string, "headName": string, "amount": number }],
  "matchedFlexible": [{ "headId": string, "headName": string, "amount": number }],
  "unmatchedItems": [{ "rawName": string, "amount": number, "exists": false }],
  "confidence": "high" | "medium" | "low"
}`;
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { branch, imageBase64, mimeType = "image/jpeg", context } = body;

    if (!branch || !imageBase64) {
      return NextResponse.json(
        { message: "Branch and receipt image are required." },
        { status: 400 }
      );
    }

    await verifyUser(req, "fee.operations.manage", false, branch);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          message:
            "GEMINI_API_KEY is not configured in .env. Add a free Google AI Studio key to enable receipt scanning.",
        },
        { status: 503 }
      );
    }

    // ~1.5 MB base64 cap (~1.1 MB binary)
    if (imageBase64.length > 1_500_000) {
      return NextResponse.json(
        { message: "Compressed image is too large. Please upload a clearer/smaller photo." },
        { status: 400 }
      );
    }

    const models = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-2.5-flash-lite"];
    const requestPayload = JSON.stringify({
      contents: [
        {
          parts: [
            { text: buildPrompt(context) },
            {
              inline_data: {
                mime_type: mimeType,
                data: imageBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    let geminiRes = null;
    let lastErrText = "";

    for (const model of models) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestPayload,
      });

      if (geminiRes.ok) break;

      lastErrText = await geminiRes.text();
      if (![404, 429, 503].includes(geminiRes.status)) {
        break;
      }
      console.warn(`Gemini model ${model} returned ${geminiRes.status}, trying fallback...`);
    }

    if (!geminiRes || !geminiRes.ok) {
      console.error("Gemini API error:", lastErrText);
      if (geminiRes?.status === 429) {
        return NextResponse.json(
          { message: "Free AI rate limit reached. Please wait a few seconds and try again." },
          { status: 429 }
        );
      }
      if (geminiRes?.status === 503) {
        return NextResponse.json(
          { message: "AI service is experiencing high demand right now. Please try again in a few seconds." },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { message: "Failed to analyze receipt image." },
        { status: 502 }
      );
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return NextResponse.json(
        { message: "Could not extract data from the receipt image." },
        { status: 422 }
      );
    }

    const parsed = JSON.parse(rawText);

    const validMonthKeys = new Set((context?.pendingMonths || []).map(m => m.key));
    const validOneTimeKeys = new Set((context?.oneTimeDues || []).map(o => o.periodKey));
    const validFlexIds = new Set((context?.flexibleHeads || []).map(f => f.id));

    const matchedMonths = (parsed.matchedMonths || []).filter(m => validMonthKeys.has(m.key));
    const matchedOneTime = (parsed.matchedOneTime || []).filter(o => validOneTimeKeys.has(o.periodKey));
    const matchedFlexible = (parsed.matchedFlexible || []).filter(f => validFlexIds.has(f.headId));
    const unmatchedItems = (parsed.unmatchedItems || []).map(u => ({
      rawName: String(u.rawName || "Unknown Fee"),
      amount: Number(u.amount || 0),
      exists: false,
    }));

    const payType = ALLOWED_PAY_TYPES.includes(String(parsed.payType || "").toLowerCase())
      ? String(parsed.payType).toLowerCase()
      : "cash";

    const normalized = {
      paidAmount: Math.max(0, Number(parsed.paidAmount || 0)),
      payType,
      receiptRef: parsed.receiptRef ? String(parsed.receiptRef) : null,
      date: parsed.date ? String(parsed.date) : null,
      discountValue: Math.max(0, Number(parsed.discountValue || 0)),
      matchedMonths,
      matchedOneTime,
      matchedFlexible,
      unmatchedItems,
      confidence: parsed.confidence || "medium",
    };

    return NextResponse.json({ success: true, data: normalized });
  } catch (err) {
    console.error("Scan receipt error:", err);
    return NextResponse.json(
      { message: err.message || "Failed to scan receipt." },
      { status: 500 }
    );
  }
}
