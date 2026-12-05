import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import "./AuthPage.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

export default function PasswordRecoveryPage({ reset }: { reset: boolean }) {
    const location = useLocation();

    // The email link ends in #token=... so the token stays out of server URL logs.
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    const validLink = token !== null && /^[a-f0-9]{64}$/.test(token);

    const [email, setEmail] = useState<string>(location.state?.email || "");
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;

        setError("");

        if (reset && password !== confirmation) {
            setError("The passwords must match.");
            return;
        }

        if (reset && new TextEncoder().encode(password).length > 72) {
            setError("Use a password of up to 72 bytes.");
            return;
        }

        setBusy(true);

        try {
            const endpoint = reset ? "/auth/reset-password" : "/auth/forgot-password";
            const payload = reset ? { token, password } : { email: email.trim() };

            const response = await fetch(`${API_URL}${endpoint}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(body?.error || "Please try again.");
            }

            setDone(true);

            if (reset) {
                setPassword("");
                setConfirmation("");
                window.history.replaceState(window.history.state, "", location.pathname);
            }
        } catch (cause) {
            if (cause instanceof TypeError) {
                setError("Cannot reach the server. Check your connection and try again.");
            } else {
                setError(cause instanceof Error ? cause.message : "Please try again.");
            }
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="remote-auth-page">
            <section className="remote-auth-card" aria-labelledby="recovery-heading">
                <div className="remote-auth-brand">
                    <span className="remote-auth-brand-mark" aria-hidden="true">R</span>
                    <div>
                        <span className="remote-auth-brand-name">REMOTE</span>
                        <span className="remote-auth-brand-caption">Property Management</span>
                    </div>
                </div>

                <h1 id="recovery-heading" className="remote-auth-heading">
                    {reset ? "Set a new password" : "Forgot password?"}
                </h1>

                {done ? (
                    <p className="remote-auth-notice" role="status">
                        {reset
                            ? "Password updated. Sign in with your new password."
                            : "If an account uses that email, a reset link will arrive shortly. Check your inbox and spam folder."}
                    </p>
                ) : reset && !validLink ? (
                    <p className="remote-auth-error" role="alert">
                        This link is incomplete. Request a new reset email.
                    </p>
                ) : (
                    <form
                        className="remote-auth-form"
                        onSubmit={handleSubmit}
                        aria-busy={busy}
                    >
                        {reset ? (
                            <>
                                <div className="remote-auth-field">
                                    <label className="remote-auth-label" htmlFor="new-password">
                                        New password
                                    </label>
                                    <input
                                        className="remote-auth-input"
                                        id="new-password"
                                        type="password"
                                        autoComplete="new-password"
                                        maxLength={72}
                                        value={password}
                                        onChange={event => setPassword(event.target.value)}
                                        disabled={busy}
                                        required
                                    />
                                </div>

                                <div className="remote-auth-field">
                                    <label className="remote-auth-label" htmlFor="confirm-password">
                                        Confirm new password
                                    </label>
                                    <input
                                        className="remote-auth-input"
                                        id="confirm-password"
                                        type="password"
                                        autoComplete="new-password"
                                        maxLength={72}
                                        value={confirmation}
                                        onChange={event => setConfirmation(event.target.value)}
                                        disabled={busy}
                                        required
                                    />
                                </div>
                            </>
                        ) : (
                            <>
                                <p className="remote-auth-intro">
                                    Enter your account email to receive a password reset link.
                                </p>
                                <div className="remote-auth-field">
                                    <label className="remote-auth-label" htmlFor="recovery-email">
                                        Email address
                                    </label>
                                    <input
                                        className="remote-auth-input"
                                        id="recovery-email"
                                        type="email"
                                        autoComplete="email"
                                        autoCapitalize="none"
                                        maxLength={254}
                                        value={email}
                                        onChange={event => setEmail(event.target.value)}
                                        disabled={busy}
                                        required
                                    />
                                </div>
                            </>
                        )}

                        {error && <p className="remote-auth-error" role="alert">{error}</p>}

                        <button className="remote-auth-submit" type="submit" disabled={busy}>
                            {busy ? "Please wait…" : reset ? "Save new password" : "Send reset link"}
                        </button>
                    </form>
                )}

                {reset && !done && (!validLink || error) && (
                    <p>
                        <Link className="remote-auth-link" to="/forgot-password">
                            Request a new reset link
                        </Link>
                    </p>
                )}

                <p className="remote-auth-switch">
                    <a className="remote-auth-link" href="/login">Back to sign in</a>
                </p>
            </section>
        </div>
    );
}