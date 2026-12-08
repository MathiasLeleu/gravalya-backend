import { User } from '../models/User.js';
import { Order } from '../models/Order.js';
import argon2 from 'argon2';
import { badRequest, conflict, notFound, forbidden } from '../utils/error.js';

import { sequelize } from "../models/connection.js";
import { enqueueEmail } from "../services/emailOutboxService.js";
import { generateEmailVerificationToken, hashEmailVerificationToken, } from "../services/emailVerificationService.js";
import { Op } from 'sequelize';

const userController = {

    // Get all users
    async showAllUsers(req, res) {
        const users = await User.findAll({
            attributes: { exclude: ['password'] }
        });

        res.status(200).json(users);
    },


    // Get a single user by ID
    async showOneUser(req, res) {
        const userId = parseInt(req.params.id, 10);

        // Un utilisateur ne peut consulter que son propre compte,
        // sauf s'il est administrateur.
        if (req.user.id !== userId && req.user.role !== 'admin') {
            forbidden("Vous n'êtes pas autorisé à consulter cet utilisateur.");
        }

        const user = await User.findByPk(userId, {
            attributes: { exclude: ['password'] },
            include: [
                {
                    association: 'orders',
                    include: ['orderLines']
                },
            ]
        });

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        res.status(200).json(user);
    },


    // Get the authenticated user
    async showMe(req, res) {
        const user = await User.findByPk(req.user.id, {
            attributes: { exclude: ['password'] }
        });

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        res.status(200).json({
            user
        });
    },

        // Resend an email verification link
    async resendVerificationEmail(req, res) {
        const normalizedEmail = req.body.email.trim().toLowerCase();

        await sequelize.transaction(async (transaction) => {
            const user = await User.findOne({
                where: sequelize.where(
                    sequelize.fn('LOWER', sequelize.col('email')),
                    normalizedEmail
                ),
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            if (!user || user.emailVerified) {
                return;
            }

            const { token, tokenHash, expiresAt } =
                generateEmailVerificationToken();

            user.emailVerificationTokenHash = tokenHash;
            user.emailVerificationExpiresAt = expiresAt;

            await user.save({ transaction });

            const frontendUrl = new URL(
                process.env.FRONTEND_URL || 'http://localhost:5173'
            );

            const verificationUrl = new URL(
                '/verification-email',
                frontendUrl
            );

            verificationUrl.searchParams.set('token', token);

            await enqueueEmail({
                eventKey: `verification-${user.id}-${tokenHash}`,
                eventType: 'VERIFICATION_EMAIL',
                recipientEmail: normalizedEmail,
                payload: {
                    customerName: user.firstName,
                    verificationUrl: verificationUrl.toString(),
                },
                transaction,
            });
        });

        res.status(200).json({
            message: "Si cette adresse correspond à un compte non vérifié, un nouvel e-mail de vérification va être envoyé.",
        });
    },

        // Verify a user's email address
    async verifyEmail(req, res) {
        const { token } = req.body;

        const tokenHash = hashEmailVerificationToken(token);

        if (!tokenHash) {
            badRequest("Le lien de vérification est invalide ou expiré.");
        }

        await sequelize.transaction(async (transaction) => {
            const user = await User.findOne({
                where: {
                    emailVerificationTokenHash: tokenHash,
                },
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            if (
                !user ||
                !user.emailVerificationExpiresAt ||
                new Date(user.emailVerificationExpiresAt).getTime() <= Date.now()
            ) {
                badRequest("Le lien de vérification est invalide ou expiré.");
            }

            user.emailVerified = true;
            user.emailVerificationTokenHash = null;
            user.emailVerificationExpiresAt = null;

            await user.save({ transaction });

            await Order.update(
                { userId: user.id },
                {
                    where: {
                        userId: null,
                        [Op.and]: [
                            sequelize.where(
                                sequelize.fn('LOWER', sequelize.col('customer_email')),
                                user.email.toLowerCase()
                            ),
                        ],
                    },
                    transaction,
                }
            );
        });

        res.status(200).json({
            message: "Votre adresse e-mail a été vérifiée. Votre compte est activé.",
        });
    },

    // Create a new user
    async createUser(req, res) {
        const { firstName, lastName, email, password, confirmPassword } = req.body;

        if (!firstName || !lastName || !email || !password || !confirmPassword) {
            badRequest(
                'Les champs Prénom, Nom, Email, Mot de passe et Confirmation du mot de passe sont requis.'
            );
        }

        if (password !== confirmPassword) {
            badRequest('Le mot de passe et sa confirmation ne correspondent pas.');
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingEmail = await User.findOne({
            where: sequelize.where(
                sequelize.fn('LOWER', sequelize.col('email')),
                normalizedEmail
            ),
        });

        if (existingEmail) {
            conflict('Cet email est déjà utilisé.');
        }

        const { token, tokenHash, expiresAt } =
            generateEmailVerificationToken();

        let newUser;

        await sequelize.transaction(async (transaction) => {
            newUser = await User.create(
                {
                    firstName,
                    lastName,
                    email: normalizedEmail,
                    password,
                    emailVerified: false,
                    emailVerificationTokenHash: tokenHash,
                    emailVerificationExpiresAt: expiresAt,
                },
                { transaction }
            );

            const frontendUrl = new URL(
                process.env.FRONTEND_URL || 'http://localhost:5173'
            );

            const verificationUrl = new URL(
                '/verification-email',
                frontendUrl
            );

            verificationUrl.searchParams.set('token', token);

            await enqueueEmail({
                eventKey: `verification-${newUser.id}-${tokenHash}`,
                eventType: 'VERIFICATION_EMAIL',
                recipientEmail: normalizedEmail,
                payload: {
                    customerName: firstName,
                    verificationUrl: verificationUrl.toString(),
                },
                transaction,
            });
        });

        res.status(201).json({
            message: 'Compte créé. Consultez votre boîte e-mail pour confirmer votre adresse.',
            user: {
                firstName: newUser.firstName,
                lastName: newUser.lastName,
                email: newUser.email,
                role: newUser.role,
            },
        });
    },

    // Update a user
    async updateUser(req, res) {
        const userId = parseInt(req.params.id);
        const user = await User.findByPk(userId);

        if (req.user.id !== userId && req.user.role !== 'admin') {
            forbidden("Vous n'êtes pas autorisé à modifier les données de cet utilisateur.")
        }

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        const {
            firstName,
            lastName,
            email,
            password,
            newPassword,
            confirmNewPassword
        } = req.body;

        // Modification du prénom
        if (firstName) {
            user.firstName = firstName;
        }

        // Modification du nom
        if (lastName) {
            user.lastName = lastName;
        }

        // Modification de l'email
        if (email) {
            const existingEmail = await User.findOne({
                where: { email }
            });

            if (existingEmail && existingEmail.id !== user.id) {
                conflict('Cet email est déjà utilisé.');
            }

            user.email = email;
        }

        // Modification du mot de passe
        if (password || newPassword || confirmNewPassword) {

            // Les trois champs sont obligatoires
            if (!password || !newPassword || !confirmNewPassword) {
                badRequest(
                    'Pour modifier le mot de passe, le mot de passe actuel, le nouveau mot de passe et sa confirmation sont requis.'
                );
            }

            // Vérification de l'ancien mot de passe
            const isMatching = await argon2.verify(
                user.password,
                password
            );

            if (!isMatching) {
                badRequest('Le mot de passe actuel est incorrect.');
            }

            // Vérification que le nouveau mot de passe
            // est différent de l'ancien
            const isSamePassword = await argon2.verify(
                user.password,
                newPassword
            );

            if (isSamePassword) {
                badRequest(
                    'Le nouveau mot de passe doit être différent de l\'ancien.'
                );
            }

            // Vérification de la confirmation
            if (newPassword !== confirmNewPassword) {
                badRequest(
                    'Le nouveau mot de passe et sa confirmation ne correspondent pas.'
                );
            }

            // Le hook beforeUpdate de User.js
            // se chargera de hasher le nouveau mot de passe
            user.password = newPassword;
        }

        await user.save();

        const updatedUserWithoutPassword = {
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role
        };

        res.status(200).json(updatedUserWithoutPassword);
    },



    
    // Delete a user
    async deleteUser(req, res) {
        const userId = parseInt(req.params.id, 10);

        // Vérification des autorisations
        if (req.user.id !== userId && req.user.role !== "admin") {
            forbidden("Vous n'êtes pas autorisé à supprimer cet utilisateur.");
        }

        const user = await User.findByPk(userId);

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        // Protection des comptes administrateurs
        if (user.role === "admin") {
            forbidden("La suppression d'un compte administrateur est interdite.");
        }

        await user.destroy();

        res.status(200).json({
            message: "Utilisateur supprimé avec succès.",
        });
    }

};

export { userController };