import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";

const state = {
    uploaded: false,
    deleted: [],
    enqueueCalls: [],
    shouldFailEnqueue: false,
};

const EmailOutbox = {
    sequelize: {
        transaction: async (callback) => callback({ id: "test-transaction" }),
    },
};

const enqueueEmail = async (data) => {
    state.enqueueCalls.push(data);

    if (state.shouldFailEnqueue) {
        throw new Error("Erreur Outbox simulée");
    }
};

const uploadImage = async () => {
    state.uploaded = true;

    return {
        public_id: "gravelya/contact/test-image",
        secure_url: "https://res.cloudinary.com/demo/image/upload/test.jpg",
    };
};

const deleteImage = async (publicId) => {
    state.deleted.push(publicId);
};

mock.module(
    new URL("../src/models/Email_Outbox.js", import.meta.url).href,
    { exports: { EmailOutbox } },
);

mock.module(
    new URL("../src/services/emailOutboxService.js", import.meta.url).href,
    { exports: { enqueueEmail } },
);

mock.module(
    new URL("../src/services/cloudinaryService.js", import.meta.url).href,
    { exports: { uploadImage, deleteImage } },
);

let createContactRequest;

before(async () => {
    ({ createContactRequest } =
        await import("../src/controllers/contactController.js"));
});

after(() => {
    mock.restoreAll();
});

function prepareTest(file = null) {
    state.uploaded = false;
    state.deleted = [];
    state.enqueueCalls = [];
    state.shouldFailEnqueue = false;

    const req = {
        body: {
            name: "Client Test",
            email: "client@example.com",
            subject: "Demande personnalisée",
            message: "Je souhaite une création personnalisée.",
        },
        file,
    };

    const res = {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(data) {
            this.body = data;
            return this;
        },
    };

    return { req, res };
}

const validPng = {
    mimetype: "image/png",
    buffer: Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
    ]),
};

describe("contactController.createContactRequest", () => {
    it("enregistre une demande sans photo", async () => {
        const { req, res } = prepareTest();

        await createContactRequest(req, res);

        assert.equal(res.statusCode, 202);
        assert.equal(state.uploaded, false);
        assert.equal(state.enqueueCalls.length, 1);
        assert.equal(
            state.enqueueCalls[0].eventType,
            "CONTACT_REQUEST",
        );
        assert.equal(
            state.enqueueCalls[0].recipientEmail,
            "gravelya.studio@outlook.fr",
        );
        assert.equal(
            state.enqueueCalls[0].payload.contactImageUrl,
            "",
        );
    });

    it("téléverse et associe une photo valide à la demande", async () => {
        const { req, res } = prepareTest(validPng);

        await createContactRequest(req, res);

        assert.equal(res.statusCode, 202);
        assert.equal(state.uploaded, true);
        assert.equal(state.enqueueCalls.length, 1);
        assert.equal(
            state.enqueueCalls[0].payload.contactImageUrl,
            "https://res.cloudinary.com/demo/image/upload/test.jpg",
        );
        assert.deepEqual(state.deleted, []);
    });

    it("refuse une image dont le contenu est invalide", async () => {
        const { req, res } = prepareTest({
            mimetype: "image/png",
            buffer: Buffer.from("faux fichier image"),
        });

        await assert.rejects(
            createContactRequest(req, res),
            /ne correspond pas à une image JPG, PNG ou WebP valide/,
        );

        assert.equal(state.uploaded, false);
        assert.equal(state.enqueueCalls.length, 0);
    });

    it("supprime la photo Cloudinary si l'enregistrement Outbox échoue", async () => {
        const { req, res } = prepareTest(validPng);
        state.shouldFailEnqueue = true;

        await assert.rejects(
            createContactRequest(req, res),
            /Erreur Outbox simulée/,
        );

        assert.equal(state.uploaded, true);
        assert.deepEqual(state.deleted, [
            "gravelya/contact/test-image",
        ]);
    });
});