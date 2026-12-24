import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { Op } from "sequelize";

const state = {
    shippingRate: null,
    shippingMethod: null,
    existingRate: null,
    findOneCalls: [],
    createCalls: [],
    updateCalls: [],
};

const ShippingRate = {
    findByPk: async () => state.shippingRate,

    findOne: async (options) => {
        state.findOneCalls.push(options);
        return state.existingRate;
    },

    create: async (values) => {
        state.createCalls.push(values);
        return { id: 2, ...values };
    },
};

const ShippingMethod = {
    findByPk: async () => state.shippingMethod,
};

mock.module(
    new URL("../src/models/Shipping_Rate.js", import.meta.url).href,
    { exports: { ShippingRate } },
);

mock.module(
    new URL("../src/models/Shipping_Method.js", import.meta.url).href,
    { exports: { ShippingMethod } },
);

let shippingRateController;

before(async () => {
    ({ shippingRateController } = await import(
        "../src/controllers/shippingRateController.js"
    ));
});

after(() => {
    mock.restoreAll();
});

function prepareTest() {
    state.shippingRate = null;
    state.shippingMethod = {
    id: 1,
        name: "Lettre Suivie",
        carrier: "La Poste",
        deliveryType: "Domicile",
    };
    state.existingRate = null;
    state.findOneCalls = [];
    state.createCalls = [];
    state.updateCalls = [];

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

describe("shippingRateController.createShippingRate", () => {
    it("crée un tarif Lettre Suivie valide", async () => {
        const { res } = prepareTest();

        await shippingRateController.createShippingRate(
            {
                body: {
                    shippingMethodId: 1,
                    minWeight: 0,
                    maxWeight: 20,
                    cost: 2.02,
                },
            },
            res
        );

        assert.equal(res.statusCode, 201);
        assert.equal(state.createCalls.length, 1);
        assert.equal(state.createCalls[0].maxWeight, 20);
        assert.equal(state.findOneCalls.length, 1);
    });

    it("refuse un tarif fixe pour Colissimo", async () => {
        prepareTest();

        state.shippingMethod.name = "Colissimo";

        await assert.rejects(
            shippingRateController.createShippingRate(
                {
                    body: {
                        shippingMethodId: 1,
                        minWeight: 0,
                        maxWeight: 20,
                        cost: 2.02,
                    },
                },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(state.createCalls.length, 0);
        assert.equal(state.findOneCalls.length, 0);
    });

    it("refuse une tranche qui chevauche un tarif existant", async () => {
        prepareTest();

        state.existingRate = { id: 5 };

        await assert.rejects(
            shippingRateController.createShippingRate(
                {
                    body: {
                        shippingMethodId: 1,
                        minWeight: 20,
                        maxWeight: 30,
                        cost: 3,
                    },
                },
                {}
            ),
            { statusCode: 409 }
        );

        assert.equal(state.createCalls.length, 0);
    });
});

describe("shippingRateController.updateShippingRate", () => {
    it("autorise la modification d'un tarif sans conflit avec lui-même", async () => {
        const { res } = prepareTest();

        state.shippingRate = {
            id: 1,
            shippingMethodId: 1,
            minWeight: "0.000",
            maxWeight: "20.000",
            cost: "2.02",

            async update(values) {
                state.updateCalls.push(values);
            },
        };

        await shippingRateController.updateShippingRate(
            {
                params: { id: "1" },
                body: { cost: 2.50 },
            },
            res
        );

        assert.equal(res.statusCode, 200);
        assert.equal(state.updateCalls.length, 1);
        assert.equal(state.findOneCalls.length, 1);
        assert.equal(state.findOneCalls[0].where.id[Op.ne], 1);
    });

    it("refuse une modification qui crée un chevauchement", async () => {
        prepareTest();

        state.shippingRate = {
            id: 1,
            shippingMethodId: 1,
            minWeight: "0.000",
            maxWeight: "20.000",
            cost: "2.02",
            async update() {
                state.updateCalls.push(true);
            },
        };

        state.existingRate = { id: 2 };

        await assert.rejects(
            shippingRateController.updateShippingRate(
                {
                    params: { id: "1" },
                    body: {
                        minWeight: 10,
                        maxWeight: 25,
                    },
                },
                {}
            ),
            { statusCode: 409 }
        );

        assert.equal(state.updateCalls.length, 0);
    });

    it("refuse une tranche dont le poids maximum est inférieur au minimum", async () => {
        prepareTest();

        state.shippingRate = {
            id: 1,
            shippingMethodId: 1,
            minWeight: "0.000",
            maxWeight: "20.000",
            cost: "2.02",
            async update() {
                state.updateCalls.push(true);
            },
        };

        await assert.rejects(
            shippingRateController.updateShippingRate(
                {
                    params: { id: "1" },
                    body: {
                        minWeight: 30,
                        maxWeight: 20,
                    },
                },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(state.updateCalls.length, 0);
        assert.equal(state.findOneCalls.length, 0);
    });
});