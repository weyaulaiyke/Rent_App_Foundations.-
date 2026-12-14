
import { useEffect, useState, useContext } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext from "../context/AuthContext";

const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:3000";

type Invitation = {
    id: number;
    email: string;
    role: "PROPERTY_MANAGER" | "STAFF";
    expiresAt: string;
    createdAt: string;
    organization: {
        id: number;
        name: string;
    };
};

function InvitationsPage() {
    const auth = useContext(AuthContext);
    const navigate = useNavigate();

    if (!auth) {
        throw new Error("AuthProvider missing");
    }

    const { setUser } = auth;
    const [invitations, setInvitations] = useState<Invitation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [processingId, setProcessingId] = useState<number | null>(null);

    async function fetchInvitations() {
        try {
            setLoading(true);
            setError("");

            const response = await fetch(
                `${API_URL}/invitations/pending`,
                {
                    credentials: "include"
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Failed to load invitations"
                );
            }

            setInvitations(result.invitations);
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Something went wrong"
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        fetchInvitations();
    }, []);

    async function handleInvitationAction(
        invitationId: number,
        action: "accept" | "decline"
    ) {
        try {
            setProcessingId(invitationId);
            setError("");

            const response = await fetch(
                `${API_URL}/invitations/${invitationId}/${action}`,
                {
                    method: "POST",
                    credentials: "include"
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || `Could not ${action} invitation`
                );
            }

            if (action === "accept") {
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
                        switchResult.error || "Could not switch workspace"
                    );
                }
            
                setUser(switchResult.user);
            
                navigate(
                    switchResult.user.workspaceType === "COMPANY"
                        ? "/company"
                        : "/"
                );
            
                return;
            }
            
            setInvitations(current =>
                current.filter(invitation => invitation.id !== invitationId)
            );
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Something went wrong"
            );
        } finally {
            setProcessingId(null);
        }
    }

    if (loading) {
        return <p>Loading invitations...</p>;
    }

    return (
        <section className="invitations-page">
            <h1>Invitations</h1>
            <p>Manage invitations sent to your account.</p>

            {error && (
                <p role="alert" className="error-message">
                    {error}
                </p>
            )}

            {invitations.length === 0 ? (
                <p>You have no pending invitations.</p>
            ) : (
                <div className="invitations-list">
                    {invitations.map(invitation => (
                        <article
                            key={invitation.id}
                            className="invitation-card"
                        >
                            <h2>{invitation.organization.name}</h2>

                            <p>
                                Invited email: {invitation.email}
                            </p>

                            <p>
                                Role: {invitation.role.replace("_", " ")}
                            </p>

                            <p>
                                Expires:{" "}
                                {new Date(
                                    invitation.expiresAt
                                ).toLocaleString()}
                            </p>

                            <div className="invitation-actions">
                                <button
                                    type="button"
                                    disabled={processingId !== null}
                                    onClick={() =>
                                        handleInvitationAction(
                                            invitation.id,
                                            "accept"
                                        )
                                    }
                                >
                                    {processingId === invitation.id
                                        ? "Processing..."
                                        : "Accept"}
                                </button>

                                <button
                                    type="button"
                                    disabled={processingId !== null}
                                    onClick={() =>
                                        handleInvitationAction(
                                            invitation.id,
                                            "decline"
                                        )
                                    }
                                >
                                    Decline
                                </button>
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </section>
    );
}

export default InvitationsPage;
