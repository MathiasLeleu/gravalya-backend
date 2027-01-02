import { randomUUID } from "node:crypto";
import { enqueueEmail } from "../services/emailOutboxService.js";
import {
    uploadImage,
    deleteImage,
} from "../services/cloudinaryService.js";
import { EmailOutbox } from "../models/Email_Outbox.js";
import { ValidationError } from "../utils/error.js";

const CONTACT_EMAIL = "gravelya.studio@outlook.fr";

const isValidImage = (buffer, mimetype) => {
    if (!Buffer.isBuffer(buffer)) {
        return false;
    }

    // JPEG
    if (mimetype === "image/jpeg") {
        return (
            buffer.length >= 3 &&
            buffer[0] === 0xff &&
            buffer[1] === 0xd8 &&
            buffer[2] === 0xff
        );
    }

    // PNG
    if (mimetype === "image/png") {
        return (
            buffer.length >= 8 &&
            buffer.subarray(0, 8).equals(
                Buffer.from([
                    0x89, 0x50, 0x4e, 0x47,
                    0x0d, 0x0a, 0x1a, 0x0a,
                ])
            )
        );
    }

    // WebP
    if (mimetype === "image/webp") {
        return (
            buffer.length >= 12 &&
            buffer.toString("ascii", 0, 4) === "RIFF" &&
            buffer.toString("ascii", 8, 12) === "WEBP"
        );
    }

    return false;
};

export const createContactRequest = async (req, res) => {
    let uploadedImage = null;

    try {
        const { name, email, subject, message } = req.body;

        if (
            req.file &&
            !isValidImage(req.file.buffer, req.file.mimetype)
        ) {
            throw new ValidationError(
                "Le fichier envoyé ne correspond pas à une image JPG, PNG ou WebP valide."
            );
        }

        if (req.file) {
            uploadedImage = await uploadImage(req.file.buffer, {
                folder: "gravelya/contact",
            });
        }

        await EmailOutbox.sequelize.transaction(async (transaction) => {
            await enqueueEmail({
                eventKey: `contact-${randomUUID()}`,
                eventType: "CONTACT_REQUEST",
                recipientEmail: CONTACT_EMAIL,
                payload: {
                    contactName: name,
                    contactEmail: email,
                    contactSubject: subject,
                    contactMessage: message,
                    contactImageUrl: uploadedImage?.secure_url || "",
                },
                transaction,
            });
        });

        return res.status(202).json({
            message: "Votre demande a bien été prise en compte.",
        });
    } catch (error) {
        if (uploadedImage?.public_id) {
            try {
                await deleteImage(uploadedImage.public_id);
            } catch (cleanupError) {
                console.error(
                    "Impossible de supprimer l'image de contact après une erreur :",
                    cleanupError
                );
            }
        }

        throw error;
    }
};