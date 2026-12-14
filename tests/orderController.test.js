import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";

const state = {
    order: null,
    orderLines: [],
    updateCalls: [],
    incrementCalls: [],
    enqueueCalls: [],
    updatedRows: 1,
    transactionCalls: 0,
    lockedOrderFindOptions: null,
    lockedOrderOverrides: null,
    relayPoint: null,
    relayPointFindOptions: null,
    relayPointCreateCalls: [],
    relayPointCreateError: null,
    deliveryType: "Domicile",
};

const transaction = {
    id: "transaction-test",
    LOCK: {
        UPDATE: "UPDATE",
    },
};

const Order = {
    findByPk: async (id, options) => {
        if (options?.transaction) {
            state.lockedOrderFindOptions = options;

            return {
                ...state.order,
                ...state.lockedOrderOverrides,
                save: async (saveOptions) => {
                    state.orderSaveOptions = saveOptions;
                },
                update: async () => {},
            };
        }

        if (options?.include) {
            return {
                ...state.order,
                orderLines: state.orderLines,
            };
        }

        return state.order;
    },

    update: async (values, options) => {
        state.updateCalls.push({ values, options });
        return [state.updatedRows];
    },
};

const User = {
    findByPk: async () => ({
        email: "client@example.com",
    }),
};

const OrderLine = {};

const OrderRelayPoint = {
    findOne: async (options) => {
        state.relayPointFindOptions = options;
        return state.relayPoint;
    },

    create: async (values, options) => {
        state.relayPointCreateCalls.push({ values, options });

        if (state.relayPointCreateError) {
            throw state.relayPointCreateError;
        }

        return {};
    },
};

const Product = {
    increment: async (field, options) => {
        state.incrementCalls.push({ field, options });
    },
};

const ShippingMethod = {
    findByPk: async () => ({
        deliveryType: state.deliveryType,
    }),
};

const ShippingRate = {};

const sequelize = {
    transaction: async (callback) => {
        state.transactionCalls++;
        return callback(transaction);
    },
};

const enqueueEmail = async (params) => {
    state.enqueueCalls.push(params);

    return {
        email: null,
        created: true,
    };
};

mock.module(
    new URL("../src/models/Order.js", import.meta.url).href,
    { exports: { Order } },
);

mock.module(
    new URL("../src/models/User.js", import.meta.url).href,
    { exports: { User } },
);

mock.module(
    new URL("../src/models/Order_Line.js", import.meta.url).href,
    { exports: { OrderLine } },
);

mock.module(
    new URL("../src/models/Order_Relay_Point.js", import.meta.url).href,
    { exports: { OrderRelayPoint } },
);

mock.module(
    new URL("../src/models/Product.js", import.meta.url).href,
    { exports: { Product } },
);

mock.module(
    new URL("../src/models/Shipping_Method.js", import.meta.url).href,
    { exports: { ShippingMethod } },
);

mock.module(
    new URL("../src/models/Shipping_Rate.js", import.meta.url).href,
    { exports: { ShippingRate } },
);

mock.module(
    new URL("../src/models/connection.js", import.meta.url).href,
    { exports: { sequelize } },
);

mock.module(
    new URL("../src/services/emailOutboxService.js", import.meta.url).href,
    { exports: { enqueueEmail } },
);

mock.module(
    new URL("../src/services/sendcloudService.js", import.meta.url).href,
    { exports: { default: {} } },
);

mock.module(
    new URL("../src/services/sendcloudShipmentService.js", import.meta.url).href,
    { exports: { default: {} } },
);

mock.module(
    new URL("../src/services/stripeService.js", import.meta.url).href,
    { exports: { stripe: {} } },
);

let updateOrder;

before(async () => {
    ({ orderController: { updateOrder } } =
        await import("../src/controllers/orderController.js"));
});

after(() => {
    mock.restoreAll();
});

function prepareTest({
    previousStatus,
    nextStatus,
    updatedRows = 1,
}) {
    state.updateCalls = [];
    state.incrementCalls = [];
    state.enqueueCalls = [];
    state.updatedRows = updatedRows;
    state.transactionCalls = 0;
    state.lockedOrderFindOptions = null;
    state.lockedOrderOverrides = null;

    state.relayPoint = null;
    state.relayPointFindOptions = null;
    state.relayPointCreateCalls = [];
    state.relayPointCreateError = null;
    state.orderSaveOptions = null;
    state.deliveryType = "Domicile";

    state.orderLines = [
        {
            quantity: 2,
            productId: 9,
        },
    ];

    state.order = {
        id: 24,
        userId: 2,
        customerEmail: "client@example.com",
        orderNumber: "CMD-TEST",
        shippingMethodId: 5,
        statut: previousStatus,
        sendcloudTrackingNumber: "TRACK-123",
        sendcloudTrackingUrl: "https://tracking.example.com/TRACK-123",

        async save(options) {
            state.orderSaveOptions = options;
        },
    };

    const req = {
        params: { id: "24" },
        user: {
            id: 1,
            role: "admin",
        },
        body: {
            statut: nextStatus,
        },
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

describe("orderController.updateOrder - emails Outbox", () => {
    const scenarios = [
        {
            name: "confirmation",
            previousStatus: "EN_PREPARATION",
            nextStatus: "CONFIRMEE",
            eventType: "COMMANDE_CONFIRMEE",
            eventKey: "commande-confirmee-24",
            payload: {
                orderNumber: "CMD-TEST",
            },
        },
        {
            name: "expédition",
            previousStatus: "CONFIRMEE",
            nextStatus: "EXPEDIEE",
            eventType: "COMMANDE_EXPEDIEE",
            eventKey: "commande-expediee-24",
            payload: {
                orderNumber: "CMD-TEST",
                trackingNumber: "TRACK-123",
                trackingUrl: "https://tracking.example.com/TRACK-123",
            },
        },
        {
            name: "livraison",
            previousStatus: "EXPEDIEE",
            nextStatus: "LIVREE",
            eventType: "COMMANDE_LIVREE",
            eventKey: "commande-livree-24",
            payload: {
                orderNumber: "CMD-TEST",
            },
        },
    ];

    for (const scenario of scenarios) {
        it(`ajoute l'email de ${scenario.name} dans l'Outbox`, async () => {
            const { req, res } = prepareTest(scenario);

            await updateOrder(req, res);

            assert.equal(res.statusCode, 200);
            assert.equal(state.enqueueCalls.length, 1);

            const email = state.enqueueCalls[0];

            assert.equal(email.eventKey, scenario.eventKey);
            assert.equal(email.orderId, 24);
            assert.equal(email.eventType, scenario.eventType);
            assert.equal(email.recipientEmail, "client@example.com");
            assert.deepEqual(email.payload, scenario.payload);
            assert.equal(email.transaction, transaction);

            assert.equal(state.transactionCalls, 1);
            assert.equal(state.updateCalls.length, 1);
        });
    }

    it("enregistre la commande et le point relais dans la même transaction", async () => {
        const { req, res } = prepareTest({
            previousStatus: "EN_ATTENTE",
        });

        state.deliveryType = "Point relais";

        req.body = {
            relayPoint: {
                relayPointId: "RELAY-123",
                relayPointName: "Point relais test",
                relayPointAddress: "10 rue du Test",
                relayPointPostalCode: "75001",
                relayPointCity: "Paris",
                relayPointCountry: "France",
            },
        };

        await updateOrder(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(state.transactionCalls, 1);

        assert.ok(state.lockedOrderFindOptions);
        assert.equal(
            state.lockedOrderFindOptions.transaction,
            transaction
        );
        assert.equal(
            state.lockedOrderFindOptions.lock.level,
            transaction.LOCK.UPDATE
        );
        assert.equal(
            state.lockedOrderFindOptions.lock.of,
            Order
        );

        assert.equal(state.orderSaveOptions.transaction, transaction);
        assert.equal(state.relayPointFindOptions.transaction, transaction);

        assert.equal(state.relayPointCreateCalls.length, 1);
        assert.equal(
            state.relayPointCreateCalls[0].options.transaction,
            transaction
        );
    });

    it("exige un nouveau point relais si l'adresse change avant le verrouillage", async () => {
        const { req, res } = prepareTest({
            previousStatus: "EN_ATTENTE",
        });

        state.deliveryType = "Point relais";
        state.order.shippingAddress = "1 rue initiale";

        // Une autre requête a modifié l'adresse avant l'obtention du verrou.
        state.lockedOrderOverrides = {
            shippingAddress: "2 rue modifiée simultanément",
        };

        // Cette requête utilise encore l'ancienne adresse.
        req.body = {
            shippingAddress: "1 rue initiale",
        };

        await assert.rejects(
            updateOrder(req, res),
            { statusCode: 400 }
        );

        assert.equal(state.transactionCalls, 1);
        assert.ok(state.lockedOrderFindOptions);
        assert.equal(state.orderSaveOptions, null);
        assert.equal(state.relayPointFindOptions, null);
        assert.equal(state.relayPointCreateCalls.length, 0);
    });

    it("échoue si l'enregistrement du point relais échoue", async () => {
        const { req, res } = prepareTest({
            previousStatus: "EN_ATTENTE",
        });

        state.deliveryType = "Point relais";
        state.relayPointCreateError = new Error(
            "Erreur simulée lors de la création du point relais"
        );

        req.body = {
            relayPoint: {
                relayPointId: "RELAY-123",
                relayPointName: "Point relais test",
                relayPointAddress: "10 rue du Test",
                relayPointPostalCode: "75001",
                relayPointCity: "Paris",
                relayPointCountry: "France",
            },
        };

        await assert.rejects(
            updateOrder(req, res),
            /Erreur simulée lors de la création du point relais/
        );

        assert.equal(state.transactionCalls, 1);
        assert.ok(state.lockedOrderFindOptions);
        assert.equal(state.lockedOrderFindOptions.transaction, transaction);
        assert.equal(
            state.lockedOrderFindOptions.lock.level,
            transaction.LOCK.UPDATE
        );
        assert.equal(state.lockedOrderFindOptions.lock.of, Order);
        assert.equal(state.orderSaveOptions.transaction, transaction);
        assert.equal(state.relayPointCreateCalls.length, 1);
        assert.equal(
            state.relayPointCreateCalls[0].options.transaction,
            transaction
        );
    });

    it("n'ajoute aucun email si la mise à jour SQL échoue", async () => {
        const { req, res } = prepareTest({
            previousStatus: "CONFIRMEE",
            nextStatus: "EXPEDIEE",
            updatedRows: 0,
        });

        await assert.rejects(
            updateOrder(req, res),
            { statusCode: 409 },
        );

        assert.equal(state.enqueueCalls.length, 0);
        assert.equal(state.transactionCalls, 1);
    });

    it("refuse la modification par un autre compte même si son email correspond", async () => {
        const { req, res } = prepareTest({
            previousStatus: "CONFIRMEE",
            nextStatus: "EXPEDIEE",
        });

        req.user.id = 1;
        req.user.role = "client";

        state.order.userId = 2;

        await assert.rejects(
            updateOrder(req, res),
            { statusCode: 403 },
        );

        assert.equal(state.transactionCalls, 0);
        assert.equal(state.updateCalls.length, 0);
        assert.equal(state.enqueueCalls.length, 0);
    });

    const invalidTransitions = [
        {
            name: "EN_ATTENTE vers LIVREE",
            previousStatus: "EN_ATTENTE",
            nextStatus: "LIVREE",
        },
        {
            name: "EN_PREPARATION vers EXPEDIEE",
            previousStatus: "EN_PREPARATION",
            nextStatus: "EXPEDIEE",
        },
        {
            name: "CONFIRMEE vers LIVREE",
            previousStatus: "CONFIRMEE",
            nextStatus: "LIVREE",
        },
        {
            name: "ANNULEE vers CONFIRMEE",
            previousStatus: "ANNULEE",
            nextStatus: "CONFIRMEE",
        },
    ];

    for (const scenario of invalidTransitions) {
        it(`refuse la transition ${scenario.name}`, async () => {
            const { req, res } = prepareTest(scenario);

            await assert.rejects(
                updateOrder(req, res),
                { statusCode: 400 },
            );

            assert.equal(state.transactionCalls, 0);
            assert.equal(state.updateCalls.length, 0);
            assert.equal(state.enqueueCalls.length, 0);
        });
    };
});