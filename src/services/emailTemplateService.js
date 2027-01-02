const escapeHtml = (value = "") =>
    String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
    })[char]);

const getSafeTrackingUrl = (value) => {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value.trim());

        if (
            url.protocol !== "https:" ||
            !url.hostname ||
            url.username ||
            url.password
        ) {
            return "";
        }

        return url.href;
    } catch {
        return "";
    }
};

const getSafeVerificationUrl = (value) => {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value.trim());

        const isLocalhost =
            url.hostname === "localhost" ||
            url.hostname === "127.0.0.1";

        if (
            !url.hostname ||
            url.username ||
            url.password ||
            (url.protocol !== "https:" &&
                !(url.protocol === "http:" && isLocalhost))
        ) {
            return "";
        }

        return url.href;
    } catch {
        return "";
    }
};

const EMAIL_TEMPLATES = {
    COMMANDE_CONFIRMEE: {
        subject: "Nous avons bien reçu votre commande !",
        title: "Commande en préparation",
        message: "Votre paiement a bien été reçu et votre commande est en préparation.",
    },
    COMMANDE_ANNULEE: {
        subject: "Votre commande a été annulée",
        title: "Commande annulée",
        message: "Votre commande a été annulée. Nous restons à votre disposition si vous avez des questions.",
    },
    COMMANDE_EXPEDIEE: {
        subject: "Votre commande est expédiée !",
        title: "Votre création est en route",
        message: "Votre commande a été expédiée. Vous pouvez suivre son acheminement grâce aux informations ci-dessous.",
    },
    COMMANDE_LIVREE: {
        subject: "Votre commande a été livrée",
        title: "Commande livrée",
        message: "Votre commande a été indiquée comme livrée. Nous espérons que votre création vous plaira !",
    },
    REMBOURSEMENT_REUSSI: {
        subject: "Votre remboursement a été effectué",
        title: "Remboursement effectué",
        message: "Le remboursement de votre commande a bien été confirmé.",
    },
    VERIFICATION_EMAIL: {
        subject: "Confirmez votre adresse e-mail - Gravelya Studio",
        title: "Bienvenue chez Gravelya Studio !",
        message: "Pour activer votre compte, veuillez confirmer votre adresse e-mail en cliquant sur le bouton ci-dessous.",
    },
    CONTACT_REQUEST: {
        subject: "Nouvelle demande de contact - Gravelya Studio",
        title: "Nouvelle demande de contact",
        message: "Une nouvelle demande a été envoyée depuis le formulaire de contact.",
    },
};

export function buildEmailContent(eventType, payload = {}) {
    const template = EMAIL_TEMPLATES[eventType];

    if (!template) {
        throw new Error(`Type d'email non pris en charge : ${eventType}`);
    }

    const orderNumber = escapeHtml(payload.orderNumber || "");
    const customerName = escapeHtml(payload.customerName || "");
    const trackingNumber = escapeHtml(payload.trackingNumber || "");
    const trackingUrl = getSafeTrackingUrl(payload.trackingUrl);
    const verificationUrl = getSafeVerificationUrl(payload.verificationUrl);
    const contactName = escapeHtml(payload.contactName || "");
    const contactEmail = escapeHtml(payload.contactEmail || "");
    const contactSubject = escapeHtml(payload.contactSubject || "");
    const contactMessage = escapeHtml(payload.contactMessage || "");
    const contactImageUrl = getSafeTrackingUrl(payload.contactImageUrl);

    const details = [
        eventType === "CONTACT_REQUEST"
            ? ""
            : customerName
                ? `<p>Bonjour ${customerName},</p>`
                : "<p>Bonjour,</p>",
        `<p>${template.message}</p>`,
        orderNumber ? `<p><strong>Commande :</strong> ${orderNumber}</p>` : "",
        trackingNumber
            ? `<p><strong>Numéro de suivi :</strong> ${trackingNumber}</p>`
            : "",
        trackingUrl
            ? `<p><a href="${escapeHtml(trackingUrl)}">Suivre ma commande</a></p>`
            : "",
        verificationUrl
            ? `<p style="margin-top:25px;text-align:center;"><a href="${escapeHtml(verificationUrl)}" style="display:inline-block;padding:14px 24px;background:#493b35;color:#ffffff;text-decoration:none;border-radius:6px;">Confirmer mon adresse e-mail</a></p>`
            : "",
        eventType === "CONTACT_REQUEST"
            ? `
                <hr>
                <p><strong>Nom :</strong> ${contactName}</p>
                <p><strong>Email :</strong> ${contactEmail}</p>
                <p><strong>Sujet :</strong> ${contactSubject}</p>
                <p><strong>Message :</strong></p>
                <p style="white-space:pre-wrap;">${contactMessage}</p>
                ${contactImageUrl
                    ? `<p><strong>Photo jointe :</strong> <a href="${escapeHtml(contactImageUrl)}">Voir la photo</a></p>`
                    : ""}
            `
            : "",
    ].filter(Boolean).join("\n");

    const htmlContent = `
<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${template.title}</title>
</head>
<body style="margin:0;padding:30px 15px;background:#f4ebe4;font-family:Arial,sans-serif;color:#493b35;">
    <div style="max-width:600px;margin:0 auto;padding:35px;background:#ffffff;border-radius:8px;">
        <h1 style="font-size:24px;text-align:center;color:#493b35;">Gravelya Studio</h1>
        <h2 style="font-size:20px;color:#493b35;">${template.title}</h2>
        ${details}
        ${eventType === "CONTACT_REQUEST" ? "" : `
            <p style="margin-top:35px;">À bientôt,<br><strong>L'équipe Gravelya Studio</strong></p>
        `}
    </div>
</body>
</html>`;
    const textContent = eventType === "CONTACT_REQUEST"
        ? [
            template.message,
            "",
            `Nom : ${payload.contactName || ""}`,
            `Email : ${payload.contactEmail || ""}`,
            `Sujet : ${payload.contactSubject || ""}`,
            "",
            "Message :",
            payload.contactMessage || "",
            contactImageUrl ? `Photo : ${contactImageUrl}` : "",
            "",
            "Gravelya Studio",
        ].filter((line) => line !== undefined).join("\n")
        : [
            customerName ? `Bonjour ${customerName},` : "Bonjour,",
            "",
            template.message,
            orderNumber ? `Commande : ${orderNumber}` : "",
            trackingNumber ? `Numéro de suivi : ${trackingNumber}` : "",
            trackingUrl ? `Suivi : ${trackingUrl}` : "",
            verificationUrl
                ? `Confirmer mon adresse e-mail : ${verificationUrl}`
                : "",
            "",
            "À bientôt,",
            "L'équipe Gravelya Studio",
        ].filter((line) => line !== undefined).join("\n");

    return {
        subject: template.subject,
        htmlContent,
        textContent,
    };
}