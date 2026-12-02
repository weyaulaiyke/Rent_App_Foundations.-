import { Fragment, useState, type FormEvent } from "react";
import useFetch from "../hooks/useFetch";
import PageLoader from "../components/PageLoader";

type Renter = {
    id: number;
    name: string;
    email: string | null;
};

type Unit = {
    id: number;
    number: string;
    propertyId: number;
};

type Lease = {
    id: number;
    renterId: number;
    unitId: number;
    monthlyRent: number;
    firstRentDueOn?: string | null;
    unit?: Unit | undefined;
};

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

function LeasePaymentLink({ leaseId }: { leaseId: number }) {
    const [url, setUrl] = useState("");
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");

    async function getLink() {
        setLoading(true);
        setMessage("");

        try {
            const response = await fetch(
                `${API_URL}/leases/${leaseId}/payment-link`,
                { method: "POST", credentials: "include" }
            );

            if (!response.ok) {
                throw new Error("Payment link request failed");
            }

            const { data } = await response.json();
            if (typeof data?.path !== "string" || !/^\/pay\/[\w-]+$/.test(data.path)) {
                throw new Error("Invalid payment link");
            }

            setUrl(new URL(data.path, window.location.origin).href);
        } catch {
            setMessage("Could not get the payment link. Please try again.");
        } finally {
            setLoading(false);
        }
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(url);
            setMessage("Link copied.");
        } catch {
            setMessage("Select the address and copy it manually.");
        }
    }

    return (
        <div>
            {url ? (
                <>
                    <input
                        aria-label="Tenant payment link"
                        value={url}
                        readOnly
                        onFocus={(event) => event.currentTarget.select()}
                    />
                    <button type="button" onClick={copyLink}>
                        Copy link
                    </button>
                </>
            ) : (
                <button type="button" onClick={getLink} disabled={loading}>
                    {loading ? "Getting link…" : "Get payment link"}
                </button>
            )}
            <span role="status">{message}</span>
        </div>
    );
}


function RentersPage() {
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [unit, setUnit] = useState("");
    const [monthlyRent, setMonthlyRent] = useState("");
    const [firstRentDueOn, setFirstRentDueOn] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);
    const [actionError, setActionError] = useState("");

    const {
        data: renters,
        setData: setRenters,
        loading: rentersLoading,
        error: rentersError
    } = useFetch<Renter[]>("/renters");

    const {
        data: units,
        loading: unitsLoading,
        error: unitsError
    } = useFetch<Unit[]>("/units");

    const {
        data: leases,
        setData: setLeases,
        loading: leasesLoading,
        error: leasesError
    } = useFetch<Lease[]>("/leases");

    async function handleSubmit(event: FormEvent <HTMLFormElement>) {
        event.preventDefault();
        setActionError("");

        try {
            if (editingId) {
        
                const response = await fetch(
                    `${API_URL}/renters/${editingId}`,
                    {
                        method: "PATCH",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        credentials: "include",
                        body: JSON.stringify({
                            name,
                            email: email.trim() || null
                        })
                    }
                );

                const updatedRenter = await response.json();

                if (!response.ok) {
                    throw new Error("Could not update renter");
                }

                setRenters(
                    (renters ??[]).map(function (renter) {
                        if (renter.id === editingId) {
                            return updatedRenter.data;
                        }

                        return renter;
                    })
                );

            
                const existingLease = (leases || []).find(
                    function (lease) {
                        return lease.renterId === editingId;
                    }
                );

                const leaseData = {
                    renterId: editingId,
                    unitId: Number(unit),
                    monthlyRent: Number(monthlyRent),
                    firstRentDueOn: firstRentDueOn || undefined
                };

                const selectedUnit = (units || []).find(
                    function (unitItem) {
                        return unitItem.id === Number(unit);
                    }
                );

                if (existingLease) {
                
                    const leaseResponse = await fetch(
                        `${API_URL}/leases/${existingLease.id}`,
                        {
                            method: "PATCH",
                            headers: {
                                "Content-Type": "application/json"
                            },
                            credentials: "include",
                            body: JSON.stringify(leaseData)
                        }
                    );

                    const updatedLease = await leaseResponse.json();

                    if (!leaseResponse.ok) {
                        throw new Error("Could not update lease");
                    }

                    setLeases(
                        (leases ?? []).map(function (lease) {
                            if (lease.id === existingLease.id) {
                                return {
                                    ...updatedLease.data,
                                    unit: selectedUnit
                                };
                            }

                            return lease;
                        })
                    );
                } else {
                
                    const leaseResponse = await fetch(
                        `${API_URL}/leases`,
                        {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json"
                            },
                            credentials: "include",
                            body: JSON.stringify(leaseData)
                        }
                    );

                    const savedLease = await leaseResponse.json();

                    if (!leaseResponse.ok) {
                        throw new Error("Could not create lease");
                    }

                    setLeases([
                        ...(leases || []),
                        {
                            ...savedLease.data,
                            unit: selectedUnit
                        }
                    ]);
                }

                setEditingId(null);
            } else {
    
                const response = await fetch(
                    `${API_URL}/renters`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        credentials: "include",
                        body: JSON.stringify({
                            name: name
                        })
                    }
                );

                const savedRenter = await response.json();

                if (!response.ok) {
                    throw new Error("Could not create renter");
                }

                const leaseResponse = await fetch(
                    `${API_URL}/leases`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        credentials: "include",
                        body: JSON.stringify({
                        renterId: savedRenter.data.id,
                        unitId: Number(unit),
                        monthlyRent: Number(monthlyRent),
                        firstRentDueOn: firstRentDueOn || undefined
                    })
                    }
                );

                const savedLease = await leaseResponse.json();

                if (!leaseResponse.ok) {
                    throw new Error("Renter created, but lease failed");
                }

                const selectedUnit = (units || []).find(
                    function (unitItem) {
                        return unitItem.id === Number(unit);
                    }
                );

                setRenters([
                    ...(renters ??[]),
                    savedRenter.data
                ]);

                setLeases([
                    ...(leases || []),
                    {
                        ...savedLease.data,
                        unit: selectedUnit
                    }
                ]);
            }

            setName("");
            setEmail("");
            setUnit("");
            setMonthlyRent("");
            setFirstRentDueOn("");
        } catch (error) {
            console.error(error);
            setActionError(error instanceof Error ? error.message : "Request failed");
        }
    }

    function handleEdit(renter: Renter) {
        const renterLease = (leases || []).find(
            function (lease) {
                return lease.renterId === renter.id;
            }
        );

        setName(renter.name);
        setEmail(renter.email ?? "");
        setFirstRentDueOn(renterLease?.firstRentDueOn?.slice(0, 10) ?? "");

        if (renterLease) {
            setUnit(String(renterLease.unitId));
            setMonthlyRent(String(renterLease.monthlyRent));
        } else {
            setUnit("");
            setMonthlyRent("");
            setFirstRentDueOn("");
        }

        setEditingId(renter.id);
    }

    async function handleDelete(id: number) {
        setActionError("");

        try {
            const response = await fetch(
                `${API_URL}/renters/${id}`,
                {
                    method: "DELETE",
                    credentials: "include"
                }
            );

            if (!response.ok) {
                throw new Error(`Delete failed (${response.status}): :${await response.text}`);
            }

            setRenters(
                (renters ?? []).filter(function (renter) {
                    return renter.id !== id;
                })
            );

        } catch (error) {
            console.error(error);
            setActionError(error instanceof Error ? error.message : "Request failed");
        }
    }

    if (
        rentersLoading ||
        unitsLoading ||
        leasesLoading
    ) {
        return <PageLoader label="Loading tenants..."/>;
    }

    if (
        rentersError ||
        unitsError ||
        leasesError
    ) {
        return <p>Failed to load renters.</p>;
    }

    return (
        <>
            <h1>Renters</h1>

            {actionError && (
                <p>{actionError}</p>
            )}

            <form className="renters-form" onSubmit={handleSubmit}>
            <label htmlFor="renterReceiptEmail">Receipt email (optional)</label>
                <input
                    id="renterReceiptEmail"
                    type="email"
                    maxLength={254}
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                />

                <label>Unit</label>

                <select
                    value={unit}
                    onChange={(event) =>
                        setUnit(event.target.value)
                    }
                    required
                >
                    <option value="">
                        Select unit
                    </option>

                    {(units || []).map(function (unitItem) {
                        return (
                            <option
                                key={unitItem.id}
                                value={unitItem.id}
                            >
                                {unitItem.number}
                            </option>
                        );
                    })}
                </select>

                <label>Monthly Rent</label>

                <input
                    type="number"
                    value={monthlyRent}
                    onChange={(event) =>
                        setMonthlyRent(event.target.value)
                    }
                    required
                />

                <label htmlFor="firstRentDueOn">First rent due date</label>
                <input
                    id="firstRentDueOn"
                    type="date"
                    value={firstRentDueOn}
                    onChange={(event) => setFirstRentDueOn(event.target.value)}
                />

                <button type="submit">
                    {editingId
                        ? "Save Changes"
                        : "Add Renter"}
                </button>
            </form>

            <table className="renters-table">
                <thead>
                    <tr>
                        <th>Name</th>
                        <th>Unit</th>
                        <th>Monthly Rent</th>
                        <th>First rent due date</th>
                        <th>Actions</th>
                    </tr>
                </thead>

                <tbody>
                {(renters || []).length === 0 && (
                    <tr>
                        <td colSpan={4}>No renters added yet.</td>
                    </tr>
                )}

                    {(renters || []).map(function (renter) {
                        const renterLease =
                            (leases || []).find(
                                function (lease) {
                                    return (
                                        lease.renterId ===
                                        renter.id
                                    );
                                }
                            );

                            return (
                                <Fragment key={renter.id}>
                                    <tr>
                                        <td>{renter.name}</td>
                                        <td>{renterLease?.unit?.number || "-"}</td>
                                        <td>
                                            {renterLease?.monthlyRent != null
                                                ? `UGX ${renterLease.monthlyRent.toLocaleString("en-US")}`
                                                : "-"}
                                        </td>

                                        <td>
                                        {renterLease?.firstRentDueOn
                                            ? new Date(renterLease.firstRentDueOn).toLocaleDateString("en-GB", {
                                                day: "numeric",
                                                month: "short",
                                                year: "numeric",
                                                timeZone: "UTC"
                                            })
                                            : "Not set"}
                                    </td>

                                        <td>
                                            <button
                                                type="button"
                                                className="btn-edit"
                                                onClick={() => handleEdit(renter)}
                                            >
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                className="btn-delete"
                                                onClick={() => handleDelete(renter.id)}
                                            >
                                                Archive
                                            </button>
                                        </td>
                                    </tr>
                            
                                    {renterLease && (
                                        <tr className="renter-payment-row">
                                            <td colSpan={5}>
                                                <LeasePaymentLink key={renterLease.id} leaseId={renterLease.id} />
                                            </td>
                                        </tr>
                                    )}
                                </Fragment>
                            );
                        
                    })}
                </tbody>
            </table>
        </>
    );
}

export default RentersPage;