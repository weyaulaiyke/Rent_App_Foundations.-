import { brandedEmail, gmailSender } from "./gmail";

export async function sendVerificationEmail(input: { recipientEmail: string; verificationToken: string }) {
    const url = new URL("/verify-email", process.env.FRONTEND_URL || "http://localhost:5173");
    url.searchParams.set("token", input.verificationToken);
    return gmailSender()(input.recipientEmail, {
        subject: "Verify your REMOTE email address",
        text: `Verify your REMOTE email address by opening this link:\n\n${url.href}\n\nThis link expires in 30 minutes.`,
        html: brandedEmail("Verify your email address",
            `<p><a href="${url.href.replace(/&/g, "&amp;")}">Verify email</a></p>
             <p>This link expires in 30 minutes.</p>`)
    });
}

export async function sendVerificationCodeEmail(input: { recipientEmail: string; verificationCode: string }) {
    const { verificationCode } = input;
    const safeCode = verificationCode.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return gmailSender()(input.recipientEmail, {
        subject: "Your REMOTE verification code",
        text: `Your REMOTE verification code is ${verificationCode}. This code expires in 10 minutes.`,
        html: brandedEmail("Verify your email address",
            `<p>Enter this code on the verification page.</p>
             <p style="font-size:30px;letter-spacing:5px"><strong>${safeCode}</strong></p>
             <p>This code expires in 10 minutes.</p>
             <p>If you did not create this account, you can ignore this email.</p>`)
    });
}
