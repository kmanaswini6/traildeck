import TasksSection from "../components/TasksSection.jsx";

export default function TasksPage() {
  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Work queue</p>
          <h1 className="page-title">Tasks & deadlines</h1>
          <p className="page-subtitle">
            Everything due across your cases — overdue work first, then by due date.
            Reminders are in-app: overdue and due-today tasks surface here and on your dashboard.
          </p>
        </div>
      </header>
      <TasksSection />
    </main>
  );
}
