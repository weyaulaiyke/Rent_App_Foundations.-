const bcrypt = require("bcrypt");
const cors = require("cors");
const requireAuth = require("./middleware/auth")
const cookieParser = require("cookie-parser")
import { z } from "zod";
import express = require("express");
import { sendVerificationCodeEmail } from "./email";
import { createVerificationCode,verificationCodeMatches } from "./verificationTokens";
import PrismaPackage = require("@prisma/client");
import { Prisma } from "@prisma/client";
import { rateLimit } from "express-rate-limit";
import prisma from "./prisma"
import { getOrCreateLeasePaymentLink } from "./leasePaymentLinks";
import { getLeaseBillingDates } from "./leaseBillingDates";
import { loadLeaseRentPeriods } from "./loadLeaseRentPeriods";
import { previewLeaseMonths } from "./previewLeaseMonths";
import {
    allocateLeasePayment,
    BillingConflict,
    rentersWithUnassignedPayments
} from "./leaseCredits";
import {
    createLoginSession,
    switchLoginSession,
    setSessionCookie,
    clearSessionCookie
} from "./sessions";
require("dotenv").config();
import { methodLabel } from "./rentReceipt";
import { startReceiptEmailWorker } from "./receiptEmailWorker";
import PDFDocument = require("pdfkit");
import { passwordResetRoutes } from "./passwordReset";
import { passwordSchema } from "./passwordPolicy";
import { createHash, randomBytes } from "node:crypto";

declare global {
    namespace Express {
        interface Request {
            userId?: number;
            organizationId?: number;
            organizationRole?: PrismaPackage.OrganizationRole;
            workspaceType?: PrismaPackage.WorkspaceType;
            sessionId?: string;
        }
    }
}

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const staffPermissionSchema = z.object({
    module: z.enum([
        "PROPERTIES",
        "RENTERS",
        "LEASES",
        "PAYMENTS",
        "ARREARS"
    ]),
    level: z.enum(["RECORDER", "VERIFIER"])
});

const renterSchema = z.object({
    name: z.string().trim().min(1),
    email: z.preprocess(
        value => typeof value === "string" ? value.trim() || null : value,
        z.email().max(254).nullish()
    )
});

type RenterInput = z.infer<typeof renterSchema>

const app = express();

app.disable("x-powered-by");

if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}

const frontendOrigin = process.env.FRONTEND_URL || "http://localhost:5173";

app.use(cors({
    origin: frontendOrigin,
    credentials: true
}));

app.use(function securityHeaders(_req, res, next) {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer"
    });

    if (process.env.NODE_ENV === "production") {
        res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    }

    next();
});

app.use(function requireTrustedOrigin(req, res, next) {
    const origin = req.get("Origin");
    const isSafeMethod = ["GET", "HEAD", "OPTIONS"].includes(req.method);

    if (isSafeMethod) {
        return next();
    }

    if (!origin || origin !== frontendOrigin) {
        return res.status(403).json({ error: "Untrusted origin" });
    }

    return next();
});

app.use(express.json());
app.use(cookieParser());
app.use("/auth", passwordResetRoutes);

async function requireOrganization(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
) {
    const userId = req.userId;

    if (userId === undefined) {
        return res.status(401).json({
            error: "Authentication required"
        });
    }

    const headerResult = z.coerce.number()
        .int()
        .positive()
        .max(2147483647)
        .optional()
        .safeParse(req.get("X-Organization-Id"));

    if (!headerResult.success) {
        return res.status(400).json({
            error: "Invalid organization ID"
        });
    }

    const sessionOrganizationId = req.organizationId;
    const headerOrganizationId = headerResult.data;

    if (
        sessionOrganizationId !== undefined &&
        headerOrganizationId !== undefined &&
        sessionOrganizationId !== headerOrganizationId
    ) {
        return res.status(403).json({
            error: "You cannot switch organizations during this session"
        });
    }

    const selectedOrganizationId =
        sessionOrganizationId ?? headerOrganizationId;

    try {
        const membership = await prisma.organizationMembership.findFirst({
            where: {
                userId: userId,
                ...(selectedOrganizationId === undefined
                    ? {}
                    : { organizationId: selectedOrganizationId })
            },
            include: {
                organization: {
                    select: {
                        workspaceType: true
                    }
                }
            },
            orderBy: {
                id: "asc"
            }
        });

        if (!membership) {
            return res.status(403).json({
                error: "You do not have access to this workspace"
            });
        }

        req.organizationId = membership.organizationId;
        req.organizationRole = membership.role;
        req.workspaceType = membership.organization.workspaceType;

        next();
    } catch (error) {
        console.error("Workspace membership check failed:", error);

        return res.status(500).json({
            error: "Could not check workspace access"
        });
    }
}

function requireOrganizationRoles(
    ...allowedRoles: PrismaPackage.OrganizationRole[]
) {
    return function(
        req: express.Request,
        res: express.Response,
        next: express.NextFunction
    ) {
        const role = req.organizationRole;

        if (role === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        if (!allowedRoles.includes(role)) {
            return res.status(403).json({
                error: "You do not have permission to perform this action"
            });
        }

        next();
    };
}

function requireCompanyWorkspace(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
) {
    if (req.workspaceType !== "COMPANY") {
        return res.status(403).json({
            error: "Team management is only available for company workspaces"
        });
    }

    next();
}

type StaffModule =
    | "PROPERTIES"
    | "RENTERS"
    | "LEASES"
    | "PAYMENTS"
    | "ARREARS";

type StaffLevel = "RECORDER" | "VERIFIER";

function requireStaffModule(
    module: StaffModule,
    ...allowedLevels: StaffLevel[]
) {
    return async function(
        req: express.Request,
        res: express.Response,
        next: express.NextFunction
    ) {
        const role = req.organizationRole;

        // Owners and property managers retain operational access.
        if (role === "OWNER" || role === "PROPERTY_MANAGER") {
            return next();
        }

        if (
            role !== "STAFF" ||
            req.userId === undefined ||
            req.organizationId === undefined
        ) {
            return res.status(403).json({
                error: "You do not have access to this module"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        userId: req.userId,
                        organizationId: req.organizationId,
                        role: "STAFF"
                    },
                    select: { id: true }
                });

            if (!membership) {
                return res.status(403).json({
                    error: "Staff membership not found"
                });
            }

            const permission =
                await prisma.staffModulePermission.findUnique({
                    where: {
                        membershipId_module: {
                            membershipId: membership.id,
                            module
                        }
                    }
                });

            if (
                !permission ||
                !allowedLevels.includes(permission.level)
            ) {
                return res.status(403).json({
                    error: "You are not assigned this module permission"
                });
            }

            return next();
        } catch (error) {
            console.error("Staff permission check failed:", error);

            return res.status(500).json({
                error: "Could not verify module permission"
            });
        }
    };
}

const loginRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
        error: "Too many failed login attempts. Try again in 15 minutes."
    }
});

const registrationRateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: "Too many accounts created from this connection. Try again later."
    }
});

const verificationRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
        error: "Too many verification attempts. Try again in 15 minutes."
    }
});

const resendRateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: "Too many verification-code requests. Try again later."
    }
});

app.get(
    "/organization/current",
    requireAuth,
    requireOrganization,
    function(req, res) {
        if (
            req.organizationId === undefined || req.organizationRole === undefined
        ) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        return res.json({
            data: {
                organizationId: req.organizationId,
                role: req.organizationRole
            }
        });
    }
);

app.get("/", function(req, res) {
    res.json({
        message: "Rent API is running"
    });
});

app.post("/auth/register", registrationRateLimiter, async function(req, res) {
    const result = z.object({
        email: z.string().trim().email().max(254),
        password: passwordSchema,
        workspaceType: z.enum(["PERSONAL", "COMPANY"]).default("PERSONAL"),
        companyName: z.string().trim().min(1).max(120).optional()
    }).safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: "Valid registration details are required"
        });
    }

    if (
        result.data.workspaceType === "COMPANY" &&
        !result.data.companyName
    ) {
        return res.status(400).json({
            error: "Company name is required for a company account"
        });
    }

    const normalizedEmail =
    result.data.email.toLowerCase();

    try {
        const passwordHash = await bcrypt.hash(
            result.data.password,
            10
        );

        const workspaceName =
            result.data.workspaceType === "COMPANY"
                ? result.data.companyName as string
                : "Personal Workspace";

        const {
            code: verificationCode,
            codeHash
        } = createVerificationCode(normalizedEmail);

        const expiresAt = new Date(
            Date.now() + 10 * 60 * 1000
        );

        const user = await prisma.user.create({
            data: {
                email: normalizedEmail,
                passwordHash: passwordHash,
                emailVerificationToken: {
                    create: {
                        tokenHash: codeHash,
                        expiresAt: expiresAt
                    }
                },
                memberships: {
                    create: {
                        role: "OWNER",
                        organization: {
                            create: {
                                name: workspaceName,
                                workspaceType:
                                    result.data.workspaceType
                            }
                        }
                    }
                }
            },
            select: {
                id: true,
                email: true
            }
        });

        let emailSent = false;

        try {
            await sendVerificationCodeEmail({
                recipientEmail: user.email,
                verificationCode: verificationCode
            });

            emailSent = true;
        } catch (emailError) {
            console.error(
                "Verification email delivery failed for user:",
                user.id,
                emailError instanceof Error
                    ? emailError.message
                    : "Unknown email error"
            );
        }

        return res.status(201).json({
            user: user,
            verificationRequired: true,
            emailSent: emailSent,
            message: emailSent
                ? "Check your email to verify your account"
                : "Account created, but the verification email could not be sent"
        });
    } catch (error) {
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
        ) {
            return res.status(409).json({
                error: "An account with this email already exists"
            });
        }

        console.error("Registration failed:", error);

        return res.status(500).json({
            error: "Could not create account"
        });
    }
});

