import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, FileText, MessageCircleQuestion, Send, Sparkles } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { askCase, getAskHistory } from "../askApi.js";

function SourceButton({ source, onSourceClick }) {
  return (
    <li className="ask-source">
      <a
        className="source-link"
        href={`#document-${source.documentId}`}
        onClick={(event) => onSourceClick?.(event, source.documentId)}
      >
        <FileText aria-hidden="true" />
        {source.documentName}
        {source.page ? ` · page ${source.page}` : ""}
      </a>
      {source.snippet ? (
        <blockquote className="source-excerpt ask-source-excerpt">“{source.snippet}”</blockquote>
      ) : null}
    </li>
  );
}

export default function AskCasePanel({ caseId, onSourceClick, refreshKey = 0 }) {
  const [messages, setMessages] = useState([]);
  const [hasIndexedDocuments, setHasIndexedDocuments] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const messagesRef = useRef(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await getAskHistory(caseId);
      setMessages(result.messages || []);
      setHasIndexedDocuments(Boolean(result.hasIndexedDocuments));
    } catch (err) {
      setHistoryError(
        err instanceof ApiError ? err.message : "Could not load the conversation history."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(loadHistory, 0);
    return () => clearTimeout(timer);
  }, [loadHistory]);

  // Reload when documents change (e.g. a document was just indexed) so the
  // indexed-documents state and history stay current without a page reload.
  useEffect(() => {
    if (refreshKey === 0) return undefined;
    const timer = setTimeout(loadHistory, 0);
    return () => clearTimeout(timer);
  }, [refreshKey, loadHistory]);

  useEffect(() => {
    const node = messagesRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, asking]);

  async function submit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;
    setAsking(true);
    setAskError("");
    try {
      await askCase(caseId, trimmed);
      setQuestion("");
      await loadHistory();
    } catch (err) {
      if (err instanceof ApiError && err.code === "NO_INDEXED_DOCUMENTS") {
        setHasIndexedDocuments(false);
      }
      setAskError(
        err instanceof ApiError ? err.message : "The answer request failed. Please try again."
      );
    } finally {
      setAsking(false);
    }
  }

  const noIndexed = hasIndexedDocuments === false;

  return (
    <section className="panel ask-panel" aria-label="Ask this case">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Grounded answers</p>
          <h2 className="section-title">Ask this case</h2>
          <p className="muted-small">
            Answers are generated only from this case&apos;s indexed documents, with citations.
            They summarize the documents — they are not legal advice.
          </p>
        </div>
        <span className="badge badge-ai">
          <Sparkles aria-hidden="true" />
          AI answers
        </span>
      </div>

      {historyLoading ? (
        <p className="muted-small" role="status">Loading conversation…</p>
      ) : null}

      {historyError ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h3 className="section-title">History unavailable</h3>
            <p>{historyError}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={loadHistory}>
            Retry
          </button>
        </div>
      ) : null}

      {!historyLoading && !historyError && messages.length === 0 ? (
        <div className="empty-state compact-empty">
          <span className="empty-state-icon" aria-hidden="true"><MessageCircleQuestion /></span>
          <h3>{noIndexed ? "No indexed documents yet" : "No questions yet"}</h3>
          <p>
            {noIndexed
              ? "Process and index a document in this case first. Indexed documents become searchable evidence for answers."
              : "Ask a question about the indexed documents in this case."}
          </p>
        </div>
      ) : null}

      {messages.length > 0 ? (
        <div className="ask-messages" ref={messagesRef} aria-label="Conversation">
          {messages.map((message) => (
            <article
              key={message.id}
              className={`ask-message ask-message-${message.role.toLowerCase()}`}
            >
              <p className="ask-role">{message.role === "USER" ? "You" : "Answer"}</p>
              <p className="ask-content">{message.content}</p>
              {message.role === "ASSISTANT" && message.sources?.length > 0 ? (
                <ul className="ask-sources">
                  {message.sources.map((source) => (
                    <SourceButton
                      key={source.chunkId}
                      source={source}
                      onSourceClick={onSourceClick}
                    />
                  ))}
                </ul>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}

      {asking ? (
        <p className="muted-small" role="status" aria-live="polite">
          Searching this case&apos;s documents and drafting a grounded answer…
        </p>
      ) : null}

      {askError ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{askError}</p>
        </div>
      ) : null}

      <form className="ask-form" onSubmit={submit}>
        <div className="field ask-field">
          <label htmlFor="ask-question">Question</label>
          <textarea
            id="ask-question"
            value={question}
            maxLength={2000}
            rows={3}
            placeholder={
              noIndexed
                ? "Index a document first, then ask about it."
                : "e.g. When is the filing deadline in this case?"
            }
            onChange={(event) => setQuestion(event.target.value)}
            disabled={asking || noIndexed}
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={asking || noIndexed || question.trim().length < 3}
        >
          <Send aria-hidden="true" />
          {asking ? "Asking…" : "Ask"}
        </button>
      </form>
    </section>
  );
}
