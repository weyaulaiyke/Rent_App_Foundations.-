import { Link } from "react-router-dom";
import { Check, Home, Users, Wallet } from "lucide-react";
import ThemeSwitcher from "../components/ThemeSwitcher";
import "./LandingPage.css";

function LandingPage() {
    return (
        <div className="landing-page">
            {/* Top Nav */}
            <header className="landing-nav">
                <div className="landing-container landing-nav-inner">
                    <Link to="/" className="landing-brand">
                        <span className="landing-brand-mark" aria-hidden="true">R</span>
                        <span className="landing-brand-text">
                            <strong>REMOTE</strong>
                            <small>Property Management</small>
                        </span>
                    </Link>

                    <nav className="landing-nav-links" aria-label="Page sections">
                        <a href="#features">Features</a>
                        <a href="#roles">Solutions</a>
                        <a href="#security">Security</a>
                    </nav>

                    <div className="landing-nav-actions">
                        <div className="landing-theme-control">
                            <ThemeSwitcher compact />
                        </div>
                        <Link to="/login" className="landing-btn landing-btn-ghost">
                            Log in
                        </Link>
                        <Link to="/register" className="landing-btn landing-btn-primary">
                            Get started
                        </Link>
                    </div>
                </div>
            </header>

            {/* Hero */}
            <section className="landing-hero">
                <div className="landing-container landing-hero-grid">
                    <div className="landing-hero-copy">
                        <div className="landing-pill landing-pill-brand">
                            <span className="landing-pill-dot" aria-hidden="true" />
                            Built for landlords &amp; property managers in Uganda
                        </div>

                        <h1 className="landing-h1">
                            Run your rentals without the spreadsheet chaos.
                        </h1>

                        <p className="landing-lead">
                            Track properties, units, leases, monthly UGX rent bills, arrears,
                            maintenance requests, and PDF receipts — all in one calm workspace
                            built to protect every shilling.
                        </p>

                        <div className="landing-hero-cta">
                            <Link to="/register" className="landing-btn landing-btn-primary landing-btn-lg">
                                Create free account
                            </Link>
                            <a href="#security" className="landing-btn landing-btn-outline landing-btn-lg">
                                How numbers stay safe
                            </a>
                        </div>

                        <div className="landing-hero-checks">
                            <span>
                                <Check size={16} aria-hidden="true" />
                                Personal &amp; company workspaces
                            </span>
                            <span>
                                <Check size={16} aria-hidden="true" />
                                Ugandan shillings (UGX)
                            </span>
                            <span>
                                <Check size={16} aria-hidden="true" />
                                Auto PDF receipts
                            </span>
                        </div>
                    </div>

                    {/* Floating Snapshot Card */}
                    <div className="landing-snapshot" aria-label="Example portfolio snapshot">
                        <div className="landing-snapshot-top">
                            <div>
                                <div className="landing-snapshot-meta">Example snapshot · Kampala Estates</div>
                                <div className="landing-snapshot-value">UGX 18,450,000</div>
                                <div className="landing-snapshot-sub">Collected of UGX 21,200,000 expected</div>
                            </div>
                            <span className="landing-status landing-status-success">87% paid</span>
                        </div>

                        <div className="landing-progress" role="presentation">
                            <div className="landing-progress-fill" style={{ width: "87%" }} />
                        </div>

                        <div className="landing-snapshot-stats">
                            <div>
                                <span>Active units</span>
                                <strong>24</strong>
                            </div>
                            <div>
                                <span>Overdue</span>
                                <strong className="landing-text-danger">3</strong>
                            </div>
                            <div>
                                <span>Open tickets</span>
                                <strong>2</strong>
                            </div>
                        </div>

                        <div className="landing-snapshot-feed">
                            <div className="landing-feed-row">
                                <span className="landing-feed-icon landing-status-success" aria-hidden="true">✓</span>
                                <div className="landing-feed-body">
                                    <strong>Unit B2 · Receipt R-1042 emailed</strong>
                                    <span>MTN Mobile Money · 2m ago</span>
                                </div>
                                <strong className="landing-feed-amount">+850k</strong>
                            </div>

                            <div className="landing-feed-row">
                                <span className="landing-feed-icon landing-status-accent" aria-hidden="true">!</span>
                                <div className="landing-feed-body">
                                    <strong>Unit A4 · December rent overdue</strong>
                                    <span>Due Dec 5 · 12 days past due</span>
                                </div>
                                <strong className="landing-feed-amount landing-text-danger">600k</strong>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Ecosystem Strip */}
            <section className="landing-strip">
                <div className="landing-container landing-strip-inner">
                    <span className="landing-strip-label">Built around how rent moves</span>
                    <div className="landing-strip-chips">
                        <span>UGX Billing</span>
                        <span>MTN MoMo <small>(planned)</small></span>
                        <span>Airtel Money <small>(planned)</small></span>
                        <span>PDF Receipts</span>
                        <span>PostgreSQL</span>
                    </div>
                </div>
            </section>

            {/* Roles / Solutions */}
            <section id="roles" className="landing-section">
                <div className="landing-container">
                    <div className="landing-section-head">
                        <span className="landing-pill landing-pill-accent">Built for every role</span>
                        <h2>One platform from your first rental to a full agency.</h2>
                    </div>

                    <div className="landing-grid-3">
                        <article className="landing-card landing-card-lift">
                            <div className="landing-icon-box landing-icon-brand">
                                <Home size={20} aria-hidden="true" />
                            </div>
                            <h3>For Landlords</h3>
                            <p>
                                Track every unit, lease, payment, and overdue balance from one clean
                                personal workspace — no notebooks or spreadsheets.
                            </p>
                        </article>

                        <article className="landing-card landing-card-lift">
                            <div className="landing-icon-box landing-icon-brand">
                                <Users size={20} aria-hidden="true" />
                            </div>
                            <h3>For Property Managers</h3>
                            <p>
                                Invite staff to company workspaces with Owner, Property Manager, and
                                Staff roles plus per-module <code>RECORDER</code> / <code>VERIFIER</code> permissions.
                            </p>
                        </article>

                        <article className="landing-card landing-card-lift">
                            <div className="landing-icon-box landing-icon-accent">
                                <Wallet size={20} aria-hidden="true" />
                            </div>
                            <h3>For Property Owners</h3>
                            <p>
                                Clear gross rent, fees, deductions, and net payouts designed in from
                                the database up — ready for automated owner payouts.
                            </p>
                        </article>
                    </div>
                </div>
            </section>

            {/* Features Bento Grid */}
            <section id="features" className="landing-section landing-section-tight">
                <div className="landing-container">
                    <div className="landing-section-head">
                        <h2>Built for the hard parts of rent collection.</h2>
                        <p>
                            Not just a list of houses — real lease lifecycle, month allocations,
                            and receipt history.
                        </p>
                    </div>

                    <div className="landing-grid-3">
                        <article className="landing-card">
                            <span className="landing-tag landing-tag-brand">Arrears &amp; Credits</span>
                            <h3>Monthly allocation</h3>
                            <p>
                                Allocates payments to the exact month they cover, surfaces unassigned
                                payments, and stops billing ended leases.
                            </p>
                        </article>

                        <article className="landing-card">
                            <span className="landing-tag landing-tag-brand">Receipts</span>
                            <h3>Confirmed PDF receipts</h3>
                            <p>
                                Generates clean PDF receipts with a background worker ready to email
                                confirmed receipts via Gmail OAuth2.
                            </p>
                        </article>

                        <article className="landing-card">
                            <span className="landing-tag landing-tag-brand">History Safe</span>
                            <h3>Protected records</h3>
                            <p>
                                Archive renters instead of deleting them, and block deletion of units
                                or properties with lease history.
                            </p>
                        </article>

                        <article className="landing-card">
                            <span className="landing-tag landing-tag-brand">Teams</span>
                            <h3>Invitations &amp; switching</h3>
                            <p>
                                Create, preview, accept, or decline invitations and switch smoothly
                                between personal and company workspaces.
                            </p>
                        </article>

                        <article className="landing-card">
                            <span className="landing-tag landing-tag-brand">Operations</span>
                            <h3>Maintenance tracking</h3>
                            <p>
                                Log open issues directly against units so nothing gets lost between
                                phone calls and WhatsApp messages.
                            </p>
                        </article>

                        <article className="landing-card">
                            <span className="landing-tag landing-tag-accent">Security</span>
                            <h3>Modern auth hardening</h3>
                            <p>
                                Verified emails, revocable DB sessions, HTTP cookie JWTs, rate limits,
                                reset attempt caps, and trusted-origin checks.
                            </p>
                        </article>
                    </div>
                </div>
            </section>

            {/* Database Trust Band */}
            <section id="security" className="landing-section landing-section-tight">
                <div className="landing-container">
                    <div className="landing-band">
                        <div className="landing-band-head">
                            <span className="landing-band-eyebrow">Database-enforced integrity</span>
                            <h2>Guarded by PostgreSQL, not just UI forms.</h2>
                        </div>

                        <div className="landing-grid-4">
                            <div className="landing-band-card">
                                <strong>Composite FKs</strong>
                                <p>Every collection matches its real lease, unit, renter, property &amp; workspace.</p>
                            </div>
                            <div className="landing-band-card">
                                <strong>CHECK constraints</strong>
                                <p>Rejects negative amounts or fees + deductions above gross rent.</p>
                            </div>
                            <div className="landing-band-card">
                                <strong>No double payouts</strong>
                                <p>Unique payout per payment and unique <code>(provider, transactionId)</code> pair.</p>
                            </div>
                            <div className="landing-band-card">
                                <strong>One active lease</strong>
                                <p>Partial unique index prevents overlapping active leases on a unit.</p>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Footer */}
            <footer className="landing-footer">
                <div className="landing-container landing-footer-inner">
                    <div className="landing-footer-brand">
                        <span className="landing-brand-mark landing-brand-mark-sm" aria-hidden="true">R</span>
                        <strong>REMOTE</strong>
                        <span>· Built by Weyaula Iyke, Uganda</span>
                    </div>
                    <div className="landing-footer-links">
                        <Link to="/privacy">Privacy Policy</Link>
                        <Link to="/terms">Terms of Service</Link>
                        <Link to="/login">Log in</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}

export default LandingPage;