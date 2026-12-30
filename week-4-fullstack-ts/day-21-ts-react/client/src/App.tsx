import { useContext } from "react";
import AuthContext from "./context/AuthContext";
import ProtectedRoute from "./context/ProtectedRoute";
import LoginPage from "./pages/LoginPage";
import PasswordRecoveryPage from "./pages/passwordRecoveryPage";
import RegisterPage from "./pages/RegisterPage";
import ArrearsPage from "./pages/ArrearsPage";
import PaymentsPage from "./pages/PaymentsPage";
import ArchivedRentersPage from "./pages/ArchivedRenters";
import MaintenancePage from "./pages/MaintenancePage";
import SettingsPage from "./pages/SettingsPage";
import CompanyDashboardPage from "./pages/CompanyDashboardPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";
import PrivacyPolicyPage from "./pages/PrivacyPolicyPage";
import TermsOfServicePage from "./pages/TermsOfServicePage";
import LandingPage from "./pages/LandingPage";

import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import DashboardPage from "./pages/DashboardPage";
import PropertiesPage from "./pages/PropertiesPage";
import PropertyPage from "./pages/PropertyPage";
import RentersPage from "./pages/RentersPage";
import InvitationsPage from "./pages/InvitationsPage";
import AcceptInvitationPage from "./pages/AcceptInvitationPage";
import MembersPage from "./pages/MembersPage";

import Sidebar from "./components/Sidebar";

function HomeRoute() {
    const auth = useContext(AuthContext);
    if (!auth) throw new Error("AuthProvider missing");

    const { user, loading } = auth;

    if (loading) {
        return (
            <div className="remote-startup" role="status">
                <span className="remote-startup-mark" aria-hidden="true">R</span>
                <span>Opening REMOTE...</span>
            </div>
        );
    }

    if (!user) {
        return <LandingPage />;
    }

    if (user.workspaceType === "COMPANY") {
        return <Navigate to="/company" replace />;
    }

    return <DashboardPage />;
}

function App() {
    const { pathname } = useLocation();
    const isAuthPage = [
        "/login",
        "/register",
        "/verify-email",
        "/forgot-password",
        "/reset-password",
        "/privacy",
        "/terms"
    ].includes(pathname);

    const auth = useContext(AuthContext);
    if (!auth) throw new Error("AuthProvider missing");
    const { user, loading } = auth;

    const isLandingPage = pathname === "/" && !user && !loading;

    return (
        <>
            {user && !isAuthPage && <Sidebar />}

            <main
                className={
                    isLandingPage
                        ? "main-content main-content--landing"
                        : isAuthPage
                            ? "main-content main-content--auth"
                            : "main-content"
                }
            >
                <Routes>
                    <Route path="/" element={<HomeRoute />} />
                    <Route
                        path="/company"
                        element={
                            <ProtectedRoute requiredWorkspaceType="COMPANY">
                                <CompanyDashboardPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/properties"
                        element={
                            <ProtectedRoute>
                                <PropertiesPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/properties/:id"
                        element={
                            <ProtectedRoute>
                                <PropertyPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/renters"
                        element={
                            <ProtectedRoute>
                                <RentersPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/renters/archived"
                        element={
                            <ProtectedRoute>
                                <ArchivedRentersPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/payments"
                        element={
                            <ProtectedRoute>
                                <PaymentsPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/arrears"
                        element={
                            <ProtectedRoute>
                                <ArrearsPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/invitations"
                        element={
                            <ProtectedRoute>
                                <InvitationsPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/accept-invitation"
                        element={<AcceptInvitationPage />}
                    />
                    <Route
                        path="/maintenance"
                        element={
                            <ProtectedRoute>
                                <MaintenancePage />
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/register" element={<RegisterPage />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route
                        path="/forgot-password"
                        element={<PasswordRecoveryPage key="request" reset={false} />}
                    />
                    <Route
                        path="/reset-password"
                        element={<PasswordRecoveryPage key="reset" reset />}
                    />
                    <Route
                        path="/members"
                        element={
                            <ProtectedRoute requiredWorkspaceType="COMPANY">
                                <MembersPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/verify-email" element={<VerifyEmailPage />} />
                    <Route
                        path="/settings"
                        element={
                            <ProtectedRoute>
                                <SettingsPage />
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/privacy" element={<PrivacyPolicyPage />} />
                    <Route path="/terms" element={<TermsOfServicePage />} />
                    <Route path="*" element={<p>Page not found</p>} />
                </Routes>
            </main>
        </>
    );
}

export default App;