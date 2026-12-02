import { useState } from "react";
import useFetch from "../hooks/useFetch";
import PageLoader from "../components/PageLoader";

type Payment = {
    id: number;
    renter: { name: string };
    amount: number;
    paymentDate: string;
    paidVia: string;
    transactionReference: string | null;
};

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

const paymentDateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Kampala"
});

export default function PaymentsPage() {
    const { data: payments, loading, error } = useFetch<Payment[]>("/payments");
    const [downloadError, setDownloadError] = useState("");

    async function downloadReceipt(paymentId: number) {
        setDownloadError("");

        try {
            const response = await fetch(
                `${API_URL}/payments/${paymentId}/receipt.pdf`,
                { credentials: "include" }
            );

            if (response.status === 401) {
                throw new Error("Please sign in again to download the receipt.");
            }

            if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
                throw new Error("Could not download the receipt. Please try again.");
            }

            const file = await response.blob();
            const url = URL.createObjectURL(file);
            const link = document.createElement("a");

            link.href = url;
            link.download = `rent-receipt-R-${paymentId}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();

            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
            setDownloadError(
                err instanceof Error ? err.message : "Receipt download failed."
            );
        }
    }

    if (loading) return <PageLoader label="Loading payments..." />;
    if (error) return <p role="alert">{error}</p>;

    return (
        <>
            <h1>Rent Collection</h1>

            {downloadError && <p role="alert">{downloadError}</p>}

            {!payments?.length ? (
                <p>No payments recorded yet.</p>
            ) : (
                <div className="table-scroll">
                    <table className="payments-table">
                        <thead>
                            <tr>
                                <th scope="col">Renter</th>
                                <th scope="col">Amount</th>
                                <th scope="col">Date</th>
                                <th scope="col">Paid via</th>
                                <th scope="col">Transaction reference</th>
                                <th scope="col">Receipt</th>
                            </tr>
                        </thead>
                        <tbody>
                            {payments.map(payment => (
                                <tr key={payment.id}>
                                    <td>{payment.renter.name}</td>
                                    <td className="payment-amount">
                                        UGX {payment.amount.toLocaleString("en-UG")}
                                    </td>
                                    <td>
                                        {paymentDateFormat.format(new Date(payment.paymentDate))}
                                    </td>
                                    <td>{payment.paidVia}</td>
                                    <td>{payment.transactionReference ?? "—"}</td>
                                    <td>
                                        <button
                                            type="button"
                                            aria-label={`Download receipt R-${payment.id}`}
                                            onClick={() => void downloadReceipt(payment.id)}
                                        >
                                            Download receipt
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </>
    );
}