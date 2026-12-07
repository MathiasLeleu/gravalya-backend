import joi from 'joi';

const loginSchema = joi.object({
    email: joi.string()
        .trim()
        .lowercase()
        .email()
        .max(100)
        .required(),

    password: joi.string()
        .required()
});

const verifyEmailSchema = joi.object({
    token: joi.string()
        .hex()
        .length(64)
        .required(),
});

const resendVerificationEmailSchema = joi.object({
    email: joi.string()
        .trim()
        .lowercase()
        .email()
        .max(100)
        .required(),
});

export { loginSchema, verifyEmailSchema, resendVerificationEmailSchema };