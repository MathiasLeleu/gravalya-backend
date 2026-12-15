
import test from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";

// Simule le service : aucun appel à Sendcloud ni à PostgreSQL.
const state = {
    orderId: null,
    calls: 0,
    labelOrderId: null,
    labelCalls: 0,
    labelParcelId: null,
};

mock.module(
    new URL(
        "../src/services/sendcloudShipmentService.js",
        import.meta.url
    ).href,
    {
        exports: {
            default: {
                async createForOrder(orderId) {
                    state.orderId = orderId;
                    state.calls++;

                    return {
                        action: "DRY_RUN",
                        orderId,
                    };
                },
                async retryForOrder(orderId) {
                    state.orderId = orderId;
                    state.calls++;

                    return {
                        action: "DRY_RUN",
                        orderId,
                    };
                },
            },
        },
    }
);

mock.module(
    new URL("../src/models/Order.js", import.meta.url).href,
    {
        exports: {
            Order: {
                async findByPk(orderId) {
                    state.labelOrderId = orderId;

                    return {
                        id: orderId,
                        orderNumber: "CMD-TEST",
                        sendcloudParcelId: "764565139",
                    };
                },
            },
        },
    }
);

mock.module(
    new URL("../src/services/sendcloudService.js", import.meta.url).href,
    {
        exports: {
            default: {
                async getShipmentLabel(parcelId) {
                    state.labelCalls++;
                    state.labelParcelId = parcelId;

                    return Buffer.from("%PDF-1.4 test");
                },
            },
        },
    }
);

// Import effectué après l'installation du mock.
const { orderController } = await import(
    "../src/controllers/orderController.js"
);

test(
    "retrySendcloudShipment renvoie 200 avec le résultat du service",
    async () => {
        state.orderId = null;
        state.calls = 0;

        let statusCode;
        let responseBody;

        const req = {
            params: { id: "999" },
        };

        const res = {
            status(code) {
                statusCode = code;
                return this;
            },

            json(body) {
                responseBody = body;
                return this;
            },
        };

        await orderController.retrySendcloudShipment(req, res);

        assert.equal(statusCode, 200);
        assert.equal(state.calls, 1);
        assert.equal(state.orderId, 999);

        assert.deepEqual(responseBody, {
            message: "Traitement de la relance Sendcloud effectué.",
            result: {
                action: "DRY_RUN",
                orderId: 999,
            },
        });
    }
);

test(
    "createSendcloudShipment renvoie 200 avec le résultat du service",
    async () => {
        state.orderId = null;
        state.calls = 0;

        let statusCode;
        let responseBody;

        const req = {
            params: { id: "999" },
        };

        const res = {
            status(code) {
                statusCode = code;
                return this;
            },

            json(body) {
                responseBody = body;
                return this;
            },
        };

        await orderController.createSendcloudShipment(req, res);

        assert.equal(statusCode, 200);
        assert.equal(state.calls, 1);
        assert.equal(state.orderId, 999);

        assert.deepEqual(responseBody, {
            message: "Traitement de la création Sendcloud effectué.",
            result: {
                action: "DRY_RUN",
                orderId: 999,
            },
        });
    }
);

test(
    "downloadSendcloudLabel renvoie le PDF de l'étiquette",
    async () => {
        state.labelOrderId = null;
        state.labelCalls = 0;
        state.labelParcelId = null;

        let statusCode;
        let responseBody;
        const headers = {};

        const req = {
            params: { id: "999" },
        };

        const res = {
            setHeader(name, value) {
                headers[name] = value;
            },

            status(code) {
                statusCode = code;
                return this;
            },

            send(body) {
                responseBody = body;
                return this;
            },
        };

        await orderController.downloadSendcloudLabel(req, res);

        assert.equal(statusCode, 200);
        assert.equal(state.labelOrderId, 999);
        assert.equal(state.labelCalls, 1);
        assert.equal(state.labelParcelId, "764565139");

        assert.equal(headers["Content-Type"], "application/pdf");
        assert.match(
            headers["Content-Disposition"],
            /etiquette-CMD-TEST\.pdf/
        );

        assert.equal(responseBody.toString(), "%PDF-1.4 test");
    }
);