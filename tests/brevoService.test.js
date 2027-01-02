import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sendBrevoEmail } from "../src/services/brevoService.js";

describe("Brevo Service", () => {
    const originalFetch = global.fetch;
    const originalEnv = {
        BREVO_API_KEY: process.env.BREVO_API_KEY,
        BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL,
        BREVO_SENDER_NAME: process.env.BREVO_SENDER_NAME,
    };

    let capturedPayload;

    beforeEach(() => {
        process.env.BREVO_API_KEY = "test-api-key";
        process.env.BREVO_SENDER_EMAIL = "contact@gravelyastudio.fr";
        process.env.BREVO_SENDER_NAME = "Gravelya Studio";

        capturedPayload = null;

        global.fetch = async (url, options) => {
            capturedPayload = JSON.parse(options.body);

            return {
                ok: true,
                status: 201,
                text: async () => JSON.stringify({
                    messageId: "test-message-id",
                }),
            };
        };
    });

    afterEach(() => {
        global.fetch = originalFetch;

        for (const [key, value] of Object.entries(originalEnv)) {
            if (value === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = value;
            }
        }
    });

    test("transmet correctement le Reply-To du client", async () => {
        await sendBrevoEmail({
            to: "gravelya.studio@outlook.fr",
            subject: "Nouvelle demande de contact",
            htmlContent: "<p>Message de test</p>",
            replyTo: {
                email: "client@example.com",
                name: "Client Test",
            },
        });

        assert.deepEqual(capturedPayload.replyTo, {
            email: "client@example.com",
            name: "Client Test",
        });
    });

    test("n'ajoute pas de Reply-To lorsqu'il n'est pas fourni", async () => {
        await sendBrevoEmail({
            to: "gravelya.studio@outlook.fr",
            subject: "Email de test",
            textContent: "Message de test",
        });

        assert.equal(
            Object.hasOwn(capturedPayload, "replyTo"),
            false
        );
    });
});