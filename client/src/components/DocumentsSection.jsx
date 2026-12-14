import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import {
  completeDocumentUpload,
  createDocumentUploadUrl,
  deleteDocument,
  downloadStoredFile,
  getDocumentDownloadUrl,
  getDocumentIntelligence,
  indexDocument,
  listDocuments,
  processDocument,
  retryDocumentProcessing,
  updateDocumentSharing,
  uploadFileToStorage,
} from "../documentsApi.js";
import { startSummaryProcessing } from "../ai/summaries.js";
import { formatFieldLabel } from "../intelligenceLabels.js";
import ConfirmDialog from "./ConfirmDialog.jsx";
import StatusBadge from "./StatusBadge.jsx";
import { DocumentListSkeleton } from "./Skeletons.jsx";

const MAX_SIZE = 10 * 1024 * 1024;
const MIME_BY_EXTENSION = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

function fileMimeType(file) {
  if (file.type) return file.type;
  const extension = file.name.toLowerCase().split(".").pop();
  return MIME_BY_EXTENSION[extension] || "";
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function fileTypeLabel(document) {
  const extension = String(document.originalName || "")
    .toLowerCase()
    .split(".")
    .pop();
  if (MIME_BY_EXTENSION[extension]) return extension.toUpperCase();
  const subtype = String(document.mimeType || "").split("/").pop();
  return subtype ? subtype.toUpperCase() : "FILE";
}

function errorMessage(err, fallback) {
  if (err instanceof ApiError) {
    if (err.code === "STORAGE_NOT_CONFIGURED") return "Document storage is not configured.";
    if (err.code === "NOT_CONFIGURED") return "AI summaries require GEMINI_API_KEY on the server.";
    return err.message;
  }
  return fallback;
}

function confidenceTone(confidence) {
  if (confidence >= 80) return "high";
  if (confidence >= 50) return "medium";
  return "low";
}

function documentIdFromHash() {
  const prefix = "#document-";
  if (!window.location.hash.startsWith(prefix)) return "";
  try {
    return decodeURIComponent(window.location.hash.slice(prefix.length));
  } catch {
    return "";
  }
}

function progressPercent({ loaded, total }) {
  if (!total) return null;
  return Math.min(100, Math.round((loaded / total) * 100));
}

const DocumentsSection = forwardRef(function DocumentsSection(
  { caseId, onIntelligenceChange },
  ref
) {
  const [documents, setDocuments] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState("preparing");
  const [uploadProgress, setUploadProgress] = useState({ loaded: 0, total: 0 });
  const [uploadError, setUploadError] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");
  const [details, setDetails] = useState({});
  const [busyId, setBusyId] = useState("");
  const [downloadingId, setDownloadingId] = useState("");
  const [downloadProgress, setDownloadProgress] = useState({
    stage: "preparing",
    loaded: 0,
    total: 0,
  });
  const [expandedTextId, setExpandedTextId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [targetDocumentId, setTargetDocumentId] = useState(documentIdFromHash);

  const loadDocuments = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const result = await listDocuments(caseId);
      setDocuments(result.data || []);
    } catch (err) {
      setListError(errorMessage(err, "Could not load documents."));
    } finally {
      setListLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(loadDocuments, 0);
    return () => clearTimeout(timer);
  }, [loadDocuments]);

  useEffect(() => {
    const onHashChange = () => setTargetDocumentId(documentIdFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const loadDetails = useCallback(
    async (documentId) => {
      setDetails((prev) => ({
        ...prev,
        [documentId]: { ...prev[documentId], loading: true, open: true, error: "" },
      }));
      try {
        const intel = await getDocumentIntelligence(caseId, documentId);
        setDetails((prev) => ({
          ...prev,
          [documentId]: {
            open: true,
            loading: false,
            error: "",
            status: intel.status,
            extractedText: intel.extractedText,
            aiSummary: intel.aiSummary,
            structured: intel.structured,
            processingError: intel.error,
            failureCount: intel.processingStatus?.failureCount || 0,
            indexStatus: intel.indexStatus,
            indexedAt: intel.indexedAt,
            indexError: intel.indexError,
            sharedWithClient: intel.sharedWithClient,
          },
        }));
        return intel;
      } catch (err) {
        setDetails((prev) => ({
          ...prev,
          [documentId]: {
            ...prev[documentId],
            loading: false,
            open: true,
            error: errorMessage(err, "Could not load document intelligence."),
          },
        }));
        return null;
      }
    },
    [caseId]
  );

  const openDocument = useCallback(
    (documentId) => {
      if (!documentId) return;
      setTargetDocumentId(documentId);
      const nextHash = `#document-${encodeURIComponent(documentId)}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}${nextHash}`
        );
      }

      const current = details[documentId];
      if (!current?.open && !current?.loading) loadDetails(documentId);
      requestAnimationFrame(() => {
        const target = document.getElementById(`document-${documentId}`);
        target?.scrollIntoView({ block: "start" });
        target?.focus({ preventScroll: true });
      });
    },
    [details, loadDetails]
  );

  useImperativeHandle(ref, () => ({ openDocument }), [openDocument]);

  // Deep links often arrive before the async document list exists. Open the
  // intelligence panel and re-apply the anchor once the card has rendered.
  useEffect(() => {
    if (listLoading || !targetDocumentId) return undefined;
    const target = document.getElementById(`document-${targetDocumentId}`);
    if (!target) return undefined;
    const shouldLoad = !details[targetDocumentId]?.open && !details[targetDocumentId]?.loading;
    const timer = shouldLoad ? setTimeout(() => loadDetails(targetDocumentId), 0) : undefined;
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView({ block: "start" });
    });
    return () => {
      if (timer) clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [listLoading, documents, targetDocumentId, details, loadDetails]);

  const toggleDetails = (documentId) => {
    const current = details[documentId];
    if (current?.open) {
      setDetails((prev) => ({ ...prev, [documentId]: { ...current, open: false } }));
      return;
    }
    loadDetails(documentId);
  };

  const notifyChange = () => {
    if (typeof onIntelligenceChange === "function") onIntelligenceChange();
  };

  const clearDetailError = (documentId) => {
    setDetails((prev) => {
      if (!prev[documentId]) return prev;
      return {
        ...prev,
        [documentId]: { ...prev[documentId], error: "", errorCode: "" },
      };
    });
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    setUploadError("");
    setUploadNotice("");
    const input = event.currentTarget.elements["document-file"];
    const file = input?.files?.[0];
    if (!file) {
      setUploadError("Choose a file to upload.");
      return;
    }
    const extension = file.name.toLowerCase().split(".").pop();
    const mimeType = fileMimeType(file);
    if (!MIME_BY_EXTENSION[extension] || MIME_BY_EXTENSION[extension] !== mimeType) {
      setUploadError("Allowed files: PDF, DOC, DOCX, TXT, JPG, JPEG, PNG.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_SIZE) {
      setUploadError("File size must be greater than zero and no more than 10 MB.");
      return;
    }

    setUploading(true);
    setUploadStage("preparing");
    setUploadProgress({ loaded: 0, total: file.size });
    try {
      const metadata = { originalName: file.name, mimeType, size: file.size };
      const upload = await createDocumentUploadUrl(caseId, metadata);
      setUploadStage("uploading");
      await uploadFileToStorage(upload.uploadUrl, file, mimeType, {
        onProgress: setUploadProgress,
      });
      setUploadStage("registering");
      const completed = await completeDocumentUpload(caseId, upload.uploadToken);
      if (input) input.value = "";
      await loadDocuments();
      notifyChange();

      const newId = completed?.document?.id;
      if (newId) {
        setUploadStage("processing");
        const processing = await processDocument(caseId, newId);
        if (processing?.status === "FAILED") {
          setDetails((prev) => ({
            ...prev,
            [newId]: {
              open: true,
              loading: false,
              error: "",
              status: "FAILED",
              processingError: processing.error || null,
            },
          }));
          setUploadNotice(`${file.name} was uploaded, but text extraction failed. Open the document for details.`);
        } else {
          await loadDetails(newId);
          setUploadNotice(`${file.name} was uploaded and processed.`);
        }
        await loadDocuments();
        notifyChange();
      } else {
        setUploadNotice(`${file.name} was uploaded.`);
      }
    } catch (err) {
      setUploadError(errorMessage(err, "Could not upload the document. Please try again."));
    } finally {
      setUploading(false);
      setUploadStage("preparing");
      setUploadProgress({ loaded: 0, total: 0 });
    }
  };

  const handleProcess = async (documentId) => {
    setBusyId(documentId);
    try {
      const result = await processDocument(caseId, documentId);
      if (result?.status === "FAILED") {
        setDetails((prev) => ({
          ...prev,
          [documentId]: {
            ...prev[documentId],
            open: true,
            loading: false,
            status: "FAILED",
            error: "",
            processingError: result.error || null,
          },
        }));
      } else {
        await loadDetails(documentId);
        setUploadError("");
        setUploadNotice("Text extraction completed.");
      }
      await loadDocuments();
      notifyChange();
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not process the document."),
        },
      }));
    } finally {
      setBusyId("");
    }
  };

  const handleRetry = async (documentId) => {
    setBusyId(documentId);
    try {
      await retryDocumentProcessing(caseId, documentId);
      await loadDetails(documentId);
      await loadDocuments();
      notifyChange();
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not retry processing."),
        },
      }));
    } finally {
      setBusyId("");
    }
  };

  const handleSummarize = async (documentId) => {
    setBusyId(documentId);
    try {
      await startSummaryProcessing(caseId, documentId);
      await loadDetails(documentId);
      setUploadError("");
      setUploadNotice("AI summary generated and added to the document.");
      notifyChange();
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not generate the AI summary."),
          errorCode: err instanceof ApiError ? err.code : "",
        },
      }));
    } finally {
      setBusyId("");
    }
  };

  const handleIndex = async (documentId) => {
    setBusyId(documentId);
    try {
      const result = await indexDocument(caseId, documentId);
      await loadDetails(documentId);
      await loadDocuments();
      setUploadError("");
      setUploadNotice(
        `Document indexed (${result.chunkCount} chunk${result.chunkCount === 1 ? "" : "s"}). It is now available for Ask and semantic search.`
      );
      notifyChange();
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not index the document."),
          errorCode: err instanceof ApiError ? err.code : "",
        },
      }));
    } finally {
      setBusyId("");
    }
  };

  const handleSharing = async (documentId, currentlyShared) => {
    setBusyId(documentId);
    try {
      const result = await updateDocumentSharing(caseId, documentId, !currentlyShared);
      await loadDetails(documentId);
      await loadDocuments();
      setUploadError("");
      setUploadNotice(
        result.sharedWithClient
          ? "Document shared — your client can now download it from their portal."
          : "Document is private again — your client can no longer access it."
      );
      notifyChange();
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not update document sharing."),
          errorCode: err instanceof ApiError ? err.code : "",
        },
      }));
    } finally {
      setBusyId("");
    }
  };

  const handleDownload = async (fileDocument) => {
    const documentId = fileDocument.id;
    setDownloadingId(documentId);
    setDownloadProgress({ stage: "preparing", loaded: 0, total: 0 });
    try {
      const result = await getDocumentDownloadUrl(caseId, documentId);
      setDownloadProgress({ stage: "downloading", loaded: 0, total: 0 });
      const blob = await downloadStoredFile(result.downloadUrl, {
        onProgress: ({ loaded, total }) => {
          setDownloadProgress({ stage: "downloading", loaded, total });
        },
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = objectUrl;
      link.download = fileDocument.originalName || "document";
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setDetails((prev) => ({
        ...prev,
        [documentId]: {
          ...prev[documentId],
          open: true,
          error: errorMessage(err, "Could not download the document."),
        },
      }));
    } finally {
      setDownloadingId("");
      setDownloadProgress({ stage: "preparing", loaded: 0, total: 0 });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteDocument(caseId, deleteTarget.id);
      setUploadError("");
      setUploadNotice(`${deleteTarget.originalName} was deleted.`);
      setDeleteTarget(null);
      await loadDocuments();
      notifyChange();
    } catch (err) {
      setDeleteError(errorMessage(err, "Could not delete the document."));
    } finally {
      setDeleting(false);
    }
  };

  const renderDetails = (document) => {
    const detail = details[document.id];
    if (!detail?.open) return null;
    const status = detail.status || document.status || "PENDING";
    const canSummarize = status === "COMPLETED" && Boolean(detail.extractedText?.trim());
    const indexStatus = detail.indexStatus || document.indexStatus || "NOT_INDEXED";
    const sharedWithClient = detail.sharedWithClient ?? document.sharedWithClient ?? false;
    const canIndex = canSummarize;
    const indexRequirement = status === "PROCESSING"
      ? "Indexing becomes available when text extraction finishes."
      : "Indexing becomes available after text extraction succeeds.";
    const summaryRequirement = status === "PROCESSING"
      ? "AI summaries will be available when text extraction finishes."
      : "AI summaries become available after text extraction succeeds.";
    const extractedTextEmpty = status === "PENDING"
      ? "Text extraction has not run yet."
      : status === "PROCESSING"
        ? "Text extraction is currently in progress."
        : status === "FAILED"
          ? "No extracted text is available because processing failed. Retry processing to try again."
          : "This document has no extracted text. PDFs need a text layer; TXT files are read directly.";
    const summaryEmpty = canSummarize
      ? "No AI summary yet. Use Generate AI summary when an interpretation would help your review."
      : status === "PROCESSING"
        ? "No summary is available while text extraction is in progress."
        : "No AI summary is available until text extraction succeeds.";
    const structuredEmpty = status === "PENDING"
      ? "Structured information will appear after text extraction."
      : status === "PROCESSING"
        ? "Structured information is being extracted from the document."
        : status === "FAILED"
          ? "No structured information is available because text extraction failed."
          : "No structured fields were detected in the extracted text.";

    return (
      <div className="document-detail" id={`document-details-${document.id}`}>
        {detail.loading ? (
          <div className="doc-detail-loading" role="status" aria-live="polite">
            <span className="sr-only">Loading document intelligence</span>
            <span className="skeleton skeleton-line skeleton-line-strong" aria-hidden="true" />
            <span className="skeleton skeleton-line" aria-hidden="true" />
            <span className="skeleton skeleton-line skeleton-line-short" aria-hidden="true" />
          </div>
        ) : null}

        {detail.error ? (
          <div className="inline-alert inline-alert-error" role="alert">
            <AlertTriangle aria-hidden="true" />
            <div>
              {detail.errorCode === "NOT_CONFIGURED" ? (
                <strong>AI summaries are not configured</strong>
              ) : null}
              <p>{detail.error}</p>
            </div>
            <button
              type="button"
              className="inline-alert-dismiss"
              onClick={() => clearDetailError(document.id)}
              aria-label="Dismiss error"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {detail.processingError ? (
          <div className="inline-alert inline-alert-error" role="alert">
            <AlertTriangle aria-hidden="true" />
            <div>
              <strong>Text extraction failed</strong>
              <p>
                {detail.processingError.code ? `${detail.processingError.code}: ` : ""}
                {detail.processingError.message}
              </p>
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => handleRetry(document.id)}
                disabled={busyId === document.id}
              >
                <RefreshCw aria-hidden="true" />
                {busyId === document.id ? "Retrying…" : "Retry processing"}
              </button>
            </div>
          </div>
        ) : null}

        {!detail.loading ? (
          <>
            <div className="document-detail-toolbar">
              <div className="document-detail-meta">
                <span className="badge badge-document">
                  <FileText aria-hidden="true" />
                  Extracted facts
                </span>
                {detail.failureCount > 0 ? (
                  <span className="muted-small">
                    {detail.failureCount} failed attempt{detail.failureCount === 1 ? "" : "s"}
                  </span>
                ) : null}
                <span className="badge badge-document">
                  Semantic index: {indexStatus.replaceAll("_", " ")}
                </span>
                {indexStatus === "FAILED" && detail.indexError?.code ? (
                  <span className="muted-small">Last indexing error: {detail.indexError.code}</span>
                ) : null}
              </div>
              <div className="row-actions">
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => handleIndex(document.id)}
                disabled={busyId === document.id || !canIndex}
                title={!canIndex ? indexRequirement : "Embed this document for Ask and semantic search"}
              >
                <Sparkles aria-hidden="true" />
                {busyId === document.id
                  ? "Indexing…"
                  : indexStatus === "INDEXED"
                    ? "Re-index document"
                    : "Index document"}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => handleSharing(document.id, sharedWithClient)}
                disabled={busyId === document.id}
                title={
                  sharedWithClient
                    ? "Your client can download this document from their portal. Click to revoke."
                    : "Share this document with your client via their portal."
                }
              >
                {sharedWithClient ? "Shared with client" : "Share with client"}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => handleSummarize(document.id)}
                disabled={busyId === document.id || !canSummarize}
                title={!canSummarize ? summaryRequirement : "Generate a summary from the extracted text"}
              >
                <Sparkles aria-hidden="true" />
                {busyId === document.id ? "Generating…" : "Generate AI summary"}
              </button>
              </div>
            </div>
            {!canSummarize && !detail.loading ? (
              <p className="muted-small summary-requirement">{summaryRequirement}</p>
            ) : null}

            <div className="doc-detail-grid">
              <section aria-label="Extracted text" className="document-detail-section">
                <div className="detail-section-heading">
                  <h3 className="detail-heading">Extracted text</h3>
                  <span className="badge badge-document">
                    <FileText aria-hidden="true" />
                    From document
                  </span>
                </div>
                <p className="muted-small">Read directly from the document. No interpretation applied.</p>
                {detail.extractedText ? (
                  <div className="extracted-text-wrap">
                    <pre
                      className={`extracted-text${expandedTextId === document.id ? " is-expanded" : ""}`}
                    >
                      {detail.extractedText}
                    </pre>
                    <button
                      type="button"
                      className="link-button extracted-text-toggle"
                      aria-expanded={expandedTextId === document.id}
                      onClick={() => setExpandedTextId((current) => (
                        current === document.id ? "" : document.id
                      ))}
                    >
                      {expandedTextId === document.id ? "Collapse extracted text" : "Expand extracted text"}
                    </button>
                  </div>
                ) : (
                  <p className="empty-note">{extractedTextEmpty}</p>
                )}
              </section>

              <section aria-label="AI summary" className="document-detail-section">
                <div className="detail-section-heading">
                  <h3 className="detail-heading">AI-generated summary</h3>
                  <span className="badge badge-ai">
                    <Sparkles aria-hidden="true" />
                    AI interpretation
                  </span>
                </div>
                <p className="muted-small">
                  AI interpretation. Verify against the document before relying on it.
                </p>
                {detail.aiSummary ? (
                  <div className="ai-summary-panel">
                    {detail.aiSummary.detailedSummary ? (
                      <p>{detail.aiSummary.detailedSummary}</p>
                    ) : null}
                    {!detail.aiSummary.detailedSummary && detail.aiSummary.shortSummary ? (
                      <p>{detail.aiSummary.shortSummary}</p>
                    ) : null}
                    {detail.aiSummary.importantFacts?.length > 0 ? (
                      <div>
                        <strong>Important facts</strong>
                        <ul>
                          {detail.aiSummary.importantFacts.map((fact, index) => (
                            <li key={index}>{fact}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {detail.aiSummary.importantDates?.length > 0 ? (
                      <p><strong>Dates:</strong> {detail.aiSummary.importantDates.join(", ")}</p>
                    ) : null}
                    {detail.aiSummary.partiesAndEntities?.length > 0 ? (
                      <p><strong>Parties:</strong> {detail.aiSummary.partiesAndEntities.join(", ")}</p>
                    ) : null}
                    {detail.aiSummary.keyObligationsOrEvents?.length > 0 ? (
                      <div>
                        <strong>Obligations and events</strong>
                        <ul>
                          {detail.aiSummary.keyObligationsOrEvents.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="empty-note">{summaryEmpty}</p>
                )}
              </section>
            </div>

            <section aria-label="Structured information" className="structured-section">
              <div className="intel-section-heading">
                <div>
                  <h3 className="detail-heading">Structured information</h3>
                  <p className="muted-small">
                    Values detected in the document text, each with its source excerpt and a heuristic confidence score.
                  </p>
                </div>
                <span className="count-badge">
                  {detail.structured?.extractedFields?.length || 0}
                </span>
              </div>
              {detail.structured?.extractedFields?.length > 0 ? (
                <ul className="structured-grid">
                  {detail.structured.extractedFields.map((field, index) => (
                    <li key={`${field.fieldName}-${index}`} className="structured-card">
                      <div className="structured-card-head">
                        <span className="structured-label">{formatFieldLabel(field.fieldName)}</span>
                        <span className={`confidence confidence-${confidenceTone(field.confidence)}`}>
                          {field.confidence}% confidence
                        </span>
                      </div>
                      <p className="structured-value">{field.value}</p>
                      {field.sourceExcerpt ? (
                        <blockquote className="source-excerpt">“{field.sourceExcerpt}”</blockquote>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-note">{structuredEmpty}</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    );
  };

  const uploadPercent = progressPercent(uploadProgress);
  const downloadPercent = progressPercent(downloadProgress);
  const uploadStageLabel = {
    preparing: "Preparing secure upload…",
    uploading: "Uploading document…",
    registering: "Verifying and adding the document…",
    processing: "Upload complete · extracting text…",
  }[uploadStage];

  return (
    <section className="panel documents-panel" aria-label="Case documents">
      <div className="profile-heading documents-heading">
        <div>
          <p className="eyebrow">Source material</p>
          <h2 className="section-title">Documents</h2>
          <p className="muted-small">
            {documents.length} {documents.length === 1 ? "file" : "files"} in this case
          </p>
        </div>
        <button type="button" className="btn btn-quiet" onClick={loadDocuments} disabled={listLoading}>
          <RefreshCw aria-hidden="true" />
          Refresh
        </button>
      </div>

      <form className="document-upload" onSubmit={handleUpload} aria-busy={uploading}>
        <div className="upload-zone">
          <span className="upload-icon" aria-hidden="true"><Upload /></span>
          <div className="upload-copy">
            <label htmlFor="document-file" className="upload-label">Upload a document</label>
            <p className="muted-small">
              PDF, DOC, DOCX, TXT, JPG, JPEG, or PNG. Maximum 10 MB. Text extraction
              supports PDF and TXT; other formats are stored without extracted text.
            </p>
          </div>
          <div className="upload-controls">
            <div className="field file-field">
              <input
                id="document-file"
                name="document-file"
                type="file"
                accept=".pdf,.doc,.docx,.txt,.jpg,.jpeg,.png"
                disabled={uploading}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              <Upload aria-hidden="true" />
              {uploading
                ? uploadStage === "processing"
                  ? "Extracting text…"
                  : uploadStage === "registering"
                    ? "Adding document…"
                    : uploadStage === "preparing"
                      ? "Preparing…"
                      : "Uploading…"
                : "Upload"}
            </button>
          </div>
        </div>
        {uploading ? (
          <div className="transfer-status upload-transfer-status">
            <div className="transfer-status-copy">
              <span role="status" aria-live="polite">{uploadStageLabel}</span>
              {uploadStage === "uploading" && uploadPercent !== null ? (
                <span>
                  {uploadPercent}% · {formatSize(uploadProgress.loaded)} of {formatSize(uploadProgress.total)}
                </span>
              ) : null}
            </div>
            <progress
              className="transfer-progress"
              aria-label="Document upload progress"
              max={uploadProgress.total || 1}
              value={uploadStage === "uploading" ? uploadProgress.loaded : undefined}
            />
          </div>
        ) : null}
      </form>

      {uploadError ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{uploadError}</p>
        </div>
      ) : null}

      {uploadNotice ? (
        <div className="inline-alert inline-alert-success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <p>{uploadNotice}</p>
          <button
            type="button"
            className="inline-alert-dismiss"
            onClick={() => setUploadNotice("")}
            aria-label="Dismiss notification"
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {listLoading && documents.length === 0 ? <DocumentListSkeleton rows={2} /> : null}
      {listLoading && documents.length > 0 ? (
        <p className="inline-refresh" role="status">Refreshing documents…</p>
      ) : null}

      {!listLoading && listError ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h3 className="section-title">Documents unavailable</h3>
            <p>{listError}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={loadDocuments}>
            Retry
          </button>
        </div>
      ) : null}

      {!listLoading && !listError && documents.length === 0 ? (
        <div className="empty-state compact-empty document-empty">
          <span className="empty-state-icon" aria-hidden="true"><FileText /></span>
          <h3>No documents yet</h3>
          <p>Upload the first file to begin building this case record.</p>
        </div>
      ) : null}

      {documents.length > 0 ? (
        <div className="document-list" aria-busy={listLoading}>
          {documents.map((document) => {
            const detail = details[document.id];
            const status = detail?.status || document.status || "PENDING";
            const isBusy = busyId === document.id;
            const open = Boolean(detail?.open);

            return (
              <article
                className={`document-item${open ? " is-open" : ""}${
                  targetDocumentId === document.id ? " is-targeted" : ""
                }`}
                id={`document-${document.id}`}
                key={document.id}
                tabIndex={-1}
              >
                <div className="document-row">
                  <span className="document-icon" aria-hidden="true"><FileText /></span>
                  <div className="document-identity">
                    <h3 className="document-name">{document.originalName}</h3>
                    <p className="document-meta">
                      <span>{fileTypeLabel(document)}</span>
                      <span>{formatSize(document.size)}</span>
                      <span>Added {formatDate(document.createdAt)}</span>
                    </p>
                    {status === "FAILED" && !open ? (
                      <p className="document-error-hint">Text extraction failed. Open details to review the error or retry.</p>
                    ) : null}
                    {status === "PROCESSING" ? (
                      <p className="document-error-hint">
                        If processing was interrupted, Retry to recover safely — a still-running attempt is left untouched.
                      </p>
                    ) : null}
                  </div>
                  <div className="document-status">
                    <StatusBadge status={status} />
                  </div>
                  <div className="document-actions">
                    {status === "FAILED" ? (
                      <button
                        type="button"
                        className="btn btn-quiet btn-small"
                        onClick={() => handleRetry(document.id)}
                        disabled={isBusy}
                      >
                        <RefreshCw aria-hidden="true" />
                        {isBusy ? "Retrying…" : "Retry"}
                      </button>
                    ) : status === "PENDING" ? (
                      <button
                        type="button"
                        className="btn btn-quiet btn-small"
                        onClick={() => handleProcess(document.id)}
                        disabled={isBusy}
                      >
                        {isBusy ? "Processing…" : "Extract text"}
                      </button>
                    ) : status === "PROCESSING" ? (
                      <button
                        type="button"
                        className="btn btn-quiet btn-small"
                        onClick={() => handleRetry(document.id)}
                        disabled={isBusy}
                        title="Retries only if the previous processing attempt was interrupted; a still-running attempt is left untouched"
                      >
                        <RefreshCw aria-hidden="true" />
                        {isBusy ? "Retrying…" : "Retry processing"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-quiet btn-small document-details-toggle"
                      aria-expanded={open}
                      aria-controls={`document-details-${document.id}`}
                      onClick={() => toggleDetails(document.id)}
                    >
                      {open ? "Hide details" : "Details"}
                      <ChevronDown aria-hidden="true" className={open ? "chevron-open" : ""} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => handleDownload(document)}
                      disabled={downloadingId === document.id}
                      aria-label={downloadingId === document.id
                        ? `${downloadProgress.stage === "preparing" ? "Preparing" : "Downloading"} ${document.originalName}`
                        : `Download ${document.originalName}`}
                      title={downloadingId === document.id ? "Download in progress…" : "Download"}
                    >
                      {downloadingId === document.id ? (
                        <RefreshCw className="spin" aria-hidden="true" />
                      ) : (
                        <Download aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      className="icon-button icon-button-danger"
                      onClick={() => {
                        setDeleteError("");
                        setDeleteTarget(document);
                      }}
                      aria-label={`Delete ${document.originalName}`}
                      title="Delete"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {downloadingId === document.id ? (
                  <div className="transfer-status document-transfer-status">
                    <div className="transfer-status-copy">
                      <span role="status" aria-live="polite">
                        {downloadProgress.stage === "preparing"
                          ? "Preparing secure download…"
                          : "Downloading document…"}
                      </span>
                      {downloadProgress.stage === "downloading" ? (
                        <span>
                          {downloadPercent !== null
                            ? `${downloadPercent}% · `
                            : ""}
                          {formatSize(downloadProgress.loaded)}
                          {downloadProgress.total
                            ? ` of ${formatSize(downloadProgress.total)}`
                            : " downloaded"}
                        </span>
                      ) : null}
                    </div>
                    <progress
                      className="transfer-progress"
                      aria-label={`Download progress for ${document.originalName}`}
                      max={downloadProgress.total || 1}
                      value={downloadProgress.total ? downloadProgress.loaded : undefined}
                    />
                  </div>
                ) : null}
                {renderDetails(document)}
              </article>
            );
          })}
        </div>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete ${deleteTarget.originalName}?`}
          description="This removes the stored file and its metadata. This action cannot be undone."
          pending={deleting}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </section>
  );
});

export default DocumentsSection;
