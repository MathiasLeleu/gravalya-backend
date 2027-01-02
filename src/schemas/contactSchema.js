import joi from "joi";

const createContactSchema = joi.object({
    name: joi.string()
        .trim()
        .min(2)
        .max(100)
        .required(),

    email: joi.string()
        .trim()
        .lowercase()
        .email()
        .max(100)
        .required(),

    subject: joi.string()
        .trim()
        .min(3)
        .max(150)
        .required(),

    message: joi.string()
        .trim()
        .min(20)
        .max(5000)
        .required(),
});

export { createContactSchema };