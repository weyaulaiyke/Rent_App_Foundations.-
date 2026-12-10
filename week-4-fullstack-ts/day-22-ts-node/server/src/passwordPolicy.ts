import { z } from "zod";

export const passwordSchema = z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters")
    .refine(
        value => Buffer.byteLength(value, "utf8") <= 72,
        "Password is too long"
    );