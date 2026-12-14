import { useEffect, useState, useContext } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import AuthContext from "../context/AuthContext";

const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:3000";

type Invitation = {
    id: number;
    organizationName: string;
    role: "OWNER" | "PROPERTY_MANAGER" | "STAFF";
    email: string;
    expiresAt: string;
};

function AcceptInvitationPage() {
    const auth = useContext(AuthContext);
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const token = searchParams.get("token");

    const [invitation, setInvitation] = useState<Invitation | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        async function loadInvitation() {
            if (!token) {
                setError("Invitation link is missing its token.");
                setLoading(false);
                return;
            }

            try {
                const response = await fetch(
                    `${API_URL}/invitations/preview?token=${encodeURIComponent(token)}`
                );

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(result.error || "Could not load invitation.");
                }

                setInvitation(result.invitation);
            } catch (error) {
                setError(
                    error instanceof Error
                        ? error.message
                        : "Could not load invitation."
                );
            } finally {
                setLoading(false);
            }
        }

        loadInvitation();
    }, [token]);

    async function handleAction(action: "accept" | "decline") {
        if (!auth?.user) {
            navigate("/login", {
                state: {
                    from: `/accept-invitation?token=${encodeURIComponent(token ?? "")}`
                }
            });
            return;
        }
    
        if (!token || !invitation || busy) {
            return;
        }
    
        setBusy(true);
        setError("");
    
        try {
            const response = await fetch(
                action === "accept"
                    ? `${API_URL}/invitations/accept`
                    : `${API_URL}/invitations/${invitation.id}/decline`,
                action === "accept"
                    ? {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        credentials: "include",
                        body: JSON.stringify({ token })
                    }
                    : {
                        method: "POST",
                        credentials: "include"
                    }
            );
    
            const result = await response.json();
    
            if (!response.ok) {
                throw new Error(result.error || `Could not ${action} invitation.`);
            }
    
            if (action === "decline") {
                setInvitation(null);
                setError("");
                navigate("/invitations", { replace: true });
                return;
            }
    
            const switchResponse = await fetch(
                `${API_URL}/auth/switch-workspace`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    body: JSON.stringify({
                        organizationId: result.data.organizationId
                    })
                }
            );
    
            const switchResult = await switchResponse.json();
    
            if (!switchResponse.ok) {
                throw new Error(
                    switchResult.error ||
                    "Invitation accepted, but workspace switching failed."
                );
            }
    
            auth.setUser(switchResult.user);
    
            navigate(
                switchResult.user.workspaceType === "COMPANY"
                    ? "/company"
                    : "/",
                { replace: true }
            );
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Something went wrong."
            );
        } finally {
            setBusy(false);
        }
    }

    if (loading || auth?.loading) {
        return <main><p>Loading invitation...</p></main>;
    }

    return (
        <main className="remote-auth-page">
            <section className="remote-auth-card">
                <h1>Organization invitation</h1>

                {invitation && (
                    <>
                        <p>
                            You have been invited to join{" "}
                            <strong>{invitation.organizationName}</strong>.
                        </p>

                        <p>Role: {invitation.role.replace("_", " ")}</p>
                        <p>Invited email: {invitation.email}</p>
                        <p>
                            Expires:{" "}
                            {new Date(invitation.expiresAt).toLocaleString()}
                        </p>

                        {!auth?.user && (
                            <p>
                                Sign in with the invited email address to continue.
                            </p>
                        )}

                        <button
                            type="button"
                            onClick={() => handleAction("accept")}
                            disabled={busy}
                        >
                            Accept invitation
                        </button>

                        <button
                            type="button"
                            onClick={() => handleAction("decline")}
                            disabled={busy}
                        >
                            Decline invitation
                        </button>
                    </>
                )}

                {error && <p role="alert">{error}</p>}
            </section>
        </main>
    );
}

export default AcceptInvitationPage;