import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  FileText,
  Gavel,
} from "./icons.jsx";

const KIND_META = {
  HEARING: { icon: Gavel, label: "Hearing" },
  TASK: { icon: ClipboardList, label: "Task" },
  DOCUMENT_REQUEST: { icon: FileText, label: "Document request" },
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatLongDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

// Activity calendar shared by the lawyer dashboard and the client portal.
// Days with hearings / tasks / pending document requests carry a light tint
// and kind dots; selecting a day lists that day's activities as single-line
// reminders. `caseLink(caseId)` optionally turns a reminder into a link.
export default function ActivityCalendar({ events = [], caseLink = null, stacked = false }) {
  const [today] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedKey, setSelectedKey] = useState(() => dayKey(today));

  const eventsByDay = useMemo(() => {
    const map = new Map();
    for (const event of events) {
      const date = new Date(event.date);
      if (Number.isNaN(date.getTime())) continue;
      const key = dayKey(date);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(event);
    }
    return map;
  }, [events]);

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const todayKey = dayKey(today);
  const selectedEvents = eventsByDay.get(selectedKey) || [];
  const kindsPresent = [...new Set(events.map((e) => e.kind).filter((k) => KIND_META[k]))];

  function moveMonth(delta) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function goToday() {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedKey(todayKey);
  }

  function reminderLine(event) {
    const meta = KIND_META[event.kind] || KIND_META.TASK;
    const Icon = meta.icon;
    const time = event.kind === "HEARING" ? formatTime(event.date) : "";
    const text = [
      time,
      `${meta.label} — ${event.title}`,
      event.court || null,
      event.caseTitle || null,
      event.status ? event.status.replaceAll("_", " ") : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const inner = (
      <>
        <Icon aria-hidden="true" />
        <span className="activity-reminder-text">{text}</span>
      </>
    );

    return event.caseId && caseLink ? (
      <Link to={caseLink(event.caseId)} className="activity-reminder-line" title={text}>
        {inner}
      </Link>
    ) : (
      <span className="activity-reminder-line" title={text}>
        {inner}
      </span>
    );
  }

  return (
    <section className="panel activity-calendar-panel" aria-label="Activity calendar">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Calendar</p>
          <h2 className="section-title">Activity calendar</h2>
          <p className="muted-small">
            Days with hearings, tasks, or document requests are tinted. Select a date to see its reminders.
          </p>
        </div>
        <button type="button" className="btn btn-quiet btn-small" onClick={goToday}>
          <CalendarDays aria-hidden="true" />
          Today
        </button>
      </div>

      <div className={`activity-calendar-layout${stacked ? " is-stacked" : ""}`}>
        <div>
          <div className="activity-month-head">
            <button
              type="button"
              className="icon-button"
              onClick={() => moveMonth(-1)}
              aria-label="Previous month"
            >
              <ArrowLeft aria-hidden="true" />
            </button>
            <strong>{monthLabel}</strong>
            <button
              type="button"
              className="icon-button"
              onClick={() => moveMonth(1)}
              aria-label="Next month"
            >
              <ArrowRight aria-hidden="true" />
            </button>
          </div>

          <div className="activity-grid" role="grid" aria-label={monthLabel}>
            {WEEKDAYS.map((day) => (
              <span key={day} className="activity-weekday" aria-hidden="true">
                {day}
              </span>
            ))}
            {Array.from({ length: firstWeekday }).map((_, index) => (
              <span key={`blank-${index}`} className="activity-day-spacer" aria-hidden="true" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, index) => {
              const day = index + 1;
              const key = dayKey(new Date(viewYear, viewMonth, day));
              const dayEvents = eventsByDay.get(key) || [];
              const classes = [
                "activity-day",
                dayEvents.length > 0 ? "is-marked" : "",
                key === todayKey ? "is-today" : "",
                key === selectedKey ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <button
                  key={key}
                  type="button"
                  className={classes}
                  onClick={() => setSelectedKey(key)}
                  aria-pressed={key === selectedKey}
                  aria-label={`${formatLongDate(key)}${dayEvents.length ? ` — ${dayEvents.length} activit${dayEvents.length === 1 ? "y" : "ies"}` : ""}`}
                >
                  <span className="activity-day-number">{day}</span>
                  {dayEvents.length > 0 ? (
                    <span className="activity-dots" aria-hidden="true">
                      {dayEvents.slice(0, 3).map((event, dotIndex) => (
                        <span
                          key={`${event.kind}-${event.id}-${dotIndex}`}
                          className={`activity-dot is-${event.kind.toLowerCase()}`}
                        />
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {kindsPresent.length > 0 ? (
            <ul className="activity-legend" aria-label="Calendar legend">
              {kindsPresent.map((kind) => {
                const Meta = KIND_META[kind];
                return (
                  <li key={kind}>
                    <span className={`activity-dot is-${kind.toLowerCase()}`} aria-hidden="true" />
                    {Meta.label}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <div className="activity-day-panel" aria-live="polite">
          <h3 className="section-title">{formatLongDate(selectedKey)}</h3>
          {selectedEvents.length === 0 ? (
            <p className="muted-small">No activities on this date.</p>
          ) : (
            <ul className="activity-reminders">
              {selectedEvents.map((event) => (
                <li key={`${event.kind}-${event.id}`}>{reminderLine(event)}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
