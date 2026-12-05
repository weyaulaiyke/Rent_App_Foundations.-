import crypto = require("crypto");

function getVerificationSecret() {
    const secret =
        process.env.VERIFICATION_CODE_SECRET ||
        process.env.JWT_SECRET;

    if (!secret) {
        throw new Error(
            "Verification code secret is missing"
        );
    }

    return secret;
}

export function createVerificationCode(email: string, purpose: "registration" | "password-reset" = "registration") {
    const code = crypto
        .randomInt(0, 1_000_000)
        .toString()
        .padStart(6, "0");

    return {
        code,
        codeHash: hashVerificationCode(email, code, purpose)
    };
}

export function hashVerificationCode(
    email: string,
    code: string,
    purpose: "registration" | "password-reset" = "registration"
) {
    const identity = email.trim().toLowerCase();
    const payload = purpose === "password-reset" ? `reset\0${identity}\0${code}` : `${identity}:${code}`;
    return crypto
        .createHmac("sha256", getVerificationSecret())
        .update(payload)
        .digest("hex");
}

export function verificationCodeMatches(
    email: string,
    code: string,
    storedHash: string
) {
    const suppliedHash = Buffer.from(
        hashVerificationCode(email, code),
        "hex"
    );

    const expectedHash = Buffer.from(
        storedHash,
        "hex"
    );

    return (
        suppliedHash.length === expectedHash.length &&
        crypto.timingSafeEqual(
            suppliedHash,
            expectedHash
        )
    );
}