app.post("/auth/verify-email",verificationRateLimiter, async function(req, res) {
    const result = z.object({
        email: z.string().trim().email().max(254),
        code: z.string().trim().regex(/^\d{6}$/)
    }).safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: "Enter a valid email and six-digit code"
        });
    }

    const normalizedEmail =
        result.data.email.toLowerCase();

    try {
        const user = await prisma.user.findUnique({
            where: {
                email: normalizedEmail
            },
            include: {
                emailVerificationToken: true,
                memberships: {
                    include: {
                        organization: true
                    },
                    orderBy: {
                        id: "asc"
                    }
                }
            }
        });

        const verification =
            user?.emailVerificationToken;

        if (!user || !verification) {
            return res.status(400).json({
                error: "Invalid or expired verification code"
            });
        }

        if (verification.expiresAt.getTime() <= Date.now()) {
            await prisma.emailVerificationToken.deleteMany({
                where: {
                    id: verification.id,
                    expiresAt: verification.expiresAt,
                    tokenHash: verification.tokenHash
                }
            });

            return res.status(400).json({
                error: "This code has expired. Request a new code."
            });
        }

        if (verification.attemptCount >= 5) {
            return res.status(429).json({
                error: "Too many incorrect attempts. Request a new code."
            });
        }

        const codeMatches = verificationCodeMatches(
            normalizedEmail,
            result.data.code,
            verification.tokenHash
        );

        if (!codeMatches) {
            const nextAttemptCount =
                verification.attemptCount + 1;

            await prisma.emailVerificationToken.updateMany({
                where: {
                    id: verification.id,
                    tokenHash: verification.tokenHash,
                    expiresAt: verification.expiresAt,
                    attemptCount: { lt: 5 }
                },
                data: {
                    attemptCount: {
                        increment: 1
                    }
                }
            });

            if (nextAttemptCount >= 5) {
                return res.status(429).json({
                    error:
                        "Too many incorrect attempts. Request a new code."
                });
            }

            return res.status(400).json({
                error: "Incorrect verification code"
            });
        }

        const membership = user.memberships[0];

        if (!membership) {
            return res.status(403).json({
                error: "No workspace is available for this account"
            });
        }

        const verified = await prisma.$transaction(async tx => {
            const consumed = await tx.emailVerificationToken.deleteMany({
                where: {
                    id: verification.id,
                    tokenHash: verification.tokenHash,
                    expiresAt: { equals: verification.expiresAt, gt: new Date() },
                    attemptCount: { lt: 5 }
                }
            });
            if (!consumed.count) return false;
            await tx.user.update({
                where: { id: user.id },
                data: { emailVerifiedAt: new Date() }
            });
            return true;
        });

        if (!verified) {
            return res.status(400).json({ error: "Invalid or expired verification code" });
        }

        const { token } = await createLoginSession({
            userId: user.id,
            organizationId: membership.organizationId,
            userAgent: req.get("user-agent") ?? null
        });
        
        setSessionCookie(res, token);

        return res.json({
            message: "Email verified successfully",
            user: {
                id: user.id,
                email: user.email,
                organizationId: membership.organizationId,
                organizationName:
                    membership.organization.name,
                workspaceType:
                    membership.organization.workspaceType,
                role: membership.role
            }
        });
    } catch (error) {
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2025"
        ) {
            return res.status(400).json({
                error: "Invalid or expired verification code"
            });
        }

        console.error("Email verification failed:", error);

        return res.status(500).json({
            error: "Could not verify email"
        });
    }
});

app.post("/auth/resend-verification",resendRateLimiter, async function(req, res) {
    const result = z.object({
        email: z.string().trim().email().max(254)
    }).safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: "Enter a valid email address"
        });
    }

    const responseMessage = {
        message:
            "If your account is awaiting verification, check your inbox. Wait one minute before requesting another code."
    };

    try {
        const user = await prisma.user.findUnique({
            where: {
                email: result.data.email.toLowerCase()
            },
            include: {
                emailVerificationToken: true
            }
        });

        if (!user || user.emailVerifiedAt !== null) {
            return res.json(responseMessage);
        }

        const existingCode =
            user.emailVerificationToken;

        if (
            existingCode &&
            Date.now() - existingCode.createdAt.getTime() <
                60 * 1000
        ) {
            return res.json(responseMessage);
        }

        const {
            code: verificationCode,
            codeHash
        } = createVerificationCode(user.email);

        const now = new Date();
        const expiresAt = new Date(
            now.getTime() + 10 * 60 * 1000
        );

        await prisma.emailVerificationToken.upsert({
            where: {
                userId: user.id
            },
            update: {
                tokenHash: codeHash,
                expiresAt: expiresAt,
                createdAt: now,
                attemptCount: 0
            },
            create: {
                userId: user.id,
                tokenHash: codeHash,
                expiresAt: expiresAt,
                attemptCount: 0
            }
        });

        try {
            await sendVerificationCodeEmail({
                recipientEmail: user.email,
                verificationCode: verificationCode
            });
        } catch (emailError) {
            console.error(
                "Verification-code delivery failed for user:",
                user.id,
                emailError instanceof Error
                    ? emailError.message
                    : "Unknown email error"
            );
        }

        return res.json(responseMessage);
    } catch (error) {
        console.error(
            "Could not process verification resend:",
            error
        );

        return res.status(500).json({
            error: "Could not process verification request"
        });
    }
});

app.post("/auth/login", loginRateLimiter, async function(req, res) {
    const result = z.object({
        email: z.string().trim().email().max(254),
        password: z.string().min(1),
        workspaceType: z.enum(["PERSONAL", "COMPANY"]).default("PERSONAL")
    }).safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: "A valid email, password and workspace type are required"
        });
    }

    try {
        const user = await prisma.user.findUnique({
            where: {
                email: result.data.email.toLowerCase()
            }
        });

        const passwordMatches = await bcrypt.compare(
            result.data.password,
            user?.passwordHash ?? DUMMY_HASH
        );

        if (!user || !passwordMatches) {
            return res.status(401).json({
                error: "Invalid email or password"
            });
        }

        if (user.emailVerifiedAt === null) {
            return res.status(403).json({
                error: "Verify your email address before signing in",
                code: "EMAIL_NOT_VERIFIED"
            });
        }

        const memberships = await prisma.organizationMembership.findMany({
            where: {
                userId: user.id,
                organization: {
                    workspaceType: result.data.workspaceType
                }
            },
            include: {
                organization: true
            },
            orderBy: {
                id: "asc"
            },
            take: 1
        });

        if (memberships.length === 0) {
            return res.status(403).json({
                error: `This account does not have a ${result.data.workspaceType.toLowerCase()} workspace`
            });
        }

        const membership = memberships[0];

        if (!membership) {
            return res.status(403).json({
                error: "No matching workspace was found"
            });
        }

        const { token, session } = await createLoginSession({
            userId: user.id,
            organizationId: membership.organizationId,
            userAgent: req.get("user-agent") ?? null
        });

        const credentialsStillCurrent = await prisma.user.count({
            where: {
                id: user.id,
                passwordHash: user.passwordHash
            }
        });
        
        if (credentialsStillCurrent === 0) {
            await prisma.session.update({
                where: { id: session.id },
                data: { revokedAt: new Date() }
            });
        
            return res.status(401).json({
                error: "Invalid email or password"
            });
        }
        
        setSessionCookie(res, token);

        return res.json({
            message: "Login successful",
            user: {
                id: user.id,
                email: user.email,
                organizationId: membership.organizationId,
                organizationName: membership.organization.name,
                workspaceType: membership.organization.workspaceType,
                role: membership.role
            }
        });
    } catch (error) {
        console.error("Login failed:", error);

        return res.status(500).json({
            error: "Could not sign in"
        });
    }
});

app.post(
    "/auth/logout",
    requireAuth,
    async function(req, res) {
        const sessionId = req.sessionId;

        if (!sessionId) {
            clearSessionCookie(res);

            return res.status(401).json({
                error: "Session not found"
            });
        }

        try {
            await prisma.session.updateMany({
                where: {
                    id: sessionId,
                    revokedAt: null
                },
                data: {
                    revokedAt: new Date()
                }
            });

            clearSessionCookie(res);

            return res.json({
                message: "Logout successful"
            });
        } catch (error) {
            console.error("Logout failed:", error);

            return res.status(500).json({
                error: "Could not sign out"
            });
        }
    }
);

app.post(
    "/auth/logout-all",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        try {
            await prisma.session.updateMany({
                where: {
                    userId: userId,
                    revokedAt: null
                },
                data: {
                    revokedAt: new Date()
                }
            });

            clearSessionCookie(res);

            return res.json({
                message: "Signed out from all devices"
            });
        } catch (error) {
            console.error(
                "Sign out from all devices failed:",
                error
            );

            return res.status(500).json({
                error:
                    "Could not sign out from all devices"
            });
        }
    }
);

app.get(
    "/auth/sessions",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;
        const currentSessionId = req.sessionId;

        if (userId === undefined || currentSessionId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        try {
            const sessions = await prisma.session.findMany({
                where: {
                    userId,
                    revokedAt: null,
                    expiresAt: {
                        gt: new Date()
                    }
                },
                orderBy: {
                    lastSeenAt: "desc"
                },
                select: {
                    id: true,
                    userAgent: true,
                    createdAt: true,
                    lastSeenAt: true,
                    expiresAt: true
                }
            });

            return res.json({
                data: sessions.map(function(session) {
                    return {
                        ...session,
                        isCurrent: session.id === currentSessionId
                    };
                })
            });
        } catch (error) {
            console.error("Loading sessions failed:", error);

            return res.status(500).json({
                error: "Could not load active sessions"
            });
        }
    }
);

app.delete(
    "/auth/sessions/:sessionId",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;
        const currentSessionId = req.sessionId;
        const sessionId = req.params.sessionId;

        if (userId === undefined || currentSessionId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        if (!sessionId) {
            return res.status(400).json({
                error: "Session ID is required"
            });
        }

        try {
            const result = await prisma.session.updateMany({
                where: {
                    id: sessionId,
                    userId,
                    revokedAt: null,
                    expiresAt: {
                        gt: new Date()
                    }
                },
                data: {
                    revokedAt: new Date()
                }
            });

            if (result.count === 0) {
                return res.status(404).json({
                    error: "Active session not found"
                });
            }

            const signedOutCurrentDevice =
                sessionId === currentSessionId;

            if (signedOutCurrentDevice) {
                clearSessionCookie(res);
            }

            return res.json({
                message: signedOutCurrentDevice
                    ? "Current device signed out"
                    : "Device signed out",
                signedOutCurrentDevice
            });
        } catch (error) {
            console.error("Revoking session failed:", error);

            return res.status(500).json({
                error: "Could not sign out this device"
            });
        }
    }
);

app.get("/auth/me", requireAuth, async function(req, res) {
    const userId = req.userId;
    const organizationId = req.organizationId;

    if (userId === undefined || organizationId === undefined) {
        return res.status(401).json({
            error: "Please sign in again"
        });
    }

    try {
        const membership = await prisma.organizationMembership.findFirst({
            where: {
                userId: userId,
                organizationId: organizationId
            },
            include: {
                user: true,
                organization: true
            }
        });

        if (!membership) {
            return res.status(401).json({
                error: "Your workspace access is no longer available"
            });
        }

        return res.json({
            id: membership.user.id,
            email: membership.user.email,
            organizationId: membership.organizationId,
            organizationName: membership.organization.name,
            workspaceType: membership.organization.workspaceType,
            role: membership.role
        });
    } catch (error) {
        console.error("Could not load authenticated user:", error);

        return res.status(500).json({
            error: "Could not load your account"
        });
    }
});

app.get("/auth/workspaces", requireAuth, async function(req, res) {
    const userId = req.userId;

    if (!userId) {
        return res.status(401).json({
            error: "Authentication required"
        });
    }

    try {
        const memberships =
            await prisma.organizationMembership.findMany({
                where: { userId },
                select: {
                    organizationId: true,
                    role: true,
                    organization: {
                        select: {
                            name: true,
                            workspaceType: true
                        }
                    }
                },
                orderBy: {
                    id: "asc"
                }
            });

        return res.json({
            workspaces: memberships.map(membership => ({
                organizationId: membership.organizationId,
                organizationName: membership.organization.name,
                workspaceType: membership.organization.workspaceType,
                role: membership.role
            }))
        });
    } catch (error) {
        console.error("Could not load workspaces:", error);

        return res.status(500).json({
            error: "Could not load your workspaces"
        });
    }
});

app.post(
    "/auth/switch-workspace",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;
        const sessionId = req.sessionId;

        if (!userId || !sessionId) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        const result = z.object({
            organizationId: z.number().int().positive()
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid organization ID is required"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        userId,
                        organizationId: result.data.organizationId
                    },
                    include: {
                        user: true,
                        organization: true
                    }
                });

            if (!membership) {
                return res.status(403).json({
                    error: "You do not belong to this organization"
                });
            }

            const token = await switchLoginSession({
                userId,
                sessionId,
                organizationId: membership.organizationId
            });

            if (!token) {
                return res.status(401).json({
                    error: "Your session has expired. Please sign in again."
                });
            }

            setSessionCookie(res, token);

            return res.json({
                message: "Workspace switched successfully",
                user: {
                    id: membership.user.id,
                    email: membership.user.email,
                    organizationId: membership.organizationId,
                    organizationName: membership.organization.name,
                    workspaceType: membership.organization.workspaceType,
                    role: membership.role
                }
            });

        } catch (error) {
            console.error("Workspace switching failed:", error);

            return res.status(500).json({
                error: "Could not switch workspace"
            });
        }
    }
);

app.get("/invitations/preview", async function(req, res) {
    const token = req.query.token;

    if (
        typeof token !== "string" ||
        !/^[a-f0-9]{64}$/i.test(token)
    ) {
        return res.status(400).json({
            error: "A valid invitation token is required"
        });
    }

    try {
        const tokenHash = createHash("sha256")
            .update(token)
            .digest("hex");

        const invitation =
            await prisma.organizationInvitation.findUnique({
                where: { tokenHash },
                include: {
                    organization: {
                        select: {
                            id: true,
                            name: true
                        }
                    }
                }
            });

        if (!invitation) {
            return res.status(404).json({
                error: "Invitation not found"
            });
        }

        const unavailable =
            invitation.expiresAt <= new Date() ||
            invitation.acceptedAt !== null ||
            invitation.declinedAt !== null ||
            invitation.revokedAt !== null;

        if (unavailable) {
            return res.status(410).json({
                error: "This invitation has expired or is no longer available"
            });
        }

        const [localPart = "", domain] = invitation.email.split("@");

        const maskedEmail = domain
            ? `${localPart.slice(0, 1)}***@${domain}`
            : "***";

            return res.json({
                invitation: {
                    id: invitation.id,
                    organizationName: invitation.organization.name,
                    role: invitation.role,
                    email: maskedEmail,
                    expiresAt: invitation.expiresAt
                }
            });
    } catch (error) {
        console.error("Invitation preview failed:", error);

        return res.status(500).json({
            error: "Could not load invitation"
        });
    }
});

app.post("/organizations", requireAuth, async function(req, res){
    const userId = req.userId;

    if (userId === undefined){
        return res.status(401).json({
            error: "Authentication required"
        });
    }

    const result = z.object({
        name: z.string().trim().min(1).max(120),
        workspaceType: z.enum(["PERSONAL", "COMPANY"]).default("PERSONAL")
    }).safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: "Organization name must contain 1-120 characters"
        });
    }

    try {
        const organization = await prisma.organization.create({
            data: {
                name: result.data.name,
                workspaceType: result.data.workspaceType,
                memberships: {
                    create: {
                        userId: userId,
                        role: "OWNER"
                    }
                }
            }
        });

        return res.status(201).json({
            data: organization
        });
    } catch (error) {
        console.error("Organization creation failed:", error);

        return res.status(500).json({
            error: "Could not create organization"
        });
    }
});

app.get("/organizations", requireAuth, async function(req, res){
    const userId = req.userId;

    if (userId === undefined) {
        return res.status(401).json({
            error: "Authentication required"
        });
    }

    try {
        const memberships = await prisma.organizationMembership.findMany({
            where: {
                userId: userId
            },
            include:{
                organization: true
            },
            orderBy: {
                id: "asc"
            }
        });

        return res.json({
            data: memberships.map(function(membership){
                return {
                    id: membership.organization.id,
                    name: membership.organization.name,
                    role: membership.role,
                    workspaceType: membership.organization.workspaceType
                };
            })
        });
    } catch (error) {
        console.error("Could not load organizations:", error);

        return res.status(500).json({
            error: "Could not load organizations"
        });
    }
});

app.get(
    "/organizations/members",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (!organizationId) {
            return res.status(400).json({
                error: "Organization context is required"
            });
        }

        try {
            const members =
                await prisma.organizationMembership.findMany({
                    where: {
                        organizationId
                    },
                    select: {
                        id: true,
                        userId: true,
                        role: true,
                        createdAt: true,
                        user: { select: { id: true, email: true } },
                        staffPermissions: { select: { module: true, level: true } }
                    },
                    orderBy: {
                        createdAt: "asc"
                    }
                });

            return res.json({
                members
            });
        } catch (error) {
            console.error("Could not load organization members:", error);

            return res.status(500).json({
                error: "Could not load organization members"
            });
        }
    }

);

app.put(
    "/organizations/members/:userId/permissions",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const targetUserId = Number(req.params.userId);

        const result = staffPermissionSchema.safeParse(req.body);

        if (
            !organizationId ||
            !Number.isInteger(targetUserId) ||
            targetUserId <= 0 ||
            targetUserId > 2147483647 ||
            !result.success
        ) {
            return res.status(400).json({
                error: "Valid member and permission details are required"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        organizationId,
                        userId: targetUserId,
                        role: "STAFF"
                    }
                });

            if (!membership) {
                return res.status(404).json({
                    error: "Staff member not found"
                });
            }

            const permission =
                await prisma.staffModulePermission.upsert({
                    where: {
                        membershipId_module: {
                            membershipId: membership.id,
                            module: result.data.module
                        }
                    },
                    create: {
                        membershipId: membership.id,
                        module: result.data.module,
                        level: result.data.level
                    },
                    update: {
                        level: result.data.level
                    }
                });

            return res.json({
                message: "Staff permission updated successfully",
                permission
            });
        } catch (error) {
            console.error("Could not update staff permission:", error);

            return res.status(500).json({
                error: "Could not update staff permission"
            });
        }
    }
);

app.delete(
    "/organizations/members/:userId/permissions/:module",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const targetUserId = Number(req.params.userId);

        const module = z.enum([
            "PROPERTIES",
            "RENTERS",
            "LEASES",
            "PAYMENTS",
            "ARREARS"
        ]).safeParse(req.params.module);

        if (
            !organizationId ||
            !Number.isInteger(targetUserId) ||
            targetUserId <= 0 ||
            targetUserId > 2147483647 ||
            !module.success
        ) {
            return res.status(400).json({
                error: "Valid member and module details are required"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        organizationId,
                        userId: targetUserId,
                        role: "STAFF"
                    },
                    select: {
                        id: true
                    }
                });

            if (!membership) {
                return res.status(404).json({
                    error: "Staff member not found"
                });
            }

            const deleted =
                await prisma.staffModulePermission.deleteMany({
                    where: {
                        membershipId: membership.id,
                        module: module.data
                    }
                });

            if (deleted.count === 0) {
                return res.status(404).json({
                    error: "Staff module permission not found"
                });
            }

            return res.json({
                message: "Staff module permission revoked successfully"
            });

        } catch (error) {
            console.error("Could not revoke staff permission:", error);

            return res.status(500).json({
                error: "Could not revoke staff permission"
            });
        }
    }
);

app.patch(
    "/organizations/members/:userId/role",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const targetUserId = Number(req.params.userId);

        const result = z.object({
            role: z.enum(["PROPERTY_MANAGER", "STAFF"])
        }).safeParse(req.body);

        if (
            !organizationId ||
            !Number.isInteger(targetUserId) ||
            targetUserId <= 0 ||
            targetUserId > 2147483647 ||
            !result.success
        ) {
            return res.status(400).json({
                error: "A valid member and role are required"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        organizationId,
                        userId: targetUserId
                    }
                });

            if (!membership) {
                return res.status(404).json({
                    error: "Organization member not found"
                });
            }

            if (membership.role === "OWNER") {
                return res.status(403).json({
                    error: "The organization owner's role cannot be changed here"
                });
            }

            const [, updated] = await prisma.$transaction([
                prisma.staffModulePermission.deleteMany({
                    where: { membershipId: membership.id }
                }),
                prisma.organizationMembership.update({
                    where: { id: membership.id },
                    data: { role: result.data.role }
                })
            ]);

            return res.json({
                message: "Member role updated successfully",
                member: updated
            });
        } catch (error) {
            console.error("Could not update member role:", error);

            return res.status(500).json({
                error: "Could not update member role"
            });
        }
    }
);

app.delete(
    "/organizations/members/:userId",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const targetUserId = Number(req.params.userId);

        if (
            !organizationId ||
            !Number.isInteger(targetUserId) ||
            targetUserId <= 0 ||
            targetUserId > 2147483647
        ) {
            return res.status(400).json({
                error: "A valid member ID is required"
            });
        }

        if (targetUserId === req.userId) {
            return res.status(400).json({
                error: "You cannot remove yourself as the organization owner"
            });
        }

        try {
            const membership =
                await prisma.organizationMembership.findFirst({
                    where: {
                        organizationId,
                        userId: targetUserId
                    }
                });

            if (!membership) {
                return res.status(404).json({
                    error: "Organization member not found"
                });
            }

            if (membership.role === "OWNER") {
                return res.status(403).json({
                    error: "The organization owner cannot be removed"
                });
            }

            await prisma.$transaction(async (tx) => {
                await tx.session.updateMany({
                    where: {
                        userId: targetUserId,
                        organizationId,
                        revokedAt: null
                    },
                    data: {
                        revokedAt: new Date()
                    }
                });
            
                await tx.organizationMembership.delete({
                    where: {
                        id: membership.id
                    }
                });
            });

            return res.json({
                message: "Member removed successfully"
            });
        } catch (error) {
            console.error("Could not remove organization member:", error);

            return res.status(500).json({
                error: "Could not remove organization member"
            });
        }
    }
);

app.get(
    "/invitations/pending",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;

    if (!userId) {
        return res.status(401).json({
            error: "Authentication required"
        });
    }

try {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true }
    });

    if (!user) {
        return res.status(404).json({
            error: "User not found"
        });
    }

    const invitations = await prisma.organizationInvitation.findMany({
        where: {
            email: {
                equals: user.email,
                mode: "insensitive"
            },
            acceptedAt: null,
            declinedAt: null,
            revokedAt: null,
            expiresAt: {
                gt: new Date()
            }
        },
        select: {
            id: true,
            email: true,
            role: true,
            expiresAt: true,
            createdAt: true,
            organization: {
                select: {
                    id: true,
                    name: true
                }
            }
        },
        orderBy: {
            createdAt: "desc"
        }
    });

        return res.json({ invitations });

        } catch (error) {
            console.error("Error fetching pending invitations:", error);

            return res.status(500).json({
                error: "Failed to fetch invitations"
            });
        }
    }
);

app.post(
    "/organizations/invitations",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER"),
    async function(req, res) {
        const userId = req.userId;
        const organizationId = req.organizationId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        const result = z.object({
            email: z.string().trim().email().max(254),
            role: z.enum(["PROPERTY_MANAGER", "STAFF"])
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid email and organization role are required"
            });
        }

        const email = result.data.email.toLowerCase();

        
try {
    const token = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256")
        .update(token)
        .digest("hex");

    const expiresAt = new Date(
        Date.now() + 24 * 60 * 60 * 1000
    );

    const invitation = await prisma.$transaction(
        async (tx) => {
            const existingMembership =
                await tx.organizationMembership.findFirst({
                    where: {
                        organizationId,
                        user: { email }
                    }
                });

            if (existingMembership) {
                throw new Error("ALREADY_A_MEMBER");
            }

            const now = new Date();

            const existingInvitation =
                await tx.organizationInvitation.findFirst({
                    where: {
                        organizationId,
                        email,
                        acceptedAt: null,
                        declinedAt: null,
                        revokedAt: null,
                        expiresAt: { gt: now }
                    }
                });

            if (existingInvitation) {
                throw new Error("INVITATION_ALREADY_EXISTS");
            }

            return await tx.organizationInvitation.create({
                data: {
                    organizationId,
                    invitedById: userId,
                    email,
                    role: result.data.role,
                    tokenHash,
                    expiresAt
                },
                include: {
                    organization: {
                        select: { name: true }
                    }
                }
            });
        },
        {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable   
        }
    );

    const invitationUrl = new URL(
        "/accept-invitation",
        process.env.FRONTEND_URL || "http://localhost:5173"
    );

    invitationUrl.searchParams.set("token", token);

    return res.status(201).json({
        message: "Invitation created successfully",
        invitation: {
            id: invitation.id,
            email: invitation.email,
            role: invitation.role,
            organization: invitation.organization.name,
            expiresAt: invitation.expiresAt,
            invitationUrl: invitationUrl.href
        }
    });

} catch (error) {
    if (error instanceof Error) {
        if (error.message === "ALREADY_A_MEMBER") {
            return res.status(409).json({
                error: "This user already belongs to the organization"
            });
        }

        if (error.message === "INVITATION_ALREADY_EXISTS") {
            return res.status(409).json({
                error: "An active invitation already exists for this email"
            });
        }
    }

    if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
    ) {
        return res.status(409).json({
            error: "Another invitation request conflicted with this one. Please try again."
        });
    }

    console.error("Invitation creation failed:", error);

    return res.status(500).json({
        error: "Could not create invitation"
    });
}

    }
);

app.get(
    "/organizations/invitations",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        try {
            const invitations =
                await prisma.organizationInvitation.findMany({
                    where: {
                        organizationId
                    },
                    select: {
                        id: true,
                        email: true,
                        role: true,
                        expiresAt: true,
                        createdAt: true,
                        acceptedAt: true,
                        declinedAt: true,
                        revokedAt: true
                    },
                    orderBy: {
                        createdAt: "desc"
                    }
                });

            const now = new Date();

            const data = invitations.map((invitation) => ({
                ...invitation,
                status: invitation.acceptedAt
                    ? "ACCEPTED"
                    : invitation.declinedAt
                      ? "DECLINED"
                      : invitation.revokedAt
                        ? "REVOKED"
                        : invitation.expiresAt <= now
                          ? "EXPIRED"
                          : "PENDING"
            }));

            return res.status(200).json({ data });
        } catch (error) {
            console.error("Invitation listing failed:", error);

            return res.status(500).json({
                error: "Could not load organization invitations"
            });
        }
    }
);

app.delete(
    "/organizations/invitations/:id",
    requireAuth,
    requireOrganization,
    requireCompanyWorkspace,
    requireOrganizationRoles("OWNER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const invitationId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        if (
            !Number.isSafeInteger(invitationId) ||
            invitationId <= 0 || invitationId > 2147483647 || invitationId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid invitation ID"
            });
        }

        try {
            const now = new Date();

            const revoked = await prisma.organizationInvitation.updateMany({
                where: {
                    id: invitationId,
                    organizationId,
                    acceptedAt: null,
                    declinedAt: null,
                    revokedAt: null,
                    expiresAt: {
                        gt: now
                    }
                },
                data: {
                    revokedAt: now
                }
            });

            if (revoked.count !== 1) {
                return res.status(404).json({
                    error: "Active invitation not found"
                });
            }

            return res.status(200).json({
                message: "Invitation revoked successfully"
            });
        } catch (error) {
            console.error("Invitation revocation failed:", error);

            return res.status(500).json({
                error: "Could not revoke invitation"
            });
        }
    }
);

app.post(
    "/invitations/accept",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        const result = z.object({
            token: z.string().regex(/^[a-f0-9]{64}$/i)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid invitation token is required"
            });
        }

        const tokenHash = createHash("sha256")
            .update(result.data.token)
            .digest("hex");

        try {
            const accepted = await prisma.$transaction(
                async function(tx) {
                    const user = await tx.user.findUnique({
                        where: { id: userId },
                        select: { email: true }
                    });

                    if (!user) {
                        return null;
                    }

                    const invitation =
                        await tx.organizationInvitation.findFirst({
                            where: {
                                tokenHash,
                                email: user.email,
                                acceptedAt: null,
                                declinedAt: null,
                                revokedAt: null,
                                expiresAt: {
                                    gt: new Date()
                                }
                            }
                        });

                    if (!invitation) {
                        return null;
                    }

                    const claim =
                        await tx.organizationInvitation.updateMany({
                            where: {
                                id: invitation.id,
                                acceptedAt: null,
                                declinedAt: null,
                                revokedAt: null,
                                expiresAt: {
                                    gt: new Date()
                                }
                            },
                            data: {
                                acceptedAt: new Date()
                            }
                        });

                    if (claim.count !== 1) {
                        return null;
                    }

                    await tx.organizationMembership.create({
                        data: {
                            userId,
                            organizationId: invitation.organizationId,
                            role: invitation.role
                        }
                    });

                    return {
                        organizationId: invitation.organizationId,
                        role: invitation.role
                    };
                }
            );

            if (!accepted) {
                return res.status(400).json({
                    error: "Invitation is invalid, expired, or unavailable"
                });
            }

            return res.json({
                message: "Invitation accepted successfully",
                data: accepted
            });

        } catch (error) {
            if (
                typeof error === "object" &&
                error !== null &&
                "code" in error &&
                error.code === "P2002"
            ) {
                return res.status(409).json({
                    error: "You are already a member of this organization"
                });
            }
        
            console.error("Invitation acceptance failed:", error);
        
            return res.status(500).json({
                error: "Could not accept invitation"
            });
        }
    }
);

app.post(
    "/invitations/:id/accept",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        const invitationId = Number(req.params.id);

        if (!Number.isInteger(invitationId) || invitationId <= 0 || invitationId > 2147483647 || invitationId > 2147483647) {
            return res.status(400).json({
                error: "Invalid invitation ID"
            });
        }

        try {
            const accepted = await prisma.$transaction(async function(tx) {
                const user = await tx.user.findUnique({
                    where: { id: userId },
                    select: { email: true }
                });

                if (!user) {
                    return null;
                }

                const invitation = await tx.organizationInvitation.findFirst({
                    where: {
                        id: invitationId,
                        email: {
                            equals: user.email,
                            mode: "insensitive"
                        },
                        acceptedAt: null,
                        declinedAt: null,
                        revokedAt: null,
                        expiresAt: {
                            gt: new Date()
                        }
                    }
                });

                if (!invitation) {
                    return null;
                }

                const claim = await tx.organizationInvitation.updateMany({
                    where: {
                        id: invitation.id,
                        acceptedAt: null,
                        declinedAt: null,
                        revokedAt: null,
                        expiresAt: {
                            gt: new Date()
                        }
                    },
                    data: {
                        acceptedAt: new Date()
                    }
                });

                if (claim.count !== 1) {
                    return null;
                }

                await tx.organizationMembership.create({
                    data: {
                        userId,
                        organizationId: invitation.organizationId,
                        role: invitation.role
                    }
                });

                return {
                    organizationId: invitation.organizationId,
                    role: invitation.role
                };
            });

            if (!accepted) {
                return res.status(400).json({
                    error: "Invitation is invalid, expired, or unavailable"
                });
            }

            return res.json({
                message: "Invitation accepted successfully",
                data: accepted
            });

        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === "P2002"
            ) {
                return res.status(409).json({
                    error: "You are already a member of this organization"
                });
            }

            console.error("Invitation acceptance failed:", error);

            return res.status(500).json({
                error: "Could not accept invitation"
            });
        }
    }
);

app.post(
    "/invitations/:id/decline",
    requireAuth,
    async function(req, res) {
        const userId = req.userId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        const invitationId = Number(req.params.id);

        if (!Number.isInteger(invitationId) || invitationId <= 0 || invitationId > 2147483647 || invitationId > 2147483647) {
            return res.status(400).json({
                error: "Invalid invitation ID"
            });
        }

        try {
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { email: true }
            });

            if (!user) {
                return res.status(404).json({
                    error: "User not found"
                });
            }

            const result = await prisma.organizationInvitation.updateMany({
                where: {
                    id: invitationId,
                    email: {
                        equals: user.email,
                        mode: "insensitive"
                    },
                    acceptedAt: null,
                    declinedAt: null,
                    revokedAt: null,
                    expiresAt: {
                        gt: new Date()
                    }
                },
                data: {
                    declinedAt: new Date()
                }
            });

            if (result.count !== 1) {
                return res.status(400).json({
                    error: "Invitation is invalid, expired, or unavailable"
                });
            }

            return res.json({
                message: "Invitation declined successfully"
            });

        } catch (error) {
            console.error("Invitation decline failed:", error);

            return res.status(500).json({
                error: "Could not decline invitation"
            });
        }
    }
);

app.get(
    "/properties",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER", "VERIFIER"),
    async function(req, res) {
    const organizationId = req.organizationId;

    if (organizationId === undefined) {
        return res.status(403).json({
            error: "Organization access required"
        });
    }

    try {
        const properties = await prisma.property.findMany({
            where: {
                organizationId: organizationId
            },
            orderBy: {
                id: "asc"
            }
        });

        return res.json({
            data: properties
        });
    } catch (error) {
        console.error("Could not load properties:", error);

        return res.status(500).json({
            error: "Could not load properties"
        });
    }
});

app.post(
    "/properties",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER"),
    async function(req, res) {
        const userId = req.userId;
        const organizationId = req.organizationId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        const result = z.object({
            name: z.string().trim().min(1).max(120)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "Property name must contain 1-120 characters"
            });
        }

        try {
            const property = await prisma.property.create({
                data: {
                    name: result.data.name,
                    userId: userId,
                    organizationId: organizationId
                }
            });

            return res.status(201).json({
                data: property
            });
        } catch (error) {
            console.error("Could not create property:", error);

            return res.status(500).json({
                error: "Could not create property"
            });
        }
    }
);

app.patch(
    "/properties/:id",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const propertyId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        if (
            !Number.isInteger(propertyId) ||
            propertyId <= 0 ||
            propertyId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid property ID"
            });
        }

        const result = z.object({
            name: z.string().trim().min(1).max(120)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "Property name must contain 1-120 characters"
            });
        }

        try {
            const updateResult = await prisma.property.updateMany({
                where: {
                    id: propertyId,
                    organizationId: organizationId
                },
                data: {
                    name: result.data.name
                }
            });

            if (updateResult.count === 0) {
                return res.status(404).json({
                    error: "Property not found"
                });
            }

            const updatedProperty = await prisma.property.findFirst({
                where: {
                    id: propertyId,
                    organizationId: organizationId
                }
            });

            return res.json({
                data: updatedProperty
            });
        } catch (error) {
            console.error("Could not update property:", error);

            return res.status(500).json({
                error: "Could not update property"
            });
        }
    }
);

app.delete(
    "/properties/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const propertyId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Organization access required"
            });
        }

        if (
            !Number.isInteger(propertyId) ||
            propertyId <= 0 ||
            propertyId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid property ID"
            });
        }

        try {
            const leaseCount = await prisma.lease.count({
                where: {
                    unit: {
                        propertyId,
                        property: { organizationId }
                    }
                }
            });

            if (leaseCount > 0) {
                return res.status(409).json({
                    error: "This property has units with lease history, so it can't be deleted."
                });
            }

            const deleteResult = await prisma.property.deleteMany({
                where: {
                    id: propertyId,
                    organizationId: organizationId
                }
            });

            if (deleteResult.count === 0) {
                return res.status(404).json({
                    error: "Property not found"
                });
            }

            return res.json({
                data: {
                    message: "Property deleted"
                }
            });
        } catch (error) {
            console.error("Could not delete property:", error);

            return res.status(500).json({
                error: "Could not delete property"
            });
        }
    }
);

app.get(
    "/units",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        try {
            const units = await prisma.unit.findMany({
                where: {
                    property: {
                        organizationId: organizationId
                    }
                },
                include: {
                    property: true
                },
                orderBy: {
                    id: "asc"
                }
            });

            return res.json({
                data: units
            });
        } catch (error) {
            console.error("Could not load units:", error);

            return res.status(500).json({
                error: "Could not load units"
            });
        }
    }
);

app.post(
    "/units",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        const result = z.object({
            number: z.string().trim().min(1).max(50),
            propertyId: z.coerce.number()
                .int()
                .positive()
                .max(2147483647)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid unit number and property are required"
            });
        }

        try {
            const property = await prisma.property.findFirst({
                where: {
                    id: result.data.propertyId,
                    organizationId: organizationId
                }
            });

            if (!property) {
                return res.status(404).json({
                    error: "Property not found in this workspace"
                });
            }

            const unit = await prisma.unit.create({
                data: {
                    number: result.data.number,
                    propertyId: property.id
                }
            });

            return res.status(201).json({
                data: unit
            });
        } catch (error) {
            console.error("Could not create unit:", error);

            return res.status(500).json({
                error: "Could not create unit"
            });
        }
    }
);

app.get(
    "/maintenance",
    requireAuth,
    requireOrganization,
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        try {
            const requests = await prisma.maintenance.findMany({
                where: {
                    unit: {
                        property: {
                            organizationId: organizationId
                        }
                    }
                },
                include: {
                    unit: {
                        include: {
                            property: true
                        }
                    }
                },
                orderBy: {
                    createdAt: "desc"
                }
            });

            return res.json({
                data: requests
            });
        } catch (error) {
            console.error("Could not load maintenance requests:", error);

            return res.status(500).json({
                error: "Could not load maintenance requests"
            });
        }
    }
);

app.post(
    "/maintenance",
    requireAuth,
    requireOrganization,
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        const result = z.object({
            unitId: z.coerce.number()
                .int()
                .positive()
                .max(2147483647),
            title: z.string().trim().min(1).max(120),
            description: z.string().trim().min(1).max(2000)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid unit, title and description are required"
            });
        }

        try {
            const unit = await prisma.unit.findFirst({
                where: {
                    id: result.data.unitId,
                    property: {
                        organizationId: organizationId
                    }
                }
            });

            if (!unit) {
                return res.status(404).json({
                    error: "Unit not found in this workspace"
                });
            }

            const request = await prisma.maintenance.create({
                data: {
                    unitId: unit.id,
                    title: result.data.title,
                    description: result.data.description
                }
            });

            return res.status(201).json({
                data: request
            });
        } catch (error) {
            console.error("Could not create maintenance request:", error);

            return res.status(500).json({
                error: "Could not create maintenance request"
            });
        }
    }
);

app.patch(
    "/maintenance/:id",
    requireAuth,
    requireOrganization,
    async function(req, res) {
        const organizationId = req.organizationId;
        const requestId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(requestId) ||
            requestId <= 0 ||
            requestId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid maintenance request ID"
            });
        }

        const result = z.enum([
            "OPEN",
            "IN_PROGRESS",
            "COMPLETED"
        ]).safeParse(req.body?.status);

        if (!result.success) {
            return res.status(400).json({
                error: "Status must be OPEN, IN_PROGRESS or COMPLETED"
            });
        }

        try {
            const updateResult = await prisma.maintenance.updateMany({
                where: {
                    id: requestId,
                    unit: {
                        property: {
                            organizationId: organizationId
                        }
                    }
                },
                data: {
                    status: result.data
                }
            });

            if (updateResult.count === 0) {
                return res.status(404).json({
                    error: "Maintenance request not found"
                });
            }

            return res.json({
                data: {
                    id: requestId,
                    status: result.data
                }
            });
        } catch (error) {
            console.error("Could not update maintenance status:", error);

            return res.status(500).json({
                error: "Could not update maintenance status"
            });
        }
    }
);

app.patch(
    "/units/:id",
    requireAuth,
    requireOrganization,
    requireStaffModule("PROPERTIES", "RECORDER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const unitId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(unitId) ||
            unitId <= 0 ||
            unitId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid unit ID"
            });
        }

        const result = z.object({
            number: z.string().trim().min(1).max(50)
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid unit number is required"
            });
        }

        try {
            const updateResult = await prisma.unit.updateMany({
                where: {
                    id: unitId,
                    property: {
                        organizationId: organizationId
                    }
                },
                data: {
                    number: result.data.number
                }
            });

            if (updateResult.count === 0) {
                return res.status(404).json({
                    error: "Unit not found"
                });
            }

            const updatedUnit = await prisma.unit.findFirst({
                where: {
                    id: unitId,
                    property: {
                        organizationId: organizationId
                    }
                }
            });

            return res.json({
                data: updatedUnit
            });
        } catch (error) {
            console.error("Could not update unit:", error);

            return res.status(500).json({
                error: "Could not update unit"
            });
        }
    }
);

app.delete(
    "/units/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const unitId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(unitId) ||
            unitId <= 0 ||
            unitId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid unit ID"
            });
        }

        try {
            const leaseCount = await prisma.lease.count({
                where: {
                    unitId,
                    unit: { property: { organizationId } }
                }
            });

            if (leaseCount > 0) {
                return res.status(409).json({
                    error: "This unit has lease history, so it can't be deleted."
                });
            }

            const deleteResult = await prisma.unit.deleteMany({
                where: {
                    id: unitId,
                    property: {
                        organizationId: organizationId
                    }
                }
            });

            if (deleteResult.count === 0) {
                return res.status(404).json({
                    error: "Unit not found"
                });
            }

            return res.json({
                data: {
                    message: "Unit deleted"
                }
            });
        } catch (error) {
            console.error("Could not delete unit:", error);

            return res.status(500).json({
                error: "Could not delete unit"
            });
        }
    }
);

app.get(
    "/renters",
    requireAuth,
    requireOrganization,
    requireStaffModule("RENTERS", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        try {
            const renters = await prisma.renter.findMany({
                where: {
                    isArchived: false,
                    organizationId: organizationId
                },
                orderBy: {
                    id: "asc"
                }
            });

            return res.json({
                data: renters
            });
        } catch (error) {
            console.error("Could not load renters:", error);

            return res.status(500).json({
                error: "Could not load renters"
            });
        }
    }
);

app.get(
    "/renters/archived",
    requireAuth,
    requireOrganization,
     requireStaffModule("RENTERS", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        try {
            const renters = await prisma.renter.findMany({
                where: {
                    isArchived: true,
                    organizationId: organizationId
                },
                orderBy: {
                    id: "asc"
                }
            });

            return res.json({
                data: renters
            });
        } catch (error) {
            console.error("Could not load archived renters:", error);

            return res.status(500).json({
                error: "Could not load archived renters"
            });
        }
    }
);

app.post(
    "/renters",
    requireAuth,
    requireOrganization,
    requireStaffModule("RENTERS", "RECORDER"),
    async function(req, res) {
        const userId = req.userId;
        const organizationId = req.organizationId;

        if (userId === undefined) {
            return res.status(401).json({
                error: "Authentication required"
            });
        }

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        const result = renterSchema.safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "Enter a renter name and a valid receipt email address, or leave the email blank."
            });
        }

        try {
            const renter = await prisma.renter.create({
                data: {
                    name: result.data.name,
                    email: result.data.email ?? null,
                    userId: userId,
                    organizationId: organizationId
                }
            });

            return res.status(201).json({
                data: renter
            });
        } catch (error) {
            console.error("Could not create renter:", error);

            return res.status(500).json({
                error: "Could not create renter"
            });
        }
    }
);

app.patch(
    "/renters/:id",
    requireAuth,
    requireOrganization,
    requireStaffModule("RENTERS", "RECORDER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const renterId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(renterId) ||
            renterId <= 0 ||
            renterId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid renter ID"
            });
        }

        const result = renterSchema.safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "Enter a renter name and a valid receipt email address, or leave the email blank."
            });
        }

        try {
            const updateResult = await prisma.renter.updateMany({
                where: {
                    id: renterId,
                    organizationId: organizationId
                },
                data: {
                    name: result.data.name,
                    ...(result.data.email !== undefined
                        ? { email: result.data.email }
                        : {})
                }
            });

            if (updateResult.count === 0) {
                return res.status(404).json({
                    error: "Renter not found"
                });
            }

            const updatedRenter = await prisma.renter.findFirst({
                where: {
                    id: renterId,
                    organizationId: organizationId
                }
            });

            return res.json({
                data: updatedRenter
            });
        } catch (error) {
            console.error("Could not update renter:", error);

            return res.status(500).json({
                error: "Could not update renter"
            });
        }
    }
);

app.patch(
    "/renters/:id/restore",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const renterId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(renterId) ||
            renterId <= 0 ||
            renterId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid renter ID"
            });
        }

        try {
            const restoreResult = await prisma.renter.updateMany({
                where: {
                    id: renterId,
                    organizationId: organizationId,
                    isArchived: true
                },
                data: {
                    isArchived: false
                }
            });

            if (restoreResult.count === 0) {
                return res.status(404).json({
                    error: "Archived renter not found"
                });
            }

            const restoredRenter = await prisma.renter.findFirst({
                where: {
                    id: renterId,
                    organizationId: organizationId
                }
            });

            return res.json({
                data: restoredRenter
            });
        } catch (error) {
            console.error("Could not restore renter:", error);

            return res.status(500).json({
                error: "Could not restore renter"
            });
        }
    }
);

app.delete(
    "/renters/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const renterId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(renterId) ||
            renterId <= 0 ||
            renterId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid renter ID"
            });
        }

        try {
            const archiveResult = await prisma.renter.updateMany({
                where: {
                    id: renterId,
                    organizationId: organizationId,
                    isArchived: false
                },
                data: {
                    isArchived: true
                }
            });

            if (archiveResult.count === 0) {
                return res.status(404).json({
                    error: "Active renter not found"
                });
            }

            return res.json({
                data: {
                    message: "Renter archived"
                }
            });
        } catch (error) {
            console.error("Could not archive renter:", error);

            return res.status(500).json({
                error: "Could not archive renter"
            });
        }
    }
);

app.get(
    "/leases",
    requireAuth,
    requireOrganization,
    requireStaffModule("LEASES", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        const includeEnded = req.query.include === "ended";

        try {
            const leases = await prisma.lease.findMany({
                where: {
                    ...(includeEnded ? {} : { status: "ACTIVE" as const }),
                    renter: {
                        organizationId: organizationId
                    },
                    unit: {
                        property: {
                            organizationId: organizationId
                        }
                    }
                },
                include: {
                    renter: true,
                    unit: {
                        include: {
                            property: true
                        }
                    }
                },
                orderBy: {
                    id: "asc"
                }
            });

            return res.json({
                data: leases
            });
        } catch (error) {
            console.error("Could not load leases:", error);

            return res.status(500).json({
                error: "Could not load leases"
            });
        }
    }
);

app.post(
    "/leases",
    requireAuth,
    requireOrganization,
    requireStaffModule("LEASES", "RECORDER"),
    async function (req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({ error: "Workspace access required" });
        }

        const result = z.object({
            renterId: z.coerce.number().int().positive().max(2147483647),
            unitId: z.coerce.number().int().positive().max(2147483647),
            monthlyRent: z.coerce.number().int().positive().max(2147483647),
            firstRentDueOn: z.iso.date()
                .transform(value => new Date(`${value}T00:00:00.000Z`))
                .optional()
        }).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "Enter a valid renter, unit and monthly rent. Use YYYY-MM-DD for the first rent due date."
            });
        }

        const { renterId, unitId, monthlyRent, firstRentDueOn } = result.data;

        try {
            const [renter, unit] = await Promise.all([
                prisma.renter.findFirst({
                    where: { id: renterId, organizationId, isArchived: false },
                    select: { id: true }
                }),
                prisma.unit.findFirst({
                    where: { id: unitId, property: { organizationId } },
                    select: { id: true }
                })
            ]);

            if (!renter) {
                return res.status(404).json({
                    error: "Active renter not found in this workspace"
                });
            }

            if (!unit) {
                return res.status(404).json({
                    error: "Unit not found in this workspace"
                });
            }

            const existingActiveLease = await prisma.lease.findFirst({
                where: {
                    unitId: unit.id,
                    status: "ACTIVE"
                },
                select: {
                    id: true
                }
            });
            
            if (existingActiveLease) {
                return res.status(409).json({
                    error: "This unit already has an active lease"
                });
            }

            const lease = await prisma.lease.create({
                data: {
                    renterId: renter.id,
                    unitId: unit.id,
                    monthlyRent,
                    firstRentDueOn: result.data.firstRentDueOn?? null,
                    ...(result.data.firstRentDueOn
                        ? {
                              billingPeriods: {
                                  create: {
                                      ...getLeaseBillingDates(result.data.firstRentDueOn, 0),
                                      agreedRentUgx: result.data.monthlyRent,
                                  },
                              },
                          }
                : {}),
                }
            });

            return res.status(201).json({ data: lease });
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === "P2002"
            ) {
                return res.status(409).json({
                    error: "This unit already has an active lease"
                });
            }
        
            console.error("Could not create lease:", error);
            return res.status(500).json({ error: "Could not create lease" });
        }
    }
);

async function findLeaseForPaymentLink(token: string) {
    const parsed = z.string().uuid().safeParse(token);
    if (!parsed.success) return null;

    const link = await prisma.leasePaymentLink.findUnique({
        where: { token: parsed.data },
        select: {
            lease: {
                select: {
                    id: true,
                    status: true,
                    renterId: true,
                    monthlyRent: true,
                    firstRentDueOn: true,
                    renter: {
                        select: { isArchived: true, organizationId: true }
                    },
                    unit: {
                        select: {
                            number: true,
                            property: {
                                select: { name: true, organizationId: true }
                            }
                        }
                    }
                }
            }
        }
    });

    const lease = link?.lease;
    if (
        !lease ||
        lease.renter.isArchived ||
        lease.status !== "ACTIVE" ||
        lease.renter.organizationId === null ||
        lease.renter.organizationId !== lease.unit.property.organizationId
    ) {
        return null;
    }

    return lease;
}

app.get("/public/payment-links/:token", async (req, res) => {
    res.set("Cache-Control", "private, no-store");

    try {
        const lease = await findLeaseForPaymentLink(req.params.token);
        if (!lease) {
            return res.status(404).json({ error: "Payment link unavailable" });
        }

        const receipts = await prisma.rentReceipt.findMany({
            where: {
                payment: {
                    payout: { collection: { leaseId: lease.id } }
                }
            },
            select: {
                paymentId: true,
                paidVia: true,
                payment: { select: { amount: true, paymentDate: true } }
            },
            orderBy: [
                { payment: { paymentDate: "desc" } },
                { paymentId: "desc" }
            ]
        });

        return res.json({
            data: {
                propertyName: lease.unit.property.name,
                unitNumber: lease.unit.number,
                monthlyRentUgx: lease.monthlyRent,
                receipts: receipts.map(receipt => ({
                    id: receipt.paymentId,
                    amount: receipt.payment.amount,
                    paymentDate: receipt.payment.paymentDate,
                    paidVia: methodLabel[receipt.paidVia]
                }))
            }
        });
    } catch {
        return res.status(500).json({ error: "Could not load payment details" });
    }
});

app.get("/public/payment-links/:token/receipts/:id.pdf", async (req, res) => {
    res.set("Cache-Control", "private, no-store");

    const id = z.coerce.number().int().positive().max(2147483647)
        .safeParse(req.params.id);

    if (!id.success) {
        return res.status(404).json({ error: "Receipt unavailable" });
    }

    try {
        const lease = await findLeaseForPaymentLink(req.params.token);
        if (!lease) {
            return res.status(404).json({ error: "Receipt unavailable" });
        }

        const receipt = await prisma.rentReceipt.findFirst({
            where: {
                paymentId: id.data,
                payment: {
                    payout: {
                        collection: {
                            leaseId: lease.id,
                            lease: {
                                paymentLink: { token: req.params.token },
                                renter: { isArchived: false }
                            }
                        }
                    }
                }
            },
            select: { pdf: true }
        });

        if (!receipt) {
            return res.status(404).json({ error: "Receipt unavailable" });
        }

        return res
            .attachment(`rent-receipt-R-${id.data}.pdf`)
            .send(receipt.pdf);
    } catch {
        return res.status(500).json({ error: "Could not download receipt" });
    }
});

app.post("/public/payment-links/:token/preview", async (req, res) => {
    res.set("Cache-Control", "no-store");

    const input = z.object({
        monthCount: z.number().int().min(1).max(120),
        amountTodayUgx: z.number().int().positive().max(2147483647).optional()
    }).safeParse(req.body);

    if (!input.success) {
        return res.status(400).json({
            error: "Choose 1 to 120 whole months. If entering an amount, use positive whole UGX."
        });
    }

    try {
        const lease = await findLeaseForPaymentLink(req.params.token);
        if (!lease) {
            return res.status(404).json({ error: "Payment link unavailable" });
        }

        if (!lease.firstRentDueOn) {
            return res.status(409).json({
                error: "Your landlord needs to set the first rent due date."
            });
        }

const organizationId = lease.renter.organizationId!;
const { unresolved, periods } = await prisma.$transaction(async tx => {
    const unassigned = await rentersWithUnassignedPayments(
        tx, organizationId, lease.renterId
    );

    return {
        unresolved: unassigned.size > 0,
        periods: await loadLeaseRentPeriods(tx, lease.id)
    };
}, { isolationLevel: "RepeatableRead" });

if (unresolved) {
    return res.status(409).json({
        error: "Your landlord needs to confirm which months an earlier payment covered."
    });
}
        const { monthCount, amountTodayUgx } = input.data;

        const fullPreview = previewLeaseMonths(
            lease.firstRentDueOn, lease.monthlyRent, periods, monthCount
        );

        if (amountTodayUgx === undefined) {
            return res.json({ data: fullPreview });
        }

        if (amountTodayUgx > fullPreview.totalDueUgx) {
            return res.status(400).json({
                error: "The amount exceeds the balance for the selected months."
            });
        }

        const preview = previewLeaseMonths(
            lease.firstRentDueOn, lease.monthlyRent, periods, monthCount, amountTodayUgx
        );
        return res.json({ data: preview });
    } catch {
        return res.status(500).json({ error: "Could not calculate the rent preview." });
    }
});

app.post(
    "/leases/:id/payment-link",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function (req, res) {
        const organizationId = req.organizationId;
        const leaseId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({ error: "Workspace access required" });
        }

        if (!Number.isInteger(leaseId) || leaseId <= 0 || leaseId > 2147483647) {
            return res.status(400).json({ error: "Invalid lease ID" });
        }

        try {
            const link = await getOrCreateLeasePaymentLink(leaseId, organizationId);

            if (!link) {
                return res.status(404).json({ error: "Lease not found" });
            }

            return res.status(200).json({
                data: { path: `/pay/${link.token}` }
            });
        } catch (error) {
            console.error("Could not get lease payment link", error);
            return res.status(500).json({ error: "Could not get payment link" });
        }
    }
);

app.patch(
    "/leases/:id",
    requireAuth,
    requireOrganization,
    requireStaffModule("LEASES", "RECORDER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const leaseId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(leaseId) ||
            leaseId <= 0 ||
            leaseId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid lease ID"
            });
        }

        const result = z.object({
            monthlyRent: z.coerce.number().int().positive().max(2147483647),
            firstRentDueOn: z.iso.date()
                .transform(value => new Date(`${value}T00:00:00.000Z`))
                .optional()
        }).safeParse(req.body);
        
        if (!result.success) {
            return res.status(400).json({
                error: "Enter a valid monthly rent. Use YYYY-MM-DD for the first rent due date."
            });
        }

        const billingDateConflict = new Error(
            "This lease already has payment activity or later billing periods. Its first due date cannot be changed here."
        );

        try {
            const where = {
                id: leaseId,
                renter: { organizationId },
                unit: { property: { organizationId } }
            };

            const { monthlyRent, firstRentDueOn } = result.data;

            const updatedLease = await prisma.$transaction(async (tx) => {
                const updateResult = await tx.lease.updateMany({
                    where,
                    data: {
                        monthlyRent,
                        ...(firstRentDueOn !== undefined ? { firstRentDueOn } : {})
                    }
                });

                if (updateResult.count === 0) return null;

                const lease = await tx.lease.findFirstOrThrow({ where });

if (lease.firstRentDueOn) {
    const existingPeriod = await tx.leaseRentPeriod.findFirst({
        where: { leaseId: lease.id },
        orderBy: { billingMonth: "asc" },
        select: { id: true, dueOn: true }
    });

    if (!existingPeriod) {
                    const dates = getLeaseBillingDates(lease.firstRentDueOn, 0);

                    await tx.leaseRentPeriod.create({
                        data: {
                            leaseId: lease.id,
                            billingMonth: dates.billingMonth,
                            dueOn: dates.dueOn,
                            agreedRentUgx: lease.monthlyRent
                        }
                    });
                }

                else if (
                    firstRentDueOn &&
                    existingPeriod.dueOn.getTime() !== firstRentDueOn.getTime()
                ) {
                    const canCorrectDate = await tx.lease.findFirst({
                        where: {
                            ...where,
                            billingPeriods: { every: { id: existingPeriod.id } },
                            collections: { none: {} },
                            renter: { organizationId, payments: { none: {} } }
                        },
                        select: { id: true }
                    });
                
                    if (!canCorrectDate) throw billingDateConflict;
                
                    await tx.leaseRentPeriod.update({
                        where: { id: existingPeriod.id },
                        data: getLeaseBillingDates(firstRentDueOn, 0)
                    });
                }
            }

return lease;

        });

            if (!updatedLease) {
                return res.status(404).json({ error: "Lease not found" });
            }

            return res.json({ data: updatedLease });
        } catch (error) {
            if (error === billingDateConflict) {
                return res.status(409).json({ error: billingDateConflict.message });
            }
            console.error("Could not update lease:", error);
            return res.status(500).json({ error: "Could not update lease" });
        }
    }
);

app.delete(
    "/leases/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const leaseId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(leaseId) ||
            leaseId <= 0 ||
            leaseId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid lease ID"
            });
        }

        try {
            const endResult = await prisma.lease.updateMany({
                where: {
                    id: leaseId,
                    status: "ACTIVE",
                    renter: {
                        organizationId: organizationId
                    },
                    unit: {
                        property: {
                            organizationId: organizationId
                        }
                    }
                },
                data: {
                    status: "ENDED",
                    endedAt: new Date()
                }
            });
            
            if (endResult.count === 0) {
                return res.status(404).json({
                    error: "Active lease not found"
                });
            }
            
            return res.json({
                data: {
                    message: "Lease ended successfully"
                }
            });
        } catch (error) {
            console.error("Could not delete lease:", error);

            return res.status(500).json({
                error: "Could not delete lease"
            });
        }
    }
);

