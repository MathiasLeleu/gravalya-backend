import { ShippingMethod } from "../models/Shipping_Method.js";
import { conflict, notFound, badRequest } from "../utils/error.js";
import { Op } from "sequelize";

const shippingMethodController = {

    // Get all shipping methods
    async showAllShippingMethods(req, res) {
        const shippingMethods = await ShippingMethod.findAll();
        res.status(200).json(shippingMethods);
    },

    // Get one shipping method
    async showOneShippingMethod(req, res) {
        const shippingMethodId = parseInt(req.params.id);
        const shippingMethod = await ShippingMethod.findByPk(shippingMethodId);

        if (!shippingMethod) {
            notFound("Mode de livraison non trouvé.");
        }

        res.status(200).json(shippingMethod);
    },

    // Create a new shipping method
    async createShippingMethod(req, res) {
        const { name, carrier, deliveryType } = req.body;

        const existingShippingMethod = await ShippingMethod.findOne({
            where: {
                name, carrier, deliveryType
            }
        });

        if (existingShippingMethod) {
            conflict("Ce mode de livraison existe déjà.");
        }

        const newShippingMethod = await ShippingMethod.create({
            name, carrier, deliveryType
        });

        res.status(201).json(newShippingMethod);
    },

    // Update an existing shipping method
    async updateShippingMethod(req, res) {
        const shippingMethodId = parseInt(req.params.id);
        const shippingMethod = await ShippingMethod.findByPk(shippingMethodId);

        if (!shippingMethod) {
            notFound("Mode de livraison non trouvé.");
        }

        const newValues = {
            name: req.body.name ?? shippingMethod.name,
            carrier: req.body.carrier ?? shippingMethod.carrier,
            deliveryType: req.body.deliveryType ?? shippingMethod.deliveryType,
        };

        const expectedCarriers = {
            "Lettre Suivie": "La Poste",
            "Colissimo": "La Poste",
            "Chronopost": "Chronopost",
            "Mondial Relay": "Mondial Relay",
        };

        if (expectedCarriers[newValues.name] !== newValues.carrier) {
            badRequest("Le transporteur ne correspond pas au mode de livraison.");
        }

        if (
            newValues.name === "Lettre Suivie" &&
            newValues.deliveryType !== "Domicile"
        ) {
            badRequest(
                "La Lettre Suivie est réservée à la livraison à domicile."
            );
        }

        const existingShippingMethod = await ShippingMethod.findOne({
            where: {
                ...newValues,
                id: { [Op.ne]: shippingMethodId },
            },
        });

        if (existingShippingMethod) {
            conflict("Ce mode de livraison existe déjà.");
        }

        await shippingMethod.update(req.body);

        res.status(200).json(shippingMethod);
    }


}

export { shippingMethodController }