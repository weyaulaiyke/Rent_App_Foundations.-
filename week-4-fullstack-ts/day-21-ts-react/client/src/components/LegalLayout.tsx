import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import "./LegalLayout.css";

// TODO: replace with the address people should write to about privacy and
// account questions. It appears on both legal pages.
export const CONTACT_EMAIL = "REPLACE_ME@example.com";

// Update this whenever either document changes.
export const LAST_UPDATED = "December 14, 2026";

export default function LegalLayout({
    title,
    children
}: {
    title: string;
    children: ReactNode;
}) {
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [title]);

    return (
        <div className="remote-auth-page">
            <article
                className="remote-auth-card remote-legal-card"
                aria-labelledby="legal-heading"
            >
                <div className="remote-auth-brand">
                    <span className="remote-auth-brand-mark" aria-hidden="true">R</span>
                    <div>
                        <span className="remote-auth-brand-name">REMOTE</span>
                        <span className="remote-auth-brand-caption">Property Management</span>
                    </div>
                </div>

                <h1 id="legal-heading" className="remote-auth-heading">{title}</h1>
                <p className="remote-legal-meta">Last updated {LAST_UPDATED}</p>

                <div className="remote-legal-body">{children}</div>

                <nav className="remote-legal-links" aria-label="Legal pages">
                    <Link className="remote-auth-link" to="/privacy">Privacy Policy</Link>
                    <Link className="remote-auth-link" to="/terms">Terms of Service</Link>
                    <Link className="remote-auth-link" to="/login">Back to sign in</Link>
                </nav>
            </article>
        </div>
    );
}