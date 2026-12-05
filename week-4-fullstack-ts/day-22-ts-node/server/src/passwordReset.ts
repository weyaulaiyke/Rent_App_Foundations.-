import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { brandedEmail, gmailSender } from "./gmail";
import prisma from "./prisma";

const bcrypt = require("bcrypt");

export const passwordResetRoutes = Router();

const linkLifetimeMs = 15 * 60 * 1000;
const resendDelayMs = 60 * 1000;

const requestSchema = z.object({
    email: z.string().trim().email().max(254)
});

const resetSchema = z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    password: z.string().min(1).max(72).refine(
        value => Buffer.byteLength(value, "utf8") <= 72
    )
});

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again in 15 minutes." }
});

const invalidLink = {
    error: "This reset link is invalid or has expired. Request a new one."
};

passwordResetRoutes.post("/forgot-password", limiter, async (req, res) => {
    const result = requestSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({ error: "Enter a valid email address." });
    }

    const email = result.data.email.toLowerCase();
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const now = Date.now();

    const issued = await prisma.user.updateMany({
        where: {
            email,
            OR: [
                { passwordResetExpiresAt: null },
                {
                    passwordResetExpiresAt: {
                        lte: new Date(now + linkLifetimeMs - resendDelayMs)
                    }
                }
            ]
        },
        data: {
            passwordResetHash: tokenHash,
            passwordResetExpiresAt: new Date(now + linkLifetimeMs)
        }
    });

    res.status(202).json({
        message: "If an account uses that email, a reset link will arrive shortly."
    });

    if (issued.count === 0) return;

    try {
        const url = new URL(
            "/reset-password",
            process.env.FRONTEND_URL || "http://localhost:5173"
        );
        url.hash = `token=${token}`;

        await gmailSender()(email, {
            subject: "Reset your REMOTE password",
            text:
                `Open this link within 15 minutes to set a new password:\n${url.href}\n\n` +
                "If you didn't request this, you can ignore this email.",
            html: brandedEmail(
                "Reset your password",
                `<p><a href="${url.href}">Set a new password</a></p>
                 <p>This link expires in 15 minutes.</p>
                 <p>If you didn’t request this, you can ignore this email.</p>`
            )
        });
    } catch {
        console.error("Could not confirm password reset email delivery. Check Gmail settings.");
    }
});

passwordResetRoutes.post("/reset-password", limiter, async (req, res) => {
    const result = resetSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: "Use the link from your reset email and enter a password of up to 72 bytes."
        });
    }

    const tokenHash = createHash("sha256")
        .update(result.data.token)
        .digest("hex");

    const user = await prisma.user.findUnique({
        where: { passwordResetHash: tokenHash },
        select: { id: true, passwordResetExpiresAt: true }
    });

    if (!user?.passwordResetExpiresAt || user.passwordResetExpiresAt <= new Date()) {
        return res.status(400).json(invalidLink);
    }

    const passwordHash = await bcrypt.hash(result.data.password, 10);

    const changed = await prisma.$transaction(async tx => {
        const now = new Date();

        const updated = await tx.user.updateMany({
            where: {
                id: user.id,
                passwordResetHash: tokenHash,
                passwordResetExpiresAt: { gt: now }
            },
            data: {
                passwordHash,
                passwordResetHash: null,
                passwordResetExpiresAt: null
            }
        });

        if (updated.count === 0) return false;

        await tx.session.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: now }
        });

        return true;
    });

    if (!changed) return res.status(400).json(invalidLink);

    return res.json({
        message: "Password updated. Sign in with your new password."
    });
});