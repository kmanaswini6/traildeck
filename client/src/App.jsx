import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider, LoginPage, ProtectedRoute, useAuth } from "./auth.jsx";
import AppLayout from "./components/AppLayout.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ClientsPage from "./pages/ClientsPage.jsx";
import ClientForm from "./pages/ClientForm.jsx";
import ClientProfile from "./pages/ClientProfile.jsx";
import CasesPage from "./pages/CasesPage.jsx";
import CaseForm from "./pages/CaseForm.jsx";
import CaseProfile from "./pages/CaseProfile.jsx";
import ReportPage from "./pages/ReportPage.jsx";
import AcceptInvitePage from "./pages/AcceptInvitePage.jsx";
import { PrivacyPage, TermsPage } from "./pages/PolicyPage.jsx";
import PortalCasesPage from "./pages/PortalCasesPage.jsx";
import TasksPage from "./pages/TasksPage.jsx";
import PortalCasePage from "./pages/PortalCasePage.jsx";
import PortalDashboardPage from "./pages/PortalDashboardPage.jsx";
import PortalDocumentsPage from "./pages/PortalDocumentsPage.jsx";
import PortalHearingsPage from "./pages/PortalHearingsPage.jsx";
import PortalLayout from "./components/PortalLayout.jsx";
import DocumentSearchPage from "./pages/DocumentSearchPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import "./index.css";

function LawyerRoute() {
  const { user } = useAuth();
  return user?.role === "LAWYER" ? <Outlet /> : <Navigate to="/" replace />;
}

function ClientRoute() {
  const { user } = useAuth();
  return user?.role === "CLIENT" ? <Outlet /> : <Navigate to="/" replace />;
}

function PublicLandingRoute() {
  const { user } = useAuth();
  return user ? <Navigate to="/" replace /> : <LandingPage />;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/welcome" element={<PublicLandingRoute />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/accept-invite" element={<AcceptInvitePage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<PortalLayout />}>
              <Route element={<ClientRoute />}>
                <Route path="/portal" element={<PortalDashboardPage />} />
                <Route path="/portal/cases" element={<PortalCasesPage />} />
                <Route path="/portal/cases/:caseId" element={<PortalCasePage />} />
                <Route path="/portal/documents" element={<PortalDocumentsPage />} />
                <Route path="/portal/hearings" element={<PortalHearingsPage />} />
              </Route>
            </Route>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route element={<LawyerRoute />}>
                <Route path="/clients" element={<ClientsPage />} />
                <Route path="/clients/new" element={<ClientForm />} />
                <Route path="/clients/:id" element={<ClientProfile />} />
                <Route path="/clients/:id/edit" element={<ClientForm />} />
                <Route path="/cases" element={<CasesPage />} />
                <Route path="/cases/new" element={<CaseForm />} />
                <Route path="/cases/:id" element={<CaseProfile />} />
                <Route path="/cases/:id/report" element={<ReportPage />} />
                <Route path="/cases/:id/edit" element={<CaseForm />} />
                <Route path="/documents" element={<DocumentSearchPage />} />
                <Route path="/tasks" element={<TasksPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
