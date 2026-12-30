import {
    useContext,
    useEffect,
    useRef,
    useState,
    type FormEvent
} from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
    ArrowLeft,
    Building2,
    ChevronRight,
    Eye,
    EyeOff,
    Mail
} from "lucide-react";
import AuthContext, {
    type AuthUser,
    type WorkspaceType
} from "../context/AuthContext";
import LandingPage from "./LandingPage";
import "./GlassAuth.css";

const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:3000";

type Mode = "login" | "register";

function isAuthUser(value: unknown): value is AuthUser {
    if (typeof value !== "object" || value === null) {
        return false;
    }

    const candidate = value as Record<string, unknown>;

    return (
        typeof candidate.id === "number" &&
        typeof candidate.email === "string" &&
        typeof candidate.organizationId === "number" &&
        typeof candidate.organizationName === "string" &&
        (
            candidate.workspaceType === "PERSONAL" ||
            candidate.workspaceType === "COMPANY"
        ) &&
        (
            candidate.role === "OWNER" ||
            candidate.role === "PROPERTY_MANAGER" ||
            candidate.role === "STAFF"
        )
    );
}

function getApiError(value: unknown) {
    if (
        typeof value === "object" &&
        value !== null &&
        "error" in value &&
        typeof value.error === "string"
    ) {
        return value.error;
    }

    return null;
}

function AuthPage({
    initialMode = "login"
}: {
    initialMode?: Mode;
}) {
    const auth = useContext(AuthContext);
    const navigate = useNavigate();
    const location = useLocation();
    const backdropRef = useRef<HTMLDivElement>(null);

    const requestedPath = (
        location.state as { from?: unknown } | null
    )?.from;

    const redirectTo =
        typeof requestedPath === "string" &&
        requestedPath.startsWith("/") &&
        !requestedPath.startsWith("//")
            ? requestedPath
            : null;

    const [mode, setMode] = useState<Mode>(initialMode);
    const [workspaceType, setWorkspaceType] =
        useState<WorkspaceType>("PERSONAL");
    const [companyName, setCompanyName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [agreedToTerms, setAgreedToTerms] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Keep the blurred landing page non-interactive for keyboard/screen-reader users
    useEffect(() => {
        backdropRef.current?.setAttribute("inert", "");
    }, []);

    if (!auth) {
        throw new Error("AuthProvider missing");
    }

    const { user, setUser, loading } = auth;
    const isRegister = mode === "register";
    const isCompany = workspaceType === "COMPANY";

    function selectWorkspaceType(nextType: WorkspaceType) {
        if (busy) {
            return;
        }

        setWorkspaceType(nextType);
        setError("");
        setNotice("");

        if (nextType === "PERSONAL") {
            setCompanyName("");
        }
    }

    function switchMode() {
        if (busy) {
            return;
        }

        setMode(isRegister ? "login" : "register");
        setPassword("");
        setShowPassword(false);
        setAgreedToTerms(false);
        setError("");
        setNotice("");
    }

    async function postAuth(path: string) {
        const payload: Record<string, string> = {
            email: email.trim(),
            password: password,
            workspaceType: workspaceType
        };

        if (
            path === "/auth/register" &&
            workspaceType === "COMPANY"
        ) {
            payload.companyName = companyName.trim();
        }

        const response = await fetch(`${API_URL}${path}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify(payload)
        });

        const result: unknown = await response
            .json()
            .catch(() => null);

        if (
            response.status === 403 &&
            typeof result === "object" &&
            result !== null &&
            "code" in result &&
            result.code === "EMAIL_NOT_VERIFIED"
        ) {
            navigate(
                `/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`,
                {
                    replace: true,
                    state: { from: redirectTo }
                }
            );
            return;
        }

        if (!response.ok) {
            throw new Error(
                getApiError(result) ??
                `Request failed (${response.status}). Please try again.`
            );
        }

        return result;
    }

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (busy || loading) {
            return;
        }

        if (isRegister && isCompany && !companyName.trim()) {
            setError("Enter your company name.");
            return;
        }

        if (isRegister && !agreedToTerms) {
            setError("Please agree to the Terms of Service and Privacy Policy.");
            return;
        }

        setBusy(true);
        setError("");
        setNotice("");

        try {
            if (isRegister) {
                const registration = await postAuth("/auth/register");
                const deliveryFailed =
                    typeof registration === "object" &&
                    registration !== null &&
                    "emailSent" in registration &&
                    registration.emailSent === false;

                const verificationEmail = email.trim().toLowerCase();

                navigate(
                    `/verify-email?email=${encodeURIComponent(verificationEmail)}`,
                    {
                        replace: true,
                        state: {
                            deliveryFailed,
                            from: redirectTo
                        }
                    }
                );

                return;
            }

            const result = await postAuth("/auth/login");
            if (result === undefined) return;

            if (
                typeof result !== "object" ||
                result === null ||
                !("user" in result) ||
                !isAuthUser(result.user)
            ) {
                throw new Error(
                    "Could not confirm your sign-in. Please try again."
                );
            }

            setUser(result.user);

            navigate(
                redirectTo ??
                    (result.user.workspaceType === "COMPANY"
                        ? "/company"
                        : "/"),
                { replace: true }
            );
        } catch (error: unknown) {
            setError(
                error instanceof TypeError
                    ? "Cannot reach the server. Check your connection and try again."
                    : error instanceof Error
                        ? error.message
                        : "Something went wrong. Please try again."
            );
        } finally {
            setBusy(false);
        }
    }

    if (!loading && user) {
        return (
            <Navigate
                to={
                    redirectTo ??
                    (user.workspaceType === "COMPANY"
                        ? "/company"
                        : "/")
                }
                replace
            />
        );
    }

    return (
        <div className="glass-auth-page">
            {/* Blurred Landing Page background */}
            <div
                ref={backdropRef}
                className="glass-auth-backdrop"
                aria-hidden="true"
            >
                <div className="glass-auth-backdrop-inner">
                    <LandingPage />
                </div>
            </div>

            {/* Dark atmospheric tint over blurred landing page */}
            <div className="glass-auth-scrim" aria-hidden="true" />

            {/* Foreground split layout */}
            <div className="glass-auth-shell">
                {/* Left callout panel */}
                <aside className="glass-auth-left">
                    <Link to="/" className="glass-auth-back">
                        <ArrowLeft size={16} aria-hidden="true" />
                        <span>Back to REMOTE</span>
                    </Link>

                    <div className="glass-auth-left-copy">
                        <h1>
                            {isRegister
                                ? "Already Have An Account?"
                                : "Don't Have An Account?"}
                        </h1>
                        <p>
                            {isRegister
                                ? "Sign in to pick up where you left off. Track properties, monthly rent bills, arrears, and receipts in one place."
                                : "Register to access all the features of REMOTE. Manage your rentals in one place. It's free!"}
                        </p>
                    </div>
                </aside>

                {/* Right frosted-glass form panel */}
                <section
                    className="glass-auth-panel"
                    aria-labelledby="glass-auth-heading"
                >
                    <div className="glass-auth-panel-inner">
                        <h2 id="glass-auth-heading" className="glass-auth-title">
                            {isRegister ? "Sign Up" : "Sign In"}
                        </h2>

                        <form
                            className="glass-auth-form"
                            onSubmit={handleSubmit}
                            aria-busy={busy}
                        >
                            {/* Minimal Personal / Company selector */}
                            <div
                                className="glass-auth-workspace"
                                role="group"
                                aria-label="Workspace type"
                            >
                                <button
                                    type="button"
                                    className={
                                        workspaceType === "PERSONAL"
                                            ? "glass-auth-ws-btn active"
                                            : "glass-auth-ws-btn"
                                    }
                                    aria-pressed={workspaceType === "PERSONAL"}
                                    onClick={() => selectWorkspaceType("PERSONAL")}
                                    disabled={busy}
                                >
                                    Personal
                                </button>
                                <button
                                    type="button"
                                    className={
                                        workspaceType === "COMPANY"
                                            ? "glass-auth-ws-btn active"
                                            : "glass-auth-ws-btn"
                                    }
                                    aria-pressed={workspaceType === "COMPANY"}
                                    onClick={() => selectWorkspaceType("COMPANY")}
                                    disabled={busy}
                                >
                                    Company
                                </button>
                            </div>

                            {/* Email underline field */}
                            <div className="glass-auth-field">
                                <label className="glass-auth-sr-only" htmlFor="auth-email">
                                    Email
                                </label>
                                <input
                                    className="glass-auth-input"
                                    id="auth-email"
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    placeholder="Email"
                                    value={email}
                                    onChange={(event) => setEmail(event.target.value)}
                                    disabled={busy}
                                    maxLength={254}
                                    required
                                />
                                <span className="glass-auth-icon" aria-hidden="true">
                                    <Mail size={18} />
                                </span>
                            </div>

                            {/* Company name underline field (Register + Company) */}
                            {isRegister && isCompany && (
                                <div className="glass-auth-field">
                                    <label
                                        className="glass-auth-sr-only"
                                        htmlFor="auth-company-name"
                                    >
                                        Company name
                                    </label>
                                    <input
                                        className="glass-auth-input"
                                        id="auth-company-name"
                                        name="companyName"
                                        type="text"
                                        autoComplete="organization"
                                        placeholder="Company name"
                                        value={companyName}
                                        onChange={(event) =>
                                            setCompanyName(event.target.value)
                                        }
                                        disabled={busy}
                                        maxLength={120}
                                        required
                                    />
                                    <span className="glass-auth-icon" aria-hidden="true">
                                        <Building2 size={18} />
                                    </span>
                                </div>
                            )}

                            {/* Password underline field */}
                            <div className="glass-auth-field">
                                <label className="glass-auth-sr-only" htmlFor="auth-password">
                                    Password
                                </label>
                                <input
                                    className="glass-auth-input"
                                    id="auth-password"
                                    name="password"
                                    type={showPassword ? "text" : "password"}
                                    autoComplete={
                                        isRegister
                                            ? "new-password"
                                            : "current-password"
                                    }
                                    placeholder="Password"
                                    value={password}
                                    onChange={(event) =>
                                        setPassword(event.target.value)
                                    }
                                    disabled={busy}
                                    maxLength={72}
                                    required
                                />
                                <button
                                    className="glass-auth-icon glass-auth-icon-btn"
                                    type="button"
                                    aria-label={
                                        showPassword ? "Hide password" : "Show password"
                                    }
                                    aria-controls="auth-password"
                                    aria-pressed={showPassword}
                                    onClick={() => setShowPassword(!showPassword)}
                                    disabled={busy || loading}
                                >
                                    {showPassword ? (
                                        <EyeOff size={18} />
                                    ) : (
                                        <Eye size={18} />
                                    )}
                                </button>
                            </div>

                            {/* Terms checkbox (Sign Up) OR Forgot password (Sign In) */}
                            {isRegister ? (
                                <label className="glass-auth-consent">
                                    <input
                                        type="checkbox"
                                        checked={agreedToTerms}
                                        onChange={(event) =>
                                            setAgreedToTerms(event.target.checked)
                                        }
                                        disabled={busy}
                                    />
                                    <span>
                                        I agree to{" "}
                                        <Link to="/terms" target="_blank" rel="noreferrer">
                                            Terms
                                        </Link>{" "}
                                        and{" "}
                                        <Link to="/privacy" target="_blank" rel="noreferrer">
                                            Privacy Policy
                                        </Link>
                                    </span>
                                </label>
                            ) : (
                                <Link
                                    className="glass-auth-forgot"
                                    to="/forgot-password"
                                    state={{ email }}
                                >
                                    Forgot password?
                                </Link>
                            )}

                            {notice && (
                                <p className="glass-auth-notice" role="status">
                                    {notice}
                                </p>
                            )}

                            {error && (
                                <p className="glass-auth-error" role="alert">
                                    {error}
                                </p>
                            )}

                            {/* Bottom row matching reference image */}
                            <div className="glass-auth-actions">
                                <button
                                    className="glass-auth-submit"
                                    type="submit"
                                    disabled={busy}
                                >
                                    <span>
                                        {busy
                                            ? isRegister
                                                ? "Creating…"
                                                : "Signing in…"
                                            : isRegister
                                                ? "Sign Up"
                                                : "Sign In"}
                                    </span>
                                    <ChevronRight size={16} aria-hidden="true" />
                                </button>

                                <button
                                    className="glass-auth-switch-link"
                                    type="button"
                                    onClick={switchMode}
                                    disabled={busy}
                                >
                                    {isRegister
                                        ? "Have An Account?"
                                        : "Don't Have An Account?"}
                                </button>
                            </div>
                        </form>
                    </div>
                </section>
            </div>
        </div>
    );
}

export default AuthPage;