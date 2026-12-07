import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";

import {
    generateEmailVerificationToken,
    hashEmailVerificationToken,
} from "../src/services/emailVerificationService.js";

const state = {
    user: null,
    orderUpdateCalls: [],
    enqueueCalls: [],
    transactionCalls: 0,
};

const transaction = {
    LOCK: { UPDATE: "UPDATE" },
};

const User = {
    findOne: async () => state.user,
};

const Order = {
    update: async (values, options) => {
        state.orderUpdateCalls.push({ values, options });
        return [1];
    },
};

const sequelize = {
    transaction: async (callback) => {
        state.transactionCalls++;
        return callback(transaction);
    },
    where: (...args) => ({ type: "where", args }),
    fn: (...args) => ({ type: "fn", args }),
    col: (name) => ({ type: "col", name }),
};

const enqueueEmail = async (params) => {
    state.enqueueCalls.push(params);
};

mock.module(
    new URL("../src/models/User.js", import.meta.url).href,
    { exports: { User } },
);

mock.module(
    new URL("../src/models/Order.js", import.meta.url).href,
    { exports: { Order } },
);

mock.module(
    new URL("../src/models/connection.js", import.meta.url).href,
    { exports: { sequelize } },
);

mock.module(
    new URL("../src/services/emailOutboxService.js", import.meta.url).href,
    { exports: { enqueueEmail } },
);

let userController;

before(async () => {
    ({ userController } = await import("../src/controllers/userController.js"));
});

after(() => {
    mock.restoreAll();
});

function prepareTest(user = null) {
    state.user = user;
    state.orderUpdateCalls = [];
    state.enqueueCalls = [];
    state.transactionCalls = 0;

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

    return { res };
}

describe("userController.verifyEmail", () => {
    it("vérifie un compte et rattache ses commandes invitées", async () => {
        const { token, tokenHash, expiresAt } =
            generateEmailVerificationToken();

        const user = {
            id: 12,
            email: "client@example.com",
            emailVerified: false,
            emailVerificationTokenHash: tokenHash,
            emailVerificationExpiresAt: expiresAt,
            async save() {},
        };

        state.user = user;
        const { res } = prepareTest(user);

        await userController.verifyEmail(
            { body: { token } },
            res
        );

        assert.equal(res.statusCode, 200);
        assert.equal(user.emailVerified, true);
        assert.equal(user.emailVerificationTokenHash, null);
        assert.equal(user.emailVerificationExpiresAt, null);
        assert.equal(state.orderUpdateCalls.length, 1);
        assert.equal(state.orderUpdateCalls[0].values.userId, 12);
    });

    it("refuse un jeton invalide", async () => {
        prepareTest();

        await assert.rejects(
            userController.verifyEmail(
                { body: { token: "jeton-invalide" } },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(state.transactionCalls, 0);
    });

    it("refuse un jeton expiré", async () => {
        const { token } = generateEmailVerificationToken();

        const user = {
            id: 12,
            email: "client@example.com",
            emailVerified: false,
            emailVerificationTokenHash:
                hashEmailVerificationToken(token),
            emailVerificationExpiresAt:
                new Date(Date.now() - 1000),
            async save() {},
        };

        prepareTest(user);

        await assert.rejects(
            userController.verifyEmail(
                { body: { token } },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(user.emailVerified, false);
        assert.equal(state.orderUpdateCalls.length, 0);
    });
});

describe("userController.resendVerificationEmail", () => {
    it("renvoie un lien à un compte non vérifié", async () => {
        const user = {
            id: 15,
            firstName: "Client",
            email: "client@example.com",
            emailVerified: false,
            emailVerificationTokenHash: "ancien-hash",
            emailVerificationExpiresAt: new Date(),
            async save() {},
        };

        const { res } = prepareTest(user);

        await userController.resendVerificationEmail(
            { body: { email: " CLIENT@EXAMPLE.COM " } },
            res
        );

        assert.equal(res.statusCode, 200);
        assert.notEqual(user.emailVerificationTokenHash, "ancien-hash");
        assert.equal(state.enqueueCalls.length, 1);
        assert.equal(
            state.enqueueCalls[0].eventType,
            "VERIFICATION_EMAIL"
        );
        assert.equal(
            state.enqueueCalls[0].recipientEmail,
            "client@example.com"
        );
    });

    it("ne renvoie pas de lien à un compte déjà vérifié", async () => {
        const user = {
            id: 15,
            email: "client@example.com",
            emailVerified: true,
            async save() {},
        };

        const { res } = prepareTest(user);

        await userController.resendVerificationEmail(
            { body: { email: "client@example.com" } },
            res
        );

        assert.equal(res.statusCode, 200);
        assert.equal(state.enqueueCalls.length, 0);
    });

    it("renvoie une réponse générique si le compte n'existe pas", async () => {
        const { res } = prepareTest(null);

        await userController.resendVerificationEmail(
            { body: { email: "inconnu@example.com" } },
            res
        );

        assert.equal(res.statusCode, 200);
        assert.equal(state.enqueueCalls.length, 0);
    });
});