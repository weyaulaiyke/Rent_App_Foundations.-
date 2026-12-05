import { createTransport, type SendMailOptions } from "nodemailer";

const composer = createTransport({
    streamTransport: true, buffer: true, newline: "windows",
    disableFileAccess: true, disableUrlAccess: true
});

export class RetryableMailError extends Error {
    constructor(message: string, readonly retryAfterMs = 0) {
        super(message);
    }
}

function retryDelay(response: Response) {
    const header = response.headers.get("retry-after");
    if (!header) return 0;
    const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
    return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

let cached: { value: string; expires: number } | undefined;
let refreshing: Promise<string> | undefined;

async function refreshAccessToken() {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
        throw new RetryableMailError("Configure the Gmail OAuth credentials.");
    }
    // A token exchange can always be retried. It cannot deliver a message.
    let result;
    try {
        const response = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST", signal: AbortSignal.timeout(15000),
            body: new URLSearchParams({
                grant_type: "refresh_token", client_id: GOOGLE_CLIENT_ID,
                client_secret: GOOGLE_CLIENT_SECRET, refresh_token: GOOGLE_REFRESH_TOKEN
            })
        });
        if (!response.ok) {
            const body = await response.json().catch(() => null);
            const reason = ["invalid_client", "invalid_grant", "unauthorized_client"].includes(body?.error)
                ? ` ${body.error}` : "";
            throw new RetryableMailError(`Gmail token request failed (HTTP ${response.status}${reason})`, retryDelay(response));
        }
        result = await response.json() as { access_token?: string; expires_in?: number };
        if (!result?.access_token) throw new Error();
    } catch (error) {
        if (error instanceof RetryableMailError) throw error;
        throw new RetryableMailError("Could not obtain Gmail access token.");
    }
    cached = { value: result.access_token, expires: Date.now() + (result.expires_in ?? 3600) * 1000 };
    return cached.value;
}

function accessToken() {
    if (cached && cached.expires > Date.now() + 60000) return Promise.resolve(cached.value);
    return refreshing ??= refreshAccessToken().finally(() => { refreshing = undefined; });
}

export function gmailSender() {
    const address = process.env.GMAIL_USER?.trim();
    if (!address || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REFRESH_TOKEN) {
        throw new Error("Set GMAIL_USER and the Gmail OAuth client ID, client secret and refresh token.");
    }
    return async (recipient: string, content: Pick<SendMailOptions, "subject" | "text" | "html" | "attachments">) => {
        const mime = await composer.sendMail({
            ...content, from: { name: "REMOTE Property Management", address },
            to: { name: "", address: recipient }
        });
        const body = JSON.stringify({ raw: mime.message.toString("base64url") });
        for (let attempt = 0; attempt < 2; attempt++) {
            const token = await accessToken();
            const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
                method: "POST", signal: AbortSignal.timeout(30000),
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body
            });
            if (response.ok) {
                const message = await response.json() as { id?: string };
                if (!message?.id) throw new Error("Gmail acceptance unconfirmed.");
                return;
            }
            if (response.status === 401) {
                if (cached?.value === token) cached = undefined;
                if (attempt === 0) continue;
                throw new RetryableMailError("Gmail authorization rejected.");
            }
            if (response.status === 403 || response.status === 429) {
                throw new RetryableMailError(`Gmail rejected request (HTTP ${response.status})`, retryDelay(response));
            }
            // A timeout or server error can occur after Gmail accepts the message.
            throw new Error(`Gmail delivery needs review (HTTP ${response.status}).`);
        }
    };
}

export function brandedEmail(heading: string, bodyHtml: string) {
    return `<div style="max-width:560px;margin:auto;font:16px/1.5 Arial,sans-serif;color:#153f37">
        <div style="background:#153f37;color:white;border-bottom:4px solid #c8a45c;padding:16px 24px">
            <strong>REMOTE</strong> Property Management
        </div><div style="padding:8px 24px 24px"><h1 style="font-size:22px">${heading}</h1>${bodyHtml}</div>
    </div>`;
}
