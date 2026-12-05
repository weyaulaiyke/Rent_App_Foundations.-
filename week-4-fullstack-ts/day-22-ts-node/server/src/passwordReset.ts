import { createVerificationCode, hashVerificationCode } from "./verificationTokens";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { brandedEmail, gmailSender } from "./gmail";
import prisma from "./prisma";

const bcrypt = require("bcrypt");

export const passwordResetRoutes = Router();

const codeLifetimeMs = 10 * 60 * 1000;
const resendDelayMs = 60 * 1000;

const requestSchema = z.object({
    email: z.string().trim().email().max(254)
});

const resetSchema = requestSchema.extend({
    code: z.string().trim().regex(/^\d{6}$/),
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

const invalidCode = {
    error: "This reset code is invalid or expired. Use your latest code or request a new one."
};

passwordResetRoutes.post("/forgot-password", limiter, async (req, res) => {
    const result = requestSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({ error: "Enter a valid email address." });
    }

    const email = result.data.email.toLowerCase();
    const { code, codeHash } = createVerificationCode(email, "password-reset");
    const now = Date.now();

    const issued = await prisma.user.updateMany({
        where: {
            email,
            OR: [
                { passwordResetExpiresAt: null },
                // Older releases stored an unprefixed hash for a reset link.
                { NOT: { passwordResetHash: { startsWith: "code:" } } },
                {
                    passwordResetExpiresAt: {
                        lte: new Date(now + codeLifetimeMs - resendDelayMs)
                    }
                }
            ]
        },
        data: {
            passwordResetHash: `code:${codeHash}`,
            passwordResetAttempts: 0,
            passwordResetExpiresAt: new Date(now + codeLifetimeMs)
        }
    });

    res.status(202).json({
        message: "If an account uses that email, a six-digit reset code will arrive shortly."
    });

    if (issued.count === 0) return;

    try {
        await gmailSender()(email, {
            subject: "Your REMOTE password reset code",
            text: `Your password reset code is ${code}. It expires in 10 minutes. If you didn’t request this, you can ignore this email.`,
            html: brandedEmail("Reset your password",
                `<p>Enter this code on the password reset page.</p><p><strong>${code}</strong></p>
                 <p>This code expires in 10 minutes. If you didn’t request this, you can ignore this email.</p>`)
        });
    } catch (error) {
        console.error("Password reset email delivery failed:", error instanceof Error ? error.message : "Unknown mail error");
    }
});

passwordResetRoutes.post("/reset-password", limiter, async (req, res) => {
    const result = resetSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: "Enter your email, six-digit reset code and a password of up to 72 bytes."
        });
    }

    const email = result.data.email.toLowerCase();
    const codeHash = hashVerificationCode(email, result.data.code, "password-reset");
    const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, passwordResetHash: true, passwordResetExpiresAt: true, passwordResetAttempts: true }
    });
    if (!user?.passwordResetHash || !user.passwordResetExpiresAt ||
        user.passwordResetExpiresAt <= new Date() || user.passwordResetAttempts >= 5) {
        return res.status(400).json(invalidCode);
    }

    if (user.passwordResetHash !== `code:${codeHash}`) {
        await prisma.user.updateMany({
            where: {
                id: user.id, passwordResetHash: user.passwordResetHash, passwordResetExpiresAt: user.passwordResetExpiresAt,
                passwordResetAttempts: { lt: 5 }
            },
            data: { passwordResetAttempts: { increment: 1 } }
        });
        return res.status(400).json(invalidCode);
    }

    const observedExpiry = user.passwordResetExpiresAt;
    const passwordHash = await bcrypt.hash(result.data.password, 10);

    const changed = await prisma.$transaction(async tx => {
        const now = new Date();

        const updated = await tx.user.updateMany({
            where: {
                id: user.id,
                passwordResetHash: `code:${codeHash}`,
                passwordResetAttempts: { lt: 5 },
                passwordResetExpiresAt: { equals: observedExpiry, gt: now }
            },
            data: {
                passwordHash,
                passwordResetHash: null,
                passwordResetExpiresAt: null,
                passwordResetAttempts: 0
            }
        });

        if (updated.count === 0) return false;

        await tx.session.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: now }
        });

        return true;
    });

    if (!changed) return res.status(400).json(invalidCode);

    return res.json({
        message: "Password updated. Sign in with your new password."
    });
});