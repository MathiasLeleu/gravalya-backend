import { describe, it, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";

const state = {
    order: null,
    products: [],
    shippingMethod: null,
    shippingRate: null,
    sendcloudOptions: [],
    orderCreates: [],
    orderLineCreates: [],
    relayPointCreates: [],
    decrements: [],
    transactionCalls: 0,
    queries: [],
    sendcloudCalls: [],
    transactionRollbacks: 0,
    failRelayPointCreate: false,
};

const transaction = {
    LOCK: {
        UPDATE: "UPDATE",
    },
};

const Order = {
    findOne: async () => state.order,
    create: async (values, options) => {
        state.orderCreates.push({ values, options });
        return { id: 1, ...values };
    },
    findByPk: async () => ({
        id: 1,
        orderLines: [],
    }),
};

const OrderLine = {
    bulkCreate: async (values, options) => {
        state.orderLineCreates.push({ values, options });
    },
};

const OrderRelayPoint = {
    create: async (values, options) => {
        if (state.failRelayPointCreate) {
            throw new Error("Erreur simulée de création du point relais");
        }

        state.relayPointCreates.push({ values, options });
    },
};

const Product = {
    findAll: async () => state.products,
    decrement: async (field, options) => {
        state.decrements.push({ field, options });
    },
};

const ShippingMethod = {
    findByPk: async () => state.shippingMethod,
};

const ShippingRate = {
    findOne: async () => state.shippingRate,
};

const User = {
    findByPk: async () => null,
};

const sequelize = {
    query: async (...args) => {
        state.queries.push(args);
    },
    transaction: async (callback) => {
        state.transactionCalls++;

        try {
            return await callback(transaction);
        } catch (error) {
            state.transactionRollbacks++;
            throw error;
        }
    },
};

const sendcloudService = {
    getShippingOptions: async (params) => {
        state.sendcloudCalls.push(params);

        return {
            data: state.sendcloudOptions,
        };
    },
};

mock.module(
    new URL("../src/models/Order.js", import.meta.url).href,
    { exports: { Order } },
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
    new URL("../src/models/User.js", import.meta.url).href,
    { exports: { User } },
);

mock.module(
    new URL("../src/models/connection.js", import.meta.url).href,
    { exports: { sequelize } },
);

mock.module(
    new URL("../src/services/sendcloudService.js", import.meta.url).href,
    { exports: { default: sendcloudService } },
);

mock.module(
    new URL("../src/services/sendcloudShipmentService.js", import.meta.url).href,
    { exports: { default: {} } },
);

mock.module(
    new URL("../src/services/emailOutboxService.js", import.meta.url).href,
    { exports: { enqueueEmail: async () => ({}) } },
);

mock.module(
    new URL("../src/services/stripeService.js", import.meta.url).href,
    { exports: { stripe: {} } },
);

let createOrder;

before(async () => {
    ({ orderController: { createOrder } } =
        await import("../src/controllers/orderController.js"));
});

beforeEach(() => {
    state.order = null;
    state.products = [];
    state.shippingMethod = null;
    state.shippingRate = null;
    state.sendcloudOptions = [];
    state.orderCreates = [];
    state.orderLineCreates = [];
    state.relayPointCreates = [];
    state.decrements = [];
    state.transactionCalls = 0;
    state.queries = [];
    state.sendcloudCalls = [];
    state.failRelayPointCreate = false;
    state.transactionRollbacks = 0;
});

describe("orderController.createOrder", () => {
    const validKey = "123e4567-e89b-42d3-a456-426614174000";

    const makeRequest = (overrides = {}) => ({
        get: () => validKey,
        user: null,
        body: {
            items: [{ productId: 1, quantity: 1 }],
            customerEmail: "client@example.com",
            shippingMethodId: 1,
            shippingFirstName: "Jean",
            shippingLastName: "Dupont",
            shippingCountry: "France",
            shippingAddress: "1 rue de Paris",
            shippingPostalCode: "75001",
            shippingCity: "Paris",
            shippingPhone: "0612345678",
            ...overrides,
        },
    });

    const makeResponse = () => ({
        statusCode: null,
        data: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(data) {
            this.data = data;
            return this;
        },
    });

    it("refuse une clé d'idempotence invalide", async () => {
        const req = makeRequest();
        req.get = () => "invalid";

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );
    });

    it("refuse une commande sans produit", async () => {
        const req = makeRequest({ items: [] });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );
    });

    it("refuse des informations de livraison incomplètes", async () => {
        const req = makeRequest({ shippingAddress: "" });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );
    });

    it("refuse une quantité supérieure à 100", async () => {
        const req = makeRequest({
            items: [{ productId: 1, quantity: 101 }],
        });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );
    });

    it("retourne une commande existante pour une clé déjà utilisée", async () => {
        const existingOrder = {
            id: 42,
            customerEmail: "client@example.com",
            userId: null,
        };

        state.order = existingOrder;

        const res = makeResponse();

        await createOrder(makeRequest(), res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.data, existingOrder);
        assert.equal(state.transactionCalls, 0);
    });

    it("refuse une clé déjà associée à un autre client", async () => {
        state.order = {
            id: 42,
            customerEmail: "autre@example.com",
            userId: null,
        };

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 409 },
        );
    });

    it("refuse un produit inexistant", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 404 },
        );
    });

    it("refuse un produit inactif", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: false,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );
    });

    it("refuse une commande lorsque le stock est insuffisant", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 0,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 409 },
        );
    });

    it("refuse une couleur qui ne fait pas partie des options du produit", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit personnalisé",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {
                colors: ["Noir", "Blanc"],
            },
        }];

        const req = makeRequest({
            items: [{
                productId: 1,
                quantity: 1,
                customization: {
                    color: "Rouge",
                },
            }],
        });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );
    });

    it("accepte et normalise une couleur valide", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit personnalisé",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {
                colors: ["Noir", "Blanc"],
            },
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.sendcloudOptions = [{
            code: "colissimo:home/fr",
            quotes: [{
                price: {
                    total: {
                        value: "5.90",
                    },
                },
            }],
        }];

        const res = makeResponse();

        await createOrder(
            makeRequest({
                shippingOptionCode: "colissimo:home/fr",
                items: [{
                    productId: 1,
                    quantity: 1,
                    customization: {
                        color: "  Noir  ",
                    },
                }],
            }),
            res,
        );

        assert.equal(res.statusCode, 201);

        assert.deepEqual(
            state.orderLineCreates[0].values[0].customization,
            { color: "Noir" },
        );
    });

    it("refuse une commande lorsque le texte personnalisé obligatoire est absent", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit personnalisé",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {
                text: {
                    enabled: true,
                    required: true,
                    maxLength: 30,
                },
            },
        }];

        await assert.rejects(
            createOrder(
                makeRequest({
                    items: [{
                        productId: 1,
                        quantity: 1,
                        customization: {
                            text: "   ",
                        },
                    }],
                }),
                makeResponse(),
            ),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("refuse un texte personnalisé qui dépasse la longueur maximale", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit personnalisé",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {
                text: {
                    enabled: true,
                    required: false,
                    maxLength: 5,
                },
            },
        }];

        await assert.rejects(
            createOrder(
                makeRequest({
                    items: [{
                        productId: 1,
                        quantity: 1,
                        customization: {
                            text: "Bonjour",
                        },
                    }],
                }),
                makeResponse(),
            ),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("accepte et normalise un texte personnalisé valide", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit personnalisé",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {
                text: {
                    enabled: true,
                    required: true,
                    maxLength: 30,
                },
            },
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.sendcloudOptions = [{
            code: "colissimo:home/fr",
            quotes: [{
                price: {
                    total: {
                        value: "5.90",
                    },
                },
            }],
        }];

        const res = makeResponse();

        await createOrder(
            makeRequest({
                shippingOptionCode: "colissimo:home/fr",
                items: [{
                    productId: 1,
                    quantity: 1,
                    customization: {
                        text: "  Joyeux anniversaire  ",
                    },
                }],
            }),
            res,
        );

        assert.equal(res.statusCode, 201);

        assert.deepEqual(
            state.orderLineCreates[0].values[0].customization,
            { text: "Joyeux anniversaire" },
        );
    });

    it("refuse les champs de personnalisation inconnus", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(
                makeRequest({
                    items: [{
                        productId: 1,
                        quantity: 1,
                        customization: {
                            engraving: "Texte non autorisé",
                        },
                    }],
                }),
                makeResponse(),
            ),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("refuse une personnalisation envoyée sous forme de tableau", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(
                makeRequest({
                    items: [{
                        productId: 1,
                        quantity: 1,
                        customization: ["Noir"],
                    }],
                }),
                makeResponse(),
            ),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("refuse deux lignes avec le même produit et la même personnalisation", async () => {
        const req = makeRequest({
            items: [
                {
                    productId: 1,
                    quantity: 1,
                    customization: { color: "Noir" },
                },
                {
                    productId: 1,
                    quantity: 2,
                    customization: { color: "Noir" },
                },
            ],
        });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.transactionCalls, 0);
        assert.equal(state.orderCreates.length, 0);
    });

    it("accepte deux lignes du même produit avec des personnalisations différentes", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [
            {
                id: 1,
                name: "Produit test",
                active: true,
                madeToOrder: false,
                stockQuantity: 10,
                price: "10.00",
                weight: 100,
                customizationOptions: { colors: ["Noir", "Blanc"] },
                decrement: async (...args) => {
                    state.decrements.push(args);
                },
            },
        ];

        state.sendcloudOptions = [
            {
                code: "colissimo:home/fr",
                shipping_method: {
                    name: "Colissimo",
                },
                quotes: [{ price: 5 }],
            },
        ];

        state.sendcloudOptions = [
            {
                code: "colissimo:home/fr",
                quotes: [
                    {
                        price: {
                            total: {
                                value: "5.00",
                            },
                        },
                    },
                ],
            },
        ];

        const req = makeRequest({
            shippingOptionCode: "colissimo:home/fr",
            items: [
                {
                    productId: 1,
                    quantity: 1,
                    customization: { color: "Noir" },
                },
                {
                    productId: 1,
                    quantity: 2,
                    customization: { color: "Blanc" },
                },
            ],
        });

        await createOrder(req, makeResponse());

        assert.equal(state.orderLineCreates.length, 1);
        assert.equal(state.orderLineCreates[0].values.length, 2);
        assert.equal(
            state.orderLineCreates[0].values[0].customization.color,
            "Noir",
        );
        assert.equal(
            state.orderLineCreates[0].values[1].customization.color,
            "Blanc",
        );
    });

    it("refuse une livraison en point relais sans point relais fourni", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Point relais",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("refuse un point relais pour une livraison à domicile", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        const req = makeRequest({
            relayPoint: {
                relayPointId: 123,
                relayPointName: "Relais test",
                relayPointAddress: "1 rue de Paris",
                relayPointPostalCode: "75001",
                relayPointCity: "Paris",
                relayPointCountry: "France",
            },
        });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("refuse un code Sendcloud qui ne correspond pas à la méthode choisie", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        const req = makeRequest({
            shippingOptionCode: "chronopost:18",
        });

        await assert.rejects(
            createOrder(req, makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
    });

    it("crée une commande avec un devis Sendcloud valide", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.sendcloudOptions = [{
            code: "colissimo:home/fr",
            quotes: [{
                price: {
                    total: {
                        value: "5.90",
                    },
                },
            }],
        }];

        const res = makeResponse();

        await createOrder(
            makeRequest({
                shippingOptionCode: "colissimo:home/fr",
            }),
            res,
        );

        assert.equal(res.statusCode, 201);
        assert.equal(state.orderCreates.length, 1);
        assert.equal(state.orderCreates[0].values.amount, "10.00");
        assert.equal(state.orderCreates[0].values.shippingCost, "5.90");
        assert.equal(state.orderLineCreates.length, 1);
        assert.equal(state.orderLineCreates[0].values.length, 1);
        assert.equal(state.orderLineCreates[0].values[0].productId, 1);
        assert.equal(state.orderLineCreates[0].values[0].quantity, 1);
        assert.equal(state.orderLineCreates[0].options.transaction, transaction);
        assert.equal(state.decrements.length, 1);
        assert.equal(state.decrements[0][0], "stockQuantity");
        assert.equal(state.decrements[0][1].by, 1);
        assert.equal(state.decrements[0][1].transaction, transaction);
        assert.equal(state.sendcloudCalls.length, 1);
        assert.equal(state.sendcloudCalls[0].postalCode, "75001");
        assert.equal(state.sendcloudCalls[0].city, "Paris");
        assert.equal(state.sendcloudCalls[0].weight, 0.1);
        assert.equal(state.sendcloudCalls[0].carrierCode, "colissimo");
        assert.equal(state.sendcloudCalls[0].deliveryType, "Domicile");
    });

    it("refuse une commande si Sendcloud ne retourne pas le devis demandé", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
        }];

        state.sendcloudOptions = [];

        await assert.rejects(
            createOrder(
                makeRequest({
                    shippingOptionCode: "colissimo:home/fr",
                }),
                makeResponse(),
            ),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
    });

    it("refuse la Lettre Suivie au-delà de 20 g", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 21,
            customizationOptions: {},
        }];

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
    });

    it("crée une commande avec un tarif Lettre Suivie valide", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 20,
            customizationOptions: {},
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.shippingRate = {
            id: 7,
            cost: "2.02",
        };

        const res = makeResponse();

        await createOrder(makeRequest(), res);

        assert.equal(res.statusCode, 201);
        assert.equal(state.orderCreates.length, 1);
        assert.equal(state.orderCreates[0].values.shippingCost, "2.02");
        assert.equal(state.orderCreates[0].values.shippingRateId, 7);
        assert.equal(state.sendcloudCalls.length, 0);
        assert.equal(state.decrements.length, 1);
    });

    it("refuse la Lettre Suivie lorsqu'aucun tarif ne correspond au poids", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 20,
            customizationOptions: {},
        }];

        state.shippingRate = null;

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
        assert.equal(state.sendcloudCalls.length, 0);
    });

    it("refuse un tarif Lettre Suivie avec un coût négatif", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 20,
            customizationOptions: {},
        }];

        state.shippingRate = {
            id: 7,
            cost: "-2.02",
        };

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
    });

    it("refuse un tarif Lettre Suivie avec un coût non numérique", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 20,
            customizationOptions: {},
        }];

        state.shippingRate = {
            id: 7,
            cost: "invalide",
        };

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
    });

    it("refuse un tarif Lettre Suivie sans coût renseigné", async () => {
        state.shippingMethod = {
            name: "Lettre Suivie",
            deliveryType: "Domicile",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 20,
            customizationOptions: {},
        }];

        state.shippingRate = {
            id: 7,
            cost: null,
        };

        await assert.rejects(
            createOrder(makeRequest(), makeResponse()),
            { statusCode: 400 },
        );

        assert.equal(state.orderCreates.length, 0);
        assert.equal(state.decrements.length, 0);
    });

    it("crée une commande avec un point relais valide", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Point relais",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.sendcloudOptions = [{
            code: "colissimo:post-office",
            quotes: [{
                price: { total: { value: "5.90" } },
            }],
        }];

        const relayPoint = {
            relayPointId: "12345",
            relayPointName: "Point relais test",
            relayPointAddress: "10 rue de Paris",
            relayPointPostalCode: "75001",
            relayPointCity: "Paris",
        };

        const res = makeResponse();

        await createOrder(
            makeRequest({
                shippingOptionCode: "colissimo:post-office",
                relayPoint,
            }),
            res,
        );

        assert.equal(res.statusCode, 201);
        assert.equal(state.orderCreates.length, 1);
        assert.equal(state.relayPointCreates.length, 1);

        assert.deepEqual(state.relayPointCreates[0].values, {
            orderId: 1,
            relayPointId: "12345",
            relayPointName: "Point relais test",
            relayPointAddress: "10 rue de Paris",
            relayPointPostalCode: "75001",
            relayPointCity: "Paris",
            relayPointCountry: "France",
        });

        assert.equal(
            state.relayPointCreates[0].options.transaction,
            transaction,
        );

        assert.equal(state.decrements.length, 1);
    });

    it("annule la transaction si la création du point relais échoue", async () => {
        state.shippingMethod = {
            name: "Colissimo",
            deliveryType: "Point relais",
        };

        state.products = [{
            id: 1,
            name: "Produit test",
            active: true,
            stockQuantity: 10,
            madeToOrder: false,
            price: 10,
            weight: 100,
            customizationOptions: {},
            decrement: async (...args) => {
                state.decrements.push(args);
            },
        }];

        state.sendcloudOptions = [{
            code: "colissimo:post-office",
            quotes: [{
                price: { total: { value: "5.90" } },
            }],
        }];

        state.failRelayPointCreate = true;

        await assert.rejects(
            createOrder(
                makeRequest({
                    shippingOptionCode: "colissimo:post-office",
                    relayPoint: {
                        relayPointId: "12345",
                        relayPointName: "Point relais test",
                        relayPointAddress: "10 rue de Paris",
                        relayPointPostalCode: "75001",
                        relayPointCity: "Paris",
                    },
                }),
                makeResponse(),
            ),
            /Erreur simulée de création du point relais/,
        );

        assert.equal(state.transactionRollbacks, 1);
        assert.equal(state.relayPointCreates.length, 0);
        assert.equal(state.orderCreates.length, 1);
        assert.equal(state.orderLineCreates.length, 1);
        assert.equal(state.decrements.length, 1);
    });
});