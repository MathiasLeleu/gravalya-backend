import { rateLimit } from "express-rate-limit";

const createAuthRateLimit = (windowMs, limit, message) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message },
    });

export const loginRateLimit = createAuthRateLimit(
    15 * 60 * 1000,
    10,
    "Trop de tentatives de connexion. Réessayez dans 15 minutes."
);

export const registerRateLimit = createAuthRateLimit(
    60 * 60 * 1000,
    5,
    "Trop de tentatives d'inscription. Réessayez dans une heure."
);

export const verifyEmailRateLimit = createAuthRateLimit(
    15 * 60 * 1000,
    10,
    "Trop de tentatives de vérification. Réessayez dans 15 minutes."
);

export const resendVerificationEmailRateLimit = createAuthRateLimit(
    15 * 60 * 1000,
    3,
    "Trop de demandes. Réessayez dans 15 minutes."
);

export const contactRateLimit = createAuthRateLimit(
    60 * 60 * 1000,
    3,
    "Trop de demandes de contact. Réessayez dans une heure."
);