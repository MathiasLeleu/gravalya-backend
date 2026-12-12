import joi from 'joi';

const shippingMethodFields = {
    name: joi.string()
        .valid("Lettre Suivie", "Colissimo", "Mondial Relay", "Chronopost")
        .messages({
            'any.only': 'Le nom du mode de livraison est invalide',
            'any.required': 'Le nom du mode de livraison est requis'
        }),

    carrier: joi.string()
        .valid("La Poste", "Mondial Relay", "Chronopost")
        .messages({
            'any.only': 'Le transporteur est invalide',
            'any.required': 'Le transporteur est requis'
        }),

    deliveryType: joi.string()
        .valid("Domicile", "Point relais")
        .messages({
            'any.only': 'Le type de livraison est invalide',
            'any.required': 'Le type de livraison est requis'
        })
};

const validateCarrier = (value, helpers) => {
    const expectedCarriers = {
        "Lettre Suivie": "La Poste",
        "Colissimo": "La Poste",
        "Chronopost": "Chronopost",
        "Mondial Relay": "Mondial Relay"
    };

    if (
        value.name &&
        value.carrier &&
        expectedCarriers[value.name] !== value.carrier
    ) {
        return helpers.error('any.invalid');
    }

    if (
        value.name === "Lettre Suivie" &&
        value.deliveryType === "Point relais"
    ) {
        return helpers.error('any.invalid');
    }

    return value;
};

const createShippingMethodSchema = joi.object({
    ...shippingMethodFields,
    name: shippingMethodFields.name.required(),
    carrier: shippingMethodFields.carrier.required(),
    deliveryType: shippingMethodFields.deliveryType.required()
}).custom(validateCarrier).messages({
    'any.invalid': 'Combinaison de transporteur ou type de livraison invalide.'
});

const updateShippingMethodSchema = joi.object(
    shippingMethodFields
).min(1).custom(validateCarrier).messages({
    'object.min': 'Au moins un champ doit être fourni pour la mise à jour',
    'any.invalid': 'Combinaison de transporteur ou type de livraison invalide.'
});

export { createShippingMethodSchema, updateShippingMethodSchema };