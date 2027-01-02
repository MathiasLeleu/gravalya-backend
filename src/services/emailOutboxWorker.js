import { Op } from "sequelize";
import { sequelize } from "../models/connection.js";
import { EmailOutbox } from "../models/Email_Outbox.js";
import { sendBrevoEmail } from "./brevoService.js";
import { buildEmailContent } from "./emailTemplateService.js";

const BATCH_SIZE = 10;
const INTERVAL_MS = 60 * 60_000;
const MAX_ATTEMPTS = 5;
const LOCK_TIMEOUT_MS = 10 * 60_000;

let workerRunning = false;
let rerunRequested = false;

let retryTimeout = null;
let retryScheduledAt = null;

function scheduleWorkerAt(date) {
    const scheduledTime = date.getTime();

    // Conserve le déclenchement déjà prévu s'il est plus proche.
    if (retryScheduledAt !== null && retryScheduledAt <= scheduledTime) {
        return;
    }

    if (retryTimeout) {
        clearTimeout(retryTimeout);
    }

    retryScheduledAt = scheduledTime;

    retryTimeout = setTimeout(() => {
        retryTimeout = null;
        retryScheduledAt = null;
        void processPendingEmails();
    }, Math.max(0, scheduledTime - Date.now()));

    retryTimeout.unref?.();
}

async function processEmail(email) {
    let content;

    try {
        content = buildEmailContent(
            email.eventType,
            email.payload || {}
        );

        await sendBrevoEmail({
            to: email.recipientEmail,
            ...content,
            ...(email.eventType === "CONTACT_REQUEST"
                ? {
                    replyTo: {
                        email: email.payload?.contactEmail,
                        name: email.payload?.contactName,
                    },
                }
                : {}),
        });
    } catch (error) {
        const delayMinutes = Math.min(
            60,
            2 ** Math.max(0, email.attempts - 1)
        );

        email.status =
            email.attempts >= MAX_ATTEMPTS ? "ECHEC" : "EN_ATTENTE";

        email.availableAt = new Date(
            Date.now() + delayMinutes * 60_000
        );

        email.lockedAt = null;
        email.lastError = String(error.message || error).slice(0, 5000);

        await email.save();

        if (email.status === "EN_ATTENTE") {
            scheduleWorkerAt(email.availableAt);
        }

        console.error(`Échec email ${email.eventKey} : ${email.lastError}`);
        return;
    }

    try {
        email.status = "ENVOYE";
        email.sentAt = new Date();
        email.lockedAt = null;
        email.lastError = null;

        if (
            email.eventType === "VERIFICATION_EMAIL" ||
            email.eventType === "CONTACT_REQUEST"
        ) {
            email.payload = {};
        }

        await email.save();

        console.log(`Email ${email.eventKey} envoyé via Brevo.`);
    } catch (error) {
        console.error(
            `Email envoyé par Brevo, mais mise à jour Outbox impossible (${email.eventKey}) :`,
            error
        );
    }
}

export async function processPendingEmails() {
    if (workerRunning) {
        rerunRequested = true;
        return;
    }

    workerRunning = true;

    
    try {
        while (true) {
            const emails = await sequelize.transaction(async (t) => {
                const staleBefore = new Date(Date.now() - LOCK_TIMEOUT_MS);

                // Récupération des emails bloqués par un arrêt du serveur.
                await EmailOutbox.update(
                    {
                        status: sequelize.literal(
                            `CASE WHEN attempts >= ${MAX_ATTEMPTS}
                            THEN 'ECHEC' ELSE 'EN_ATTENTE' END`
                        ),
                        lockedAt: null,
                        lastError: sequelize.literal(
                            `CASE WHEN attempts >= ${MAX_ATTEMPTS}
                            THEN 'Nombre maximum de tentatives atteint après interruption du worker.'
                            ELSE last_error END`
                        ),
                    },
                    {
                        where: {
                            status: "EN_COURS",
                            lockedAt: { [Op.lte]: staleBefore },
                        },
                        transaction: t,
                    }
                );

                const pendingEmails = await EmailOutbox.findAll({
                    where: {
                        status: "EN_ATTENTE",
                        availableAt: { [Op.lte]: new Date() },
                    },
                    order: [["created_at", "ASC"]],
                    limit: BATCH_SIZE,
                    transaction: t,
                    lock: t.LOCK.UPDATE,
                    skipLocked: true,
                });

                for (const email of pendingEmails) {
                    email.status = "EN_COURS";
                    email.lockedAt = new Date();
                    email.attempts += 1;
                    await email.save({ transaction: t });
                }

                return pendingEmails;
            });

            if (emails.length === 0) {
                break;
            }

            for (const email of emails) {
                await processEmail(email);
            }

            if (emails.length < BATCH_SIZE) {
                break;
            }
        }
    } catch (error) {
        console.error(
            "Erreur du worker email :",
            error
        );
    } finally {
    workerRunning = false;

        if (rerunRequested) {
            rerunRequested = false;
            void processPendingEmails();
        }
    }
}

export function startEmailOutboxWorker() {
    console.log("Worker Outbox email démarré.");

    processPendingEmails();

    const interval = setInterval(
        processPendingEmails,
        INTERVAL_MS
    );

    interval.unref?.();

    return interval;
}