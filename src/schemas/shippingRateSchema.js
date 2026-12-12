import joi from 'joi';

const shippingRateFields = {
    shippingMethodId: joi.number()
        .integer()
        .min(1)
        .messages({
            'number.base': "L'identifiant du mode de livraison doit être un nombre",
            'number.integer': "L'identifiant du mode de livraison doit être un entier",
            'number.min': "L'identifiant du mode de livraison doit être positif",
            'any.required': "L'identifiant du mode de livraison est requis"
        }),

    minWeight: joi.number()
        .min(0)
        .precision(3)
        .messages({
            'number.base': 'Le poids minimum doit être un nombre',
            'number.min': 'Le poids minimum ne peut pas être négatif',
            'number.precision': 'Le poids minimum ne peut pas dépasser 3 décimales',
            'any.required': 'Le poids minimum est requis'
        }),

    maxWeight: joi.number()
        .min(0)
        .precision(3)
        .messages({
            'number.base': 'Le poids maximum doit être un nombre',
            'number.min': 'Le poids maximum ne peut pas être négatif',
            'number.precision': 'Le poids maximum ne peut pas dépasser 3 décimales',
            'any.required': 'Le poids maximum est requis'
        }),

    cost: joi.number()
        .min(0)
        .precision(2)
        .messages({
            'number.base': 'Le coût doit être un nombre',
            'number.min': 'Le coût ne peut pas être négatif',
            'number.precision': 'Le coût ne peut pas dépasser 2 décimales',
            'any.required': 'Le coût est requis'
        })
};

const validateWeightRange = (value, helpers) => {
    if (
        value.minWeight !== undefined &&
        value.maxWeight !== undefined &&
        value.maxWeight < value.minWeight
    ) {
        return helpers.error('any.invalid');
    }

    return value;
};

const weightRangeMessage = {
    'any.invalid': 'Le poids maximum doit être supérieur ou égal au poids minimum'
};

const createShippingRateSchema = joi.object({
    ...shippingRateFields,
    shippingMethodId: shippingRateFields.shippingMethodId.required(),
    minWeight: shippingRateFields.minWeight.required(),
    maxWeight: shippingRateFields.maxWeight.required(),
    cost: shippingRateFields.cost.required()
}).custom(validateWeightRange).messages(weightRangeMessage);

const updateShippingRateSchema = joi.object({
    ...shippingRateFields
}).min(1)
    .custom(validateWeightRange)
    .messages({
        'object.min': 'Au moins un champ doit être fourni pour la mise à jour',
        ...weightRangeMessage
    });

export { createShippingRateSchema, updateShippingRateSchema };