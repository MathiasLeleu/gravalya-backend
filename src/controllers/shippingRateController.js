import { Op } from "sequelize";
import { ShippingRate } from "../models/Shipping_Rate.js";
import { ShippingMethod } from "../models/Shipping_Method.js";
import { notFound, badRequest, conflict } from "../utils/error.js";

const validateShippingMethod = (shippingMethod) => {
    const isLetter = shippingMethod.id === 1 &&
        shippingMethod.name === "Lettre Suivie" &&
        shippingMethod.deliveryType === "Domicile";

    const isMondialRelay =
        shippingMethod.name === "Mondial Relay" &&
        shippingMethod.carrier === "Mondial Relay" &&
        ["Domicile", "Point relais"].includes(shippingMethod.deliveryType);

    if (!isLetter && !isMondialRelay) {
        badRequest(
            "Les tarifs fixes sont réservés à Lettre Suivie et Mondial Relay."
        );
    }
};

const validateNoOverlappingRate = async ({
    shippingMethodId,
    minWeight,
    maxWeight,
    excludeId = null,
}) => {
    const where = {
        shippingMethodId,
        minWeight: { [Op.lte]: maxWeight },
        maxWeight: { [Op.gte]: minWeight },
    };

    if (excludeId !== null) {
        where.id = { [Op.ne]: excludeId };
    }

    const overlappingRate = await ShippingRate.findOne({ where });

    if (overlappingRate) {
        conflict("Cette tranche de poids chevauche un tarif existant.");
    }
};

const shippingRateController = {
    // Get all shipping rates
    async showAllShippingRates(req, res) {
        const shippingRates = await ShippingRate.findAll({
            include: [{ association: "shippingMethod" }],
        });

        res.status(200).json(shippingRates);
    },

    // Get one shipping rate
    async showOneShippingRate(req, res) {
        const shippingRateId = parseInt(req.params.id);
        const shippingRate = await ShippingRate.findByPk(shippingRateId, {
            include: [{ association: "shippingMethod" }],
        });

        if (!shippingRate) {
            notFound("Tarif de livraison non trouvé.");
        }

        res.status(200).json(shippingRate);
    },

    // Create a new shipping rate
    async createShippingRate(req, res) {
        const { shippingMethodId, minWeight, maxWeight, cost } = req.body;

        const shippingMethod = await ShippingMethod.findByPk(shippingMethodId);

        if (!shippingMethod) {
            notFound("Mode de livraison non trouvé.");
        }

        validateShippingMethod(shippingMethod);

        await validateNoOverlappingRate({
            shippingMethodId,
            minWeight,
            maxWeight,
        });

        const newShippingRate = await ShippingRate.create({
            shippingMethodId,
            minWeight,
            maxWeight,
            cost,
        });

        res.status(201).json(newShippingRate);
    },

    // Update an existing shipping rate
    async updateShippingRate(req, res) {
        const shippingRateId = parseInt(req.params.id);
        const shippingRate = await ShippingRate.findByPk(shippingRateId);

        if (!shippingRate) {
            notFound("Tarif de livraison non trouvé.");
        }

        const {
            shippingMethodId,
            minWeight,
            maxWeight,
        } = req.body;

        const newShippingMethodId =
            shippingMethodId ?? shippingRate.shippingMethodId;
        const newMinWeight = minWeight ?? shippingRate.minWeight;
        const newMaxWeight = maxWeight ?? shippingRate.maxWeight;

        if (Number(newMaxWeight) < Number(newMinWeight)) {
            badRequest(
                "Le poids maximum doit être supérieur ou égal au poids minimum."
            );
        }

        const shippingMethod = await ShippingMethod.findByPk(
            newShippingMethodId
        );

        if (!shippingMethod) {
            notFound("Mode de livraison non trouvé.");
        }

        validateShippingMethod(shippingMethod);

        await validateNoOverlappingRate({
            shippingMethodId: newShippingMethodId,
            minWeight: newMinWeight,
            maxWeight: newMaxWeight,
            excludeId: shippingRateId,
        });

        await shippingRate.update(req.body);

        res.status(200).json(shippingRate);
    },
};

export { shippingRateController };