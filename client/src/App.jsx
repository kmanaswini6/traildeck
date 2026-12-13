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
import DocumentSearchPage from "./pages/DocumentSearchPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import "./index.css";

function LawyerRoute() {
  const { user } = useAuth();
  return user?.role === "LAWYER" ? <Outlet /> : <Navigate to="/" replace />;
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
          <Route element={<ProtectedRoute />}>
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
                <Route path="/cases/:id/edit" element={<CaseForm />} />
                <Route path="/documents" element={<DocumentSearchPage />} />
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
