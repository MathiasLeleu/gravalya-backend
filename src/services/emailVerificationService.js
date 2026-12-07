import { randomBytes, createHash } from "node:crypto";

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export function generateEmailVerificationToken() {
    const token = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256")
        .update(token)
        .digest("hex");

    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

    return {
        token,
        tokenHash,
        expiresAt,
    };
}

export function hashEmailVerificationToken(token) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
        return null;
    }

    return createHash("sha256")
        .update(token)
        .digest("hex");
}