import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { Op } from "sequelize";

import { createShippingMethodSchema } from "../src/schemas/shippingMethodSchema.js";

const state = {
    shippingMethod: null,
    existingMethod: null,
    findOneCalls: [],
    createCalls: [],
    updateCalls: [],
};

const ShippingMethod = {
    findByPk: async () => state.shippingMethod,

    findOne: async (options) => {
        state.findOneCalls.push(options);
        return state.existingMethod;
    },

    create: async (values) => {
        state.createCalls.push(values);
        return { id: 2, ...values };
    },
};

mock.module(
    new URL("../src/models/Shipping_Method.js", import.meta.url).href,
    { exports: { ShippingMethod } },
);

let shippingMethodController;

before(async () => {
    ({ shippingMethodController } = await import(
        "../src/controllers/shippingMethodController.js"
    ));
});

after(() => {
    mock.restoreAll();
});

function prepareTest() {
    state.shippingMethod = null;
    state.existingMethod = null;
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

describe("shippingMethodController.createShippingMethod", () => {
    it("crée une Lettre Suivie à domicile", async () => {
        const { res } = prepareTest();

        await shippingMethodController.createShippingMethod(
            {
                body: {
                    name: "Lettre Suivie",
                    carrier: "La Poste",
                    deliveryType: "Domicile",
                },
            },
            res
        );

        assert.equal(res.statusCode, 201);
        assert.equal(state.createCalls.length, 1);
    });

    it("refuse une Lettre Suivie en point relais dans le schéma Joi", () => {
        const { error } = createShippingMethodSchema.validate({
            name: "Lettre Suivie",
            carrier: "La Poste",
            deliveryType: "Point relais",
        });

        assert.ok(error);
    });

    it("refuse un mode de livraison déjà existant", async () => {
        prepareTest();
        state.existingMethod = { id: 1 };

        await assert.rejects(
            shippingMethodController.createShippingMethod(
                {
                    body: {
                        name: "Colissimo",
                        carrier: "La Poste",
                        deliveryType: "Domicile",
                    },
                },
                {}
            ),
            { statusCode: 409 }
        );

        assert.equal(state.createCalls.length, 0);
    });
});

describe("shippingMethodController.updateShippingMethod", () => {
    it("refuse de transformer une Lettre Suivie en point relais", async () => {
        prepareTest();

        state.shippingMethod = {
            id: 1,
            name: "Lettre Suivie",
            carrier: "La Poste",
            deliveryType: "Domicile",

            async update(values) {
                state.updateCalls.push(values);
            },
        };

        await assert.rejects(
            shippingMethodController.updateShippingMethod(
                {
                    params: { id: "1" },
                    body: { deliveryType: "Point relais" },
                },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(state.updateCalls.length, 0);
        assert.equal(state.findOneCalls.length, 0);
    });

    it("refuse de transformer un autre mode en Lettre Suivie point relais", async () => {
        prepareTest();

        state.shippingMethod = {
            id: 1,
            name: "Colissimo",
            carrier: "La Poste",
            deliveryType: "Point relais",

            async update(values) {
                state.updateCalls.push(values);
            },
        };

        await assert.rejects(
            shippingMethodController.updateShippingMethod(
                {
                    params: { id: "1" },
                    body: { name: "Lettre Suivie" },
                },
                {}
            ),
            { statusCode: 400 }
        );

        assert.equal(state.updateCalls.length, 0);
    });

    it("autorise la modification d'une Lettre Suivie sans changer son type de livraison", async () => {
        prepareTest();

        state.shippingMethod = {
            id: 1,
            name: "Lettre Suivie",
            carrier: "La Poste",
            deliveryType: "Domicile",

            async update(values) {
                state.updateCalls.push(values);
            },
        };

        await shippingMethodController.updateShippingMethod(
            {
                params: { id: "1" },
                body: { carrier: "La Poste" },
            },
            {
                status(code) {
                    this.statusCode = code;
                    return this;
                },
                json(data) {
                    this.body = data;
                    return this;
                },
            }
        );

        assert.equal(state.updateCalls.length, 1);
    });

    it("exclut le mode actuel lors de la recherche de doublons", async () => {
        prepareTest();

        state.shippingMethod = {
            id: 1,
            name: "Lettre Suivie",
            carrier: "La Poste",
            deliveryType: "Domicile",

            async update(values) {
                state.updateCalls.push(values);
            },
        };

        await shippingMethodController.updateShippingMethod(
            {
                params: { id: "1" },
                body: { deliveryType: "Domicile" },
            },
            {
                status() {
                    return this;
                },
                json() {
                    return this;
                },
            }
        );

        assert.equal(state.findOneCalls[0].where.id[Op.ne], 1);
    });
});