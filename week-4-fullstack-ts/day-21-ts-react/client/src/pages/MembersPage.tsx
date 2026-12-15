
import { useContext, useEffect, useState } from "react";
import AuthContext from "../context/AuthContext";

const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:3000";

type Member = {
    id: number;
    userId: number;
    role: "OWNER" | "PROPERTY_MANAGER" | "STAFF";
    createdAt: string;
    user: {
        id: number;
        email: string;
    };
};

function MembersPage() {
    const auth = useContext(AuthContext);

    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [processingId, setProcessingId] = useState<number | null>(null);

    if (!auth) {
        throw new Error("AuthProvider missing");
    }

    const { user } = auth;
    const isOwner = user?.role === "OWNER";

    async function fetchMembers() {
        try {
            setLoading(true);
            setError("");

            const response = await fetch(
                `${API_URL}/organizations/members`,
                { credentials: "include" }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || "Could not load members");
            }

            setMembers(result.members);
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
        fetchMembers();
    }, []);

    async function updateRole(
        userId: number,
        role: "PROPERTY_MANAGER" | "STAFF"
    ) {
        try {
            setProcessingId(userId);
            setError("");

            const response = await fetch(
                `${API_URL}/organizations/members/${userId}/role`,
                {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    body: JSON.stringify({ role })
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || "Could not update role");
            }

            await fetchMembers();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Could not update role"
            );
        } finally {
            setProcessingId(null);
        }
    }

    async function removeMember(userId: number) {
        if (!window.confirm("Remove this member from the organization?")) {
            return;
        }

        try {
            setProcessingId(userId);
            setError("");

            const response = await fetch(
                `${API_URL}/organizations/members/${userId}`,
                {
                    method: "DELETE",
                    credentials: "include"
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || "Could not remove member");
            }

            setMembers(current =>
                current.filter(member => member.userId !== userId)
            );
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Could not remove member"
            );
        } finally {
            setProcessingId(null);
        }
    }

    if (loading) {
        return <main><p>Loading organization members...</p></main>;
    }

    return (
        <main className="remote-page">
            <header>
                <h1>Organization members</h1>
                <p>Manage access and roles in your organization.</p>
            </header>

            {error && <p role="alert">{error}</p>}

            {members.length === 0 ? (
                <p>No organization members found.</p>
            ) : (
                <div>
                    {members.map(member => (
                        <section key={member.id}>
                            <div>
                                <strong>{member.user.email}</strong>
                                <p>{member.role.replace("_", " ")}</p>
                            </div>

                            {isOwner && member.role !== "OWNER" && (
                                <div>
                                    <select
                                        value={member.role}
                                        disabled={processingId === member.userId}
                                        onChange={event =>
                                            updateRole(
                                                member.userId,
                                                event.target.value as
                                                    "PROPERTY_MANAGER" | "STAFF"
                                            )
                                        }
                                    >
                                        <option value="PROPERTY_MANAGER">
                                            Property Manager
                                        </option>
                                        <option value="STAFF">
                                            Staff
                                        </option>
                                    </select>

                                    <button
                                        type="button"
                                        disabled={processingId === member.userId}
                                        onClick={() =>
                                            removeMember(member.userId)
                                        }
                                    >
                                        Remove
                                    </button>
                                </div>
                            )}
                        </section>
                    ))}
                </div>
            )}
        </main>
    );
}

export default MembersPage;
