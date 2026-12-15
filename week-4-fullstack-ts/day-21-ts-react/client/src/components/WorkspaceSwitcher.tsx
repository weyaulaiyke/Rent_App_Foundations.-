
import { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext, {
    type WorkspaceType,
    type OrganizationRole
} from "../context/AuthContext";

const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:3000";

type Workspace = {
    organizationId: number;
    organizationName: string;
    workspaceType: WorkspaceType;
    role: OrganizationRole;
};

function WorkspaceSwitcher() {
    const auth = useContext(AuthContext);
    const navigate = useNavigate();

    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [switching, setSwitching] = useState(false);
    const [error, setError] = useState("");

    if (!auth) {
        throw new Error("AuthProvider missing");
    }

    const { user, setUser } = auth;

    useEffect(() => {
        async function loadWorkspaces() {
            try {
                const response = await fetch(
                    `${API_URL}/auth/workspaces`,
                    { credentials: "include" }
                );

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(
                        result.error || "Could not load workspaces"
                    );
                }

                setWorkspaces(result.workspaces);
            } catch (error) {
                setError(
                    error instanceof Error
                        ? error.message
                        : "Could not load workspaces"
                );
            }
        }

        loadWorkspaces();
    }, []);

    async function switchWorkspace(organizationId: number) {
        if (
            switching ||
            organizationId === user?.organizationId
        ) {
            return;
        }

        try {
            setSwitching(true);
            setError("");

            const response = await fetch(
                `${API_URL}/auth/switch-workspace`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    body: JSON.stringify({ organizationId })
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Could not switch workspace"
                );
            }

            setUser(result.user);

            navigate(
                result.user.workspaceType === "COMPANY"
                    ? "/company"
                    : "/",
                { replace: true }
            );
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Could not switch workspace"
            );
        } finally {
            setSwitching(false);
        }
    }

    return (
        <div>
            <label htmlFor="workspace-switcher">
                Workspace
            </label>

            <select
                id="workspace-switcher"
                value={user?.organizationId ?? ""}
                disabled={switching}
                onChange={event =>
                    switchWorkspace(Number(event.target.value))
                }
            >
                {workspaces.map(workspace => (
                    <option
                        key={workspace.organizationId}
                        value={workspace.organizationId}
                    >
                        {workspace.organizationName} (
                        {workspace.workspaceType})
                    </option>
                ))}
            </select>

            {error && <p role="alert">{error}</p>}
        </div>
    );
}

export default WorkspaceSwitcher;