app.get(
    "/payments",
    requireAuth,
    requireOrganization,
    requireStaffModule("PAYMENTS", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        try {
            const payments = await prisma.payment.findMany({
                where: {
                    renter: { organizationId }
                },
                include: {
                    renter: true,
                    receipt: { select: { paidVia: true } },
                    payout: { select: { transactionId: true } }
                },
                orderBy: [
                    { paymentDate: "desc" },
                    { id: "desc" }
                ]
            });
            
            return res.json({
                data: payments.map(({ receipt, payout, ...payment }) => {
                    let paidVia = "Manually recorded";
            
                    if (receipt) {
                        paidVia = methodLabel[receipt.paidVia];
                    } else if (payout) {
                        paidVia = "Method unavailable";
                    }
            
                    return {
                        ...payment,
                        paidVia,
                        transactionReference: payout?.transactionId ?? null
                    };
                })
            });

        } catch (error) {
            console.error("Could not load payments:", error);

            return res.status(500).json({
                error: "Could not load payments"
            });
        }
    }
);

app.get(
    "/payments/:id/receipt.pdf",
    requireAuth,
    requireOrganization,
    requireStaffModule("PAYMENTS", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        if (organizationId === undefined) {
            return res.status(403).json({ error: "Workspace access required" });
        }

        const id = z.coerce.number().int().positive().max(2147483647)
            .safeParse(req.params.id);

        if (!id.success) {
            return res.status(400).json({ error: "Invalid payment ID" });
        }

        try {
            const payment = await prisma.payment.findFirst({
                where: {
                    id: id.data,
                    renter: { organizationId }
                },
                select: {
                    receipt: { select: {pdf: true}},
                    payout: {select: {transactionId: true}},
                    id: true,
                    amount: true,
                    paymentDate: true,
                    renter: {
                        select: {
                            name: true,
                            organization: { select: { name: true } }
                        }
                    }
                }
            });

            if (!payment) {
                return res.status(404).json({ error: "Payment not found" });
            }

            const receiptNumber = `R-${payment.id}`;
            if (payment.receipt) {
                return res
                    .set("Cache-Control", "private, no-store")
                    .attachment(`rent-receipt-${receiptNumber}.pdf`)
                    .send(payment.receipt.pdf);
            }
            const date = payment.paymentDate.toLocaleDateString("en-UG", {
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "Africa/Kampala"
            });

            const pdf = new PDFDocument({ size: "A4", margin: 50 });
            pdf.font("Helvetica-Bold").fontSize(22).text("Rent payment receipt");
            pdf.moveDown();
            pdf.font("Helvetica").fontSize(12);
            pdf.text(`Issued by: ${payment.renter.organization?.name ?? "REMOTE"}`);
            pdf.text(`Receipt number: ${receiptNumber}`);
            pdf.text(`Received from: ${payment.renter.name}`);
            pdf.text(`Payment date: ${date}`);
            if (payment.payout) {
                pdf.text("Payment method unavailable");
                pdf.text(`Transaction reference: ${payment.payout.transactionId}`);
            } else {
                pdf.text("Manually recorded payment");
            }
            pdf.moveDown();
            pdf.font("Helvetica-Bold").text(
                `Amount received: UGX ${payment.amount.toLocaleString("en-UG")}`
            );
           
            const file = await new Promise<Buffer>((resolve, reject) => {
                const chunks: Buffer[] = [];
            
                pdf.on("data", (chunk: Buffer) => {
                    chunks.push(chunk);
                });
                pdf.once("error", reject);
                pdf.once("end", () => resolve(Buffer.concat(chunks)));
            
                pdf.end();
            });

            res.set("Cache-Control", "private, no-store");
            res.attachment(`rent-receipt-${receiptNumber}.pdf`);
            return res.send(file);
        } catch (error) {
            console.error("Receipt download failed:", error);
            return res.status(500).json({ error: "Could not generate receipt" });
        }
    }
);

app.post(
    "/payments",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    (_req, res) => {
        return res.status(409).json({
            error: "New rent payments require electronic confirmation."
        });
    }
);

async function lockWorkspacePayment(
    tx: PrismaPackage.Prisma.TransactionClient,
    id: number,
    organizationId: number
) {
    await tx.$queryRaw`
        SELECT p.id
        FROM "Payment" AS p
        JOIN "Renter" AS r ON r.id = p."renterId"
        WHERE p.id = ${id} AND r."organizationId" = ${organizationId}
        FOR UPDATE OF p
    `;

    return tx.payment.findFirst({
        where: { id, renter: { organizationId } },
        include: {
            payout: true,
            allocations: {
                select: { rentPeriod: { select: { leaseId: true } } }
            }
        }
    });
}

app.patch(
    "/payments/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const paymentId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(paymentId) ||
            paymentId <= 0 ||
            paymentId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid payment ID"
            });
        }

        const result = z.object({
            amount: z.coerce.number()
                .int()
                .positive()
                .max(2147483647)
                .optional(),
            paymentDate: z.coerce.date().optional()
        }).refine(
            (data) =>
                data.amount !== undefined ||
                data.paymentDate !== undefined,
            {
                message: "Amount or payment date is required"
            }
        ).safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                error: "A valid amount or payment date is required"
            });
        }

        try {
            const updatedPayment = await prisma.$transaction(async tx => {
                const current = await lockWorkspacePayment(tx, paymentId, organizationId);
                if (!current) return null;
        
                if (current.payout) {
                    throw new BillingConflict("A provider-confirmed payment is read-only.");
                }
        
                const { amount, paymentDate } = result.data;
                if (amount !== undefined && amount > current.amount) {
                    throw new BillingConflict(
                        "Additional rent credits require electronic confirmation."
                    );
                }
                const payment = await tx.payment.update({
                    where: { id: paymentId },
                    data: {
                        ...(amount === undefined ? {} : { amount }),
                        ...(paymentDate === undefined ? {} : { paymentDate })
                    },
                    include: { renter: true }
                });
        
                const firstAllocation = current.allocations[0];
                if (payment.amount !== current.amount && firstAllocation) {
                    const leaseId = firstAllocation.rentPeriod.leaseId;
                    if (current.allocations.some(a => a.rentPeriod.leaseId !== leaseId)) {
                        throw new BillingConflict("Review this payment's leases before editing it.");
                    }
        
                    await tx.rentPaymentAllocation.deleteMany({ where: { paymentId } });
                    await allocateLeasePayment(tx, leaseId, organizationId, payment);
                }
        
                return payment;
            });
        
            if (!updatedPayment) {
                return res.status(404).json({ error: "Payment not found" });
            }
        
            return res.json({ data: updatedPayment });
        } catch (error) {
            if (error instanceof BillingConflict) {
                return res.status(409).json({ error: error.message });
            }
        
            console.error("Could not update payment:", error);
            return res.status(500).json({ error: "Could not update payment" });
        }
    }
);

app.delete(
    "/payments/:id",
    requireAuth,
    requireOrganization,
    requireOrganizationRoles("OWNER", "PROPERTY_MANAGER"),
    async function(req, res) {
        const organizationId = req.organizationId;
        const paymentId = Number(req.params.id);

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

        if (
            !Number.isInteger(paymentId) ||
            paymentId <= 0 ||
            paymentId > 2147483647
        ) {
            return res.status(400).json({
                error: "Invalid payment ID"
            });
        }

        try {
            const deleted = await prisma.$transaction(async tx => {
                const payment = await lockWorkspacePayment(tx, paymentId, organizationId);
                if (!payment) return false;
        
                if (payment.payout) {
                    throw new BillingConflict("A provider-confirmed payment is read-only.");
                }
        
                await tx.rentPaymentAllocation.deleteMany({ where: { paymentId } });
                await tx.payment.delete({ where: { id: paymentId } });
                return true;
            });
        
            if (!deleted) {
                return res.status(404).json({ error: "Payment not found" });
            }
        
            return res.json({ data: { message: "Payment deleted" } });
        } catch (error) {
            if (error instanceof BillingConflict) {
                return res.status(409).json({ error: error.message });
            }
        
            console.error("Could not delete payment:", error);
            return res.status(500).json({ error: "Could not delete payment" });
        }
    }
);

app.get(
    "/reports/arrears",
    requireAuth,
    requireOrganization,
    requireStaffModule("ARREARS", "RECORDER", "VERIFIER"),
    async function(req, res) {
        const organizationId = req.organizationId;

        if (organizationId === undefined) {
            return res.status(403).json({
                error: "Workspace access required"
            });
        }

    try{
        const today = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Africa/Kampala",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());

        const { leases, unresolved } = await prisma.$transaction(async tx => ({
            leases: await tx.lease.findMany({
                where: {
                    renter: { organizationId },
                    unit: { property: { organizationId } }
                },
                include: {
                    renter: true,
                    unit: { include: { property: true } },
                    billingPeriods: {
                        include: {
                            allocations: { select: { amountUgx: true } }
                        }
                    }
                }
            }),
            unresolved: await rentersWithUnassignedPayments(tx, organizationId)
        }), { isolationLevel: "RepeatableRead" });

        const arrears = leases.flatMap(lease => {
            let totalPaid = 0;
            let overdue = 0;

            for (const period of lease.billingPeriods) {
                const paid = period.allocations.reduce(
                    (sum, allocation) => sum + allocation.amountUgx,
                    0
                );
                totalPaid += paid;

                const dueDate = period.dueOn.toISOString().slice(0, 10);
                if (dueDate < today) {
                    overdue += Math.max(0, period.agreedRentUgx - paid);
                }
            }

            const needsReview = unresolved.has(lease.renterId);
            if (!needsReview && overdue === 0) return [];

            return [{
                renterId: lease.renterId,
                renter: lease.renter.name,
                property: lease.unit.property.name,
                unit: lease.unit.number,
                leaseStatus: lease.status,
                monthlyRent: lease.monthlyRent,
                totalPaid,
                arrears: needsReview ? null : overdue,
                needsReview
            }];
        });

        return res.json({ data: arrears });
        } catch (error) {
            console.error("Could not calculate arrears:", error);
            return res.status(500).json({ error: "Could not calculate arrears" });
        }
    }
);

const PORT = process.env.PORT || 3000;

app.listen(PORT, function() {
    console.log(`Server running on http://localhost:${PORT}`);
    startReceiptEmailWorker();
});