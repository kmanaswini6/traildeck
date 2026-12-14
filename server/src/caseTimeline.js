import { aggregateCaseIntelligence } from "./caseIntelligence.js";

// Shared timeline construction (Phase 5.2), used by both the timeline
// endpoint and the case report so event shaping stays identical.
// Pure function over already-fetched rows.

export function buildCaseTimeline({ caseRecord, documents, hearings, now = Date.now() }) {
  const events = [];

  events.push({
    type: "case_created",
    date: caseRecord.createdAt.toISOString(),
    title: `Case created: ${caseRecord.title}`,
    origin: "system",
    target: { kind: "case", caseId: caseRecord.id },
  });

  for (const doc of documents) {
    events.push({
      type: "document_uploaded",
      date: doc.createdAt.toISOString(),
      title: `Uploaded ${doc.originalName}`,
      origin: "user",
      target: { kind: "document", documentId: doc.id },
    });
  }

  for (const hearing of hearings) {
    events.push({
      type: "hearing",
      date: hearing.hearingDate.toISOString(),
      title: hearing.purpose ? `Hearing: ${hearing.purpose}` : "Hearing",
      origin: "user",
      status: hearing.status,
      court: hearing.court ?? null,
      upcoming: hearing.hearingDate.getTime() >= now,
      target: { kind: "hearing", hearingId: hearing.id },
    });
  }

  // Phase 3 structured extraction dates, reusing the shared aggregation.
  // Only document-origin (quoted) dates are timeline events; AI-summary
  // dates stay in case intelligence where they are labelled as AI.
  const { importantDates } = aggregateCaseIntelligence(documents);
  for (const entry of importantDates) {
    if (entry.origin !== "document") continue;
    const parsed = new Date(entry.date);
    if (Number.isNaN(parsed.getTime())) continue;
    events.push({
      type: "extracted_date",
      date: parsed.toISOString(),
      title: `Extracted date: ${entry.date}`,
      origin: "document",
      note: "Extracted, verify",
      documentName: entry.documentName,
      target: { kind: "document", documentId: entry.documentId },
    });
  }

  events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return events;
}
