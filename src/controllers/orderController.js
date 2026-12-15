import { sequelize } from '../models/connection.js';
import { Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { OrderLine } from '../models/Order_Line.js';
import { OrderRelayPoint } from '../models/Order_Relay_Point.js';
import { Product } from '../models/Product.js';
import { ShippingMethod } from '../models/Shipping_Method.js';
import { ShippingRate } from '../models/Shipping_Rate.js';
import { Op } from 'sequelize';
import { badRequest, notFound, conflict, forbidden } from '../utils/error.js';
import sendcloudService from '../services/sendcloudService.js';
import sendcloudShipmentService from '../services/sendcloudShipmentService.js';
import { enqueueEmail } from "../services/emailOutboxService.js";
import { stripe } from "../services/stripeService.js";

function generateOrderNumber() {
    const date = new Date();
    const datePart = date.toISOString().slice(0, 10).replace(/-/g, "");
    const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();

    return `CMD-${datePart}-${randomPart}`;
}

// Includes standards réutilisés sur tous les endpoints qui renvoient une commande,
// pour garantir un "shape" de réponse cohérent partout.
const ORDER_INCLUDES = [
    { association: 'orderLines', include: ['product'] },
    { association: 'orderRelayPoint' },
    { association: 'shippingMethod' },
    { association: 'shippingRate' },
    { association: 'user', attributes: { exclude: ['password'] } },
];


function validateProductCustomization(product, customization) {
    if (
        customization === null ||
        typeof customization !== "object" ||
        Array.isArray(customization)
    ) {
        badRequest(
            `Les personnalisations du produit "${product.name}" sont invalides.`
        );
    }

    const allowedKeys = ["color", "text"];

    if (Object.keys(customization).some(
        (key) => !allowedKeys.includes(key)
    )) {
        badRequest(
            `Les personnalisations du produit "${product.name}" contiennent des champs invalides.`
        );
    }

    const options = product.customizationOptions || {};
    const normalized = {};

    // Validation de la couleur
    const colors = Array.isArray(options.colors)
        ? options.colors
        : [];

    if (colors.length > 0) {
        if (
            typeof customization.color !== "string" ||
            !colors.includes(customization.color.trim())
        ) {
            badRequest(
                `Veuillez choisir une couleur valide pour "${product.name}".`
            );
        }

        normalized.color = customization.color.trim();
    } else if (customization.color !== undefined) {
        badRequest(
            `Le produit "${product.name}" ne propose pas de choix de couleur.`
        );
    }

    // Validation du texte personnalisé
    const textOptions = options.text;
    const textEnabled = textOptions?.enabled === true;
    const text = customization.text;

    if (textEnabled) {
        const normalizedText =
            typeof text === "string" ? text.trim() : "";

        if (textOptions.required && !normalizedText) {
            badRequest(
                `Le texte personnalisé est requis pour "${product.name}".`
            );
        }

        const maxLength = Number(textOptions.maxLength) || 30;

        if (normalizedText.length > maxLength) {
            badRequest(
                `Le texte personnalisé de "${product.name}" ne doit pas dépasser ${maxLength} caractères.`
            );
        }

        if (normalizedText) {
            normalized.text = normalizedText;
        }
    } else if (text !== undefined && text !== "") {
        badRequest(
            `Le produit "${product.name}" ne propose pas de personnalisation par texte.`
        );
    }

    return normalized;
}

const orderController = {

    // Get all orders
    async showAllOrders(req, res) {
        const orders = await Order.findAll({
            include: ORDER_INCLUDES
        });

        res.status(200).json(orders);
    },

    // Rafraîchir les informations d'une expédition Sendcloud existante
    async refreshSendcloudShipment(req, res) {
        const orderId = Number(req.params.id);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            badRequest("Identifiant de commande invalide.");
        }

        const result =
            await sendcloudShipmentService.refreshShipmentForOrder(
                orderId
            );

        res.status(200).json({
            message: "Informations de livraison actualisées.",
            ...result,
        });
    },

    // Télécharger l'étiquette PDF d'une expédition Sendcloud
    async downloadSendcloudLabel(req, res) {
        const orderId = Number(req.params.id);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            badRequest("Identifiant de commande invalide.");
        }

        const order = await Order.findByPk(orderId);

        if (!order) {
            notFound("Commande introuvable.");
        }

        if (!order.sendcloudParcelId) {
            notFound("Aucun colis Sendcloud enregistré pour cette commande.");
        }

        const pdf = await sendcloudService.getShipmentLabel(
            order.sendcloudParcelId
        );

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="etiquette-${order.orderNumber}.pdf"`
        );

        return res.status(200).send(pdf);
    },

    // Créer une première expédition Sendcloud
    async createSendcloudShipment(req, res) {
        const orderId = Number(req.params.id);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            badRequest("Identifiant de commande invalide.");
        }

        const result = await sendcloudShipmentService.createForOrder(orderId);

        return res.status(200).json({
            message: "Traitement de la création Sendcloud effectué.",
            result,
        });
    },

    // Relancer la création d'une expédition Sendcloud après un échec
    async retrySendcloudShipment(req, res) {
        const orderId = Number(req.params.id);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            badRequest("Identifiant de commande invalide.");
        }

        const result = await sendcloudShipmentService.retryForOrder(orderId);

        return res.status(200).json({
            message: "Traitement de la relance Sendcloud effectué.",
            result,
        });
    },

    async showMyOrders(req, res) {
        const user = await User.findByPk(req.user.id);

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        const orders = await Order.findAll({
            where: {
                [Op.or]: [
                    {
                        userId: req.user.id,
                    },
                    {
                        customerEmail: user.email,
                    },
                ],
            },
            include: ORDER_INCLUDES,
            order: [["created_at", "DESC"]],
        });

        res.status(200).json(orders);
    },

    // Get a single order by ID
    async showOneOrder(req, res) {
        const orderId = parseInt(req.params.id);

        const order = await Order.findByPk(orderId, {
            include: ORDER_INCLUDES,
        });

        if (!order) {
            notFound("Commande non trouvée.");
        }

        if (req.user.role !== "admin") {
            const user = await User.findByPk(req.user.id);

            if (!user) {
                notFound("Utilisateur non trouvé.");
            }

            const isOwner = order.userId === req.user.id;
            const isGuestOrderForUser =
                order.userId === null && order.customerEmail === user.email;

            if (!isOwner && !isGuestOrderForUser) {
                forbidden(
                    "Vous n'êtes pas autorisé à consulter cette commande."
                );
            }
        }

        res.status(200).json(order);
    },

    // Create a new order
    async createOrder(req, res) {
        const idempotencyKey = req.get("Idempotency-Key");

        const {
            items,
            customerEmail,
            shippingMethodId,
            shippingOptionCode,
            shippingFirstName,
            shippingLastName,
            shippingCountry,
            shippingAddress,
            shippingAddress2,
            shippingPostalCode,
            shippingCity,
            shippingPhone,
            relayPoint,
        } = req.body;

        const userId = req.user?.id || null;

        if (
            typeof idempotencyKey !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                idempotencyKey
            )
        ) {
            badRequest("Clé d'idempotence absente ou invalide.");
        }

        const existingOrder = await Order.findOne({
            where: { idempotencyKey },
            include: ORDER_INCLUDES,
        });

        if (existingOrder) {
            if (
                existingOrder.customerEmail !== customerEmail ||
                existingOrder.userId !== userId
            ) {
                conflict(
                    "Cette clé d'idempotence est déjà associée à une autre commande."
                );
            }

            return res.status(200).json(existingOrder);
        }

        // Vérification du contenu de la commande
        if (!Array.isArray(items) || items.length === 0) {
            badRequest("La commande doit contenir au moins un produit.");
        }

        if (
            !shippingMethodId ||
            !shippingFirstName ||
            !shippingLastName ||
            !shippingAddress ||
            !shippingPostalCode ||
            !shippingCity ||
            !shippingPhone
        ) {
            badRequest("Les informations de livraison sont incomplètes.");
        }

        // Validation des produits et des lignes de commande
        const normalizedItems = [];
        const seenLines = new Set();

        for (const item of items) {
            if (
                !item ||
                !Number.isInteger(item.productId) ||
                item.productId < 1 ||
                !Number.isInteger(item.quantity) ||
                item.quantity < 1 ||
                item.quantity > 100
            ) {
                badRequest("Produit ou quantité invalide.");
            }

            const customization = item.customization ?? {};

            if (
                customization === null ||
                typeof customization !== "object" ||
                Array.isArray(customization)
            ) {
                badRequest("Les personnalisations du produit sont invalides.");
            }

            const normalizedCustomization = {
                ...customization,
            };

            const lineKey = JSON.stringify([
                item.productId,
                normalizedCustomization.color ?? null,
                normalizedCustomization.text ?? null,
            ]);

            if (seenLines.has(lineKey)) {
                badRequest(
                    "Une même personnalisation apparaît plusieurs fois dans la commande."
                );
            }

            seenLines.add(lineKey);

            normalizedItems.push({
                productId: item.productId,
                quantity: item.quantity,
                customization: normalizedCustomization,
            });
        }

        // Création de la commande dans une transaction
        let isReplay = false;

        const order = await sequelize.transaction(async (t) => {
            // Verrou PostgreSQL propre à cette clé d'idempotence
            await sequelize.query(
                "SELECT pg_advisory_xact_lock(hashtext(:idempotencyKey))",
                {
                    replacements: { idempotencyKey },
                    transaction: t,
                }
            );

            // Vérification après acquisition du verrou
            const existingOrder = await Order.findOne({
                where: { idempotencyKey },
                include: ORDER_INCLUDES,
                transaction: t,
            });

            if (existingOrder) {
                if (
                    existingOrder.customerEmail !== customerEmail ||
                    existingOrder.userId !== userId
                ) {
                    conflict(
                        "Cette clé d'idempotence est déjà associée à une autre commande."
                    );
                }

                isReplay = true;
                return existingOrder;
            }

            const shippingMethod = await ShippingMethod.findByPk(
                shippingMethodId,
                { transaction: t }
            );

            if (!shippingMethod) {
                notFound("Méthode de livraison introuvable.");
            }

            if (
                shippingMethod.deliveryType === "Point relais" &&
                !relayPoint
            ) {
                badRequest(
                    "Un point relais est requis pour cette méthode de livraison."
                );
            }

            if (
                relayPoint &&
                shippingMethod.deliveryType !== "Point relais"
            ) {
                badRequest(
                    "Un point relais ne peut être fourni que pour une livraison en point relais."
                );
            }

            // Récupération et verrouillage des produits
            const productIds = normalizedItems.map(
                (item) => item.productId
            );

            const products = await Product.findAll({
                where: {
                    id: {
                        [Op.in]: productIds,
                    },
                },
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            const productMap = new Map(
                products.map((product) => [product.id, product])
            );

            let amountCents = 0;
            let totalWeight = 0;
            const orderLinesData = [];

            // Vérification des produits, du stock et calcul des totaux
            for (const item of normalizedItems) {
                const product = productMap.get(item.productId);

                if (!product) {
                    notFound(
                        `Produit introuvable (id: ${item.productId}).`
                    );
                }

                if (!product.active) {
                    badRequest(
                        `Le produit "${product.name}" n'est plus disponible.`
                    );
                }

                if (
                    !product.madeToOrder &&
                    product.stockQuantity < item.quantity
                ) {
                    conflict(
                        `Stock insuffisant pour "${product.name}" (disponible : ${product.stockQuantity}, demandé : ${item.quantity}).`
                    );
                }

                const unitPriceCents = Math.round(Number(product.price) * 100);
                const unitWeight = Number(product.weight);

                const customization = validateProductCustomization(
                    product,
                    item.customization ?? {}
                );

                amountCents += unitPriceCents * item.quantity;
                totalWeight += unitWeight * item.quantity;

                orderLinesData.push({
                    productId: product.id,
                    quantity: item.quantity,
                    unitPrice: product.price,
                    unitWeight,
                    customization,
                });
            }

            const amount = (amountCents / 100).toFixed(2);

            // Calcul des frais de livraison
            let shippingCostCents;
            let shippingRateId = null;

            if (shippingMethod.name === "Lettre Suivie") {
                if (totalWeight > 20) {
                    badRequest(
                        "La Lettre Suivie est uniquement disponible pour les commandes de 20 g maximum."
                    );
                }
                const shippingRate = await ShippingRate.findOne({
                    where: {
                        shippingMethodId,
                        minWeight: { [Op.lte]: totalWeight },
                        maxWeight: { [Op.gte]: totalWeight },
                    },
                    transaction: t,
                });

                if (!shippingRate) {
                    badRequest(
                        "Aucun tarif de livraison ne correspond au poids de la commande."
                    );
                }

                const rawShippingCost = shippingRate.cost;
                const numericShippingCost = Number(rawShippingCost);

                if (
                    rawShippingCost === null ||
                    rawShippingCost === undefined ||
                    rawShippingCost === "" ||
                    !Number.isFinite(numericShippingCost) ||
                    numericShippingCost < 0
                ) {
                    badRequest("Le tarif de livraison enregistré est invalide.");
                }

                shippingCostCents = Math.round(
                    (numericShippingCost + Number.EPSILON) * 100
                );

                shippingRateId = shippingRate.id;
            } else {
                if (!shippingOptionCode) {
                    badRequest("Le service de livraison est requis.");
                }

                const shippingServiceCodes = {
                    "Colissimo-Domicile": "colissimo:home/fr",
                    "Colissimo-Point relais": "colissimo:post-office",
                    "Chronopost-Domicile": "chronopost:18",
                    "Chronopost-Point relais": "chronopost:service_point",
                    "Mondial Relay-Domicile":
                        "mondial_relay:home_domestic,dualapi/c2c",
                    "Mondial Relay-Point relais":
                        "mondial_relay:service_point,dualapi/size=l,c2c",
                };

                const serviceKey =
                    `${shippingMethod.name}-${shippingMethod.deliveryType}`;

                const expectedServiceCode =
                    shippingServiceCodes[serviceKey];

                if (!expectedServiceCode) {
                    badRequest(
                        "Ce mode de livraison ne peut pas utiliser Sendcloud."
                    );
                }

                if (shippingOptionCode !== expectedServiceCode) {
                    badRequest(
                        "Le service de livraison sélectionné est invalide."
                    );
                }

                const carrierCodes = {
                    Chronopost: "chronopost",
                    Colissimo: "colissimo",
                    "Mondial Relay": "mondial_relay",
                };

                const carrierCode = carrierCodes[shippingMethod.name];

                if (!carrierCode) {
                    badRequest(
                        "Ce transporteur ne peut pas utiliser Sendcloud."
                    );
                }

                const sendcloudData =
                    await sendcloudService.getShippingOptions({
                        postalCode: shippingPostalCode,
                        city: shippingCity,
                        weight: totalWeight / 1000,
                        carrierCode,
                        deliveryType: shippingMethod.deliveryType,
                    });

                const shippingOption = sendcloudData.data?.find(
                    (option) => option.code === expectedServiceCode
                );

                if (!shippingOption) {
                    badRequest(
                        "Le service de livraison sélectionné n'est plus disponible."
                    );
                }

                const quote = shippingOption.quotes?.[0];

                if (
                    quote?.price?.total?.value === undefined ||
                    quote?.price?.total?.value === null ||
                    quote.price.total.value === ""
                ) {
                    badRequest(
                        "Aucun tarif disponible pour ce service de livraison."
                    );
                }

                const rawShippingCost = quote.price.total.value;
                const numericShippingCost = Number(rawShippingCost);

                if (
                    rawShippingCost === null ||
                    rawShippingCost === undefined ||
                    rawShippingCost === "" ||
                    !Number.isFinite(numericShippingCost) ||
                    numericShippingCost < 0
                ) {
                    badRequest("Le tarif de livraison reçu est invalide.");
                }

                shippingCostCents = Math.round(
                    (numericShippingCost + Number.EPSILON) * 100
                );
            }

            // Formatage du tarif en euros avec deux décimales
            const shippingCost = (shippingCostCents / 100).toFixed(2);

            // Création de la commande
            const newOrder = await Order.create(
                {
                    idempotencyKey,
                    orderNumber: generateOrderNumber(),
                    statut: "EN_ATTENTE",
                    amount,
                    totalWeight,
                    shippingCost,
                    shippingMethodId,
                    shippingRateId,
                    customerEmail,
                    userId,
                    shippingFirstName,
                    shippingLastName,
                    shippingCountry: shippingCountry || "France",
                    shippingAddress,
                    shippingAddress2: shippingAddress2 || null,
                    shippingPostalCode,
                    shippingCity,
                    shippingPhone,
                },
                { transaction: t }
            );

            // Création des lignes de commande
            await OrderLine.bulkCreate(
                orderLinesData.map((line) => ({
                    ...line,
                    orderId: newOrder.id,
                })),
                { transaction: t }
            );

            // Décrémentation du stock des produits en stock uniquement
            for (const item of normalizedItems) {
                const product = productMap.get(item.productId);

                if (!product.madeToOrder) {
                    await product.decrement("stockQuantity", {
                        by: item.quantity,
                        transaction: t,
                    });
                }
            }

            // Enregistrement du point relais
            if (shippingMethod.deliveryType === "Point relais") {
                await OrderRelayPoint.create(
                    {
                        orderId: newOrder.id,
                        relayPointId: relayPoint.relayPointId,
                        relayPointName: relayPoint.relayPointName,
                        relayPointAddress: relayPoint.relayPointAddress,
                        relayPointPostalCode: relayPoint.relayPointPostalCode,
                        relayPointCity: relayPoint.relayPointCity,
                        relayPointCountry:
                            relayPoint.relayPointCountry || "France",
                    },
                    { transaction: t }
                );
            }

            // Récupération de la commande complète
            return Order.findByPk(newOrder.id, {
                include: ORDER_INCLUDES,
                transaction: t,
            });
        });

        res.status(isReplay ? 200 : 201).json(order);
    },

    // Update an existing order (statut + infos de livraison)
        async updateOrder(req, res) {
            const orderId = parseInt(req.params.id);
            const order = await Order.findByPk(orderId);

            if (!order) {
                notFound("Commande non trouvée.");
            }

            const user = await User.findByPk(req.user.id);

            if (!user) {
                notFound("Utilisateur non trouvé.");
            }

            // Seul le propriétaire, le propriétaire d'une commande invitée ou un admin peut modifier la commande
            const isAdmin = req.user.role === "admin";
            const isOwner = order.userId === req.user.id;
            const isGuestOrderForUser =
                order.userId === null && order.customerEmail === user.email;

            if (!isAdmin && !isOwner && !isGuestOrderForUser) {
                forbidden(
                    "Vous n'êtes pas autorisé à modifier cette commande."
                );
            }

            // req.body est déjà validé par le middleware Joi (updateOrderSchema)
            const {
                statut,
                shippingFirstName,
                shippingLastName,
                shippingCountry,
                shippingAddress,
                shippingAddress2,
                shippingPostalCode,
                shippingCity,
                shippingPhone,
                relayPoint,
            } = req.body;

            const infosLivraisonModifiees =
                shippingFirstName !== undefined ||
                shippingLastName !== undefined ||
                shippingCountry !== undefined ||
                shippingAddress !== undefined ||
                shippingAddress2 !== undefined ||
                shippingPostalCode !== undefined ||
                shippingCity !== undefined ||
                shippingPhone !== undefined ||
                relayPoint !== undefined;

            if (
                infosLivraisonModifiees &&
                (order.statut !== "EN_ATTENTE"  ||
                    (statut !== undefined && statut !== "EN_ATTENTE"))
            ) {
                badRequest(
                    "Impossible de modifier les informations de livraison d'une commande qui n'est plus en attente."
                );
            }

            const shippingMethod = await ShippingMethod.findByPk(
                order.shippingMethodId
            );

            if (!shippingMethod) {
                notFound("Méthode de livraison introuvable.");
            }

            const addressChanged =
                (shippingAddress !== undefined &&
                    shippingAddress !== order.shippingAddress) ||
                (shippingPostalCode !== undefined &&
                    shippingPostalCode !== order.shippingPostalCode) ||
                (shippingCity !== undefined &&
                    shippingCity !== order.shippingCity);

            if (
                shippingMethod.deliveryType === "Point relais" &&
                addressChanged &&
                !relayPoint
            ) {
                badRequest(
                    "Un nouveau point relais est requis lorsque l'adresse de livraison est modifiée."
                );
            }

            if (
                relayPoint &&
                shippingMethod.deliveryType !== "Point relais"
            ) {
                badRequest(
                    "Cette commande n'est pas livrée en point relais."
                );
            }

            
            // Modification du statut : réservée à un admin
            const previousStatus = order.statut;

            if (statut !== undefined) {
                if (req.user.role !== "admin") {
                    forbidden(
                        "Seul un administrateur peut modifier le statut de la commande."
                    );
                }

                // Une commande annulée ne peut pas être réactivée
                if (
                    previousStatus === "ANNULEE" &&
                    statut !== "ANNULEE"
                ) {
                    badRequest(
                        "Impossible de réactiver une commande annulée."
                    );
                }
            }

            // Modification des informations de livraison
            if (shippingFirstName !== undefined) {
                order.shippingFirstName = shippingFirstName;
            }

            if (shippingLastName !== undefined) {
                order.shippingLastName = shippingLastName;
            }

            if (shippingCountry !== undefined) {
                order.shippingCountry = shippingCountry;
            }

            if (shippingAddress !== undefined) {
                order.shippingAddress = shippingAddress;
            }

            if (shippingAddress2 !== undefined) {
                order.shippingAddress2 = shippingAddress2;
            }

            if (shippingPostalCode !== undefined) {
                order.shippingPostalCode = shippingPostalCode;
            }

            if (shippingCity !== undefined) {
                order.shippingCity = shippingCity;
            }

            if (shippingPhone !== undefined) {
                order.shippingPhone = shippingPhone;
            }

            if (
                statut !== undefined &&
                statut !== previousStatus &&
                !(
                    (previousStatus === "EN_PREPARATION" && statut === "CONFIRMEE") ||
                    (previousStatus === "CONFIRMEE" && statut === "EXPEDIEE") ||
                    (previousStatus === "EXPEDIEE" && statut === "LIVREE")
                )
            ) {
                badRequest("Transition de statut invalide.");
            }

            if (
                statut === "CONFIRMEE" &&
                previousStatus === "EN_PREPARATION"
            ) {
                await sequelize.transaction(async (t) => {
                    const [updatedRows] = await Order.update(
                        { statut: "CONFIRMEE" },
                        {
                            where: {
                                id: order.id,
                                statut: "EN_PREPARATION",
                            },
                            transaction: t,
                        }
                    );

                    if (updatedRows === 0) {
                        conflict(
                            "Cette commande a déjà été modifiée. Actualisez les données."
                        );
                    }

                    const lockedAddressChanged =
                        (shippingAddress !== undefined &&
                            shippingAddress !== lockedOrder.shippingAddress) ||
                        (shippingPostalCode !== undefined &&
                            shippingPostalCode !== lockedOrder.shippingPostalCode) ||
                        (shippingCity !== undefined &&
                            shippingCity !== lockedOrder.shippingCity);

                    if (
                        shippingMethod.deliveryType === "Point relais" &&
                        lockedAddressChanged &&
                        !relayPoint
                    ) {
                        badRequest(
                            "Un nouveau point relais est requis lorsque l'adresse de livraison est modifiée."
                        );
                    }

                    await enqueueEmail({
                        eventKey: `commande-confirmee-${order.id}`,
                        orderId: order.id,
                        eventType: "COMMANDE_CONFIRMEE",
                        recipientEmail: order.customerEmail,
                        payload: {
                            orderNumber: order.orderNumber,
                        },
                        transaction: t,
                    });
                });
            } else if (
                statut === "EXPEDIEE" &&
                previousStatus === "CONFIRMEE"
            ) {
                await sequelize.transaction(async (t) => {
                    const [updatedRows] = await Order.update(
                        { statut: "EXPEDIEE" },
                        {
                            where: {
                                id: order.id,
                                statut: "CONFIRMEE",
                            },
                            transaction: t,
                        }
                    );

                    if (updatedRows === 0) {
                        conflict(
                            "Cette commande a déjà été modifiée. Actualisez les données."
                        );
                    }

                    await enqueueEmail({
                        eventKey: `commande-expediee-${order.id}`,
                        orderId: order.id,
                        eventType: "COMMANDE_EXPEDIEE",
                        recipientEmail: order.customerEmail,
                        payload: {
                            orderNumber: order.orderNumber,
                            trackingNumber: order.sendcloudTrackingNumber,
                            trackingUrl: order.sendcloudTrackingUrl,
                        },
                        transaction: t,
                    });
                });
            } else if (
                statut === "LIVREE" &&
                previousStatus === "EXPEDIEE"
            ) {
                await sequelize.transaction(async (t) => {
                    const [updatedRows] = await Order.update(
                        { statut: "LIVREE" },
                        {
                            where: {
                                id: order.id,
                                statut: "EXPEDIEE",
                            },
                            transaction: t,
                        }
                    );

                    if (updatedRows === 0) {
                        conflict(
                            "Cette commande a déjà été modifiée. Actualisez les données."
                        );
                    }

                    await enqueueEmail({
                        eventKey: `commande-livree-${order.id}`,
                        orderId: order.id,
                        eventType: "COMMANDE_LIVREE",
                        recipientEmail: order.customerEmail,
                        payload: {
                            orderNumber: order.orderNumber,
                        },
                        transaction: t,
                    });
                });
            } else {
                await sequelize.transaction(async (t) => {
                    const lockedOrder = await Order.findByPk(orderId, {
                        transaction: t,
                        lock: {
                            level: t.LOCK.UPDATE,
                            of: Order,
                        },
                    });

                    if (
                        !lockedOrder ||
                        lockedOrder.statut !== order.statut
                    ) {
                        conflict(
                            "Cette commande a déjà été modifiée. Actualisez les données."
                        );
                    }

                    const lockedAddressChanged =
                        (shippingAddress !== undefined &&
                            shippingAddress !== lockedOrder.shippingAddress) ||
                        (shippingPostalCode !== undefined &&
                            shippingPostalCode !== lockedOrder.shippingPostalCode) ||
                        (shippingCity !== undefined &&
                            shippingCity !== lockedOrder.shippingCity);

                    if (
                        shippingMethod.deliveryType === "Point relais" &&
                        lockedAddressChanged &&
                        !relayPoint
                    ) {
                        badRequest(
                            "Un nouveau point relais est requis lorsque l'adresse de livraison est modifiée."
                        );
                    }

                    if (infosLivraisonModifiees) {
                        if (lockedOrder.statut !== "EN_ATTENTE") {
                            badRequest(
                                "Impossible de modifier les informations de livraison d'une commande qui n'est plus en attente."
                            );
                        }

                        lockedOrder.shippingFirstName = shippingFirstName !== undefined
                            ? shippingFirstName
                            : lockedOrder.shippingFirstName;

                        lockedOrder.shippingLastName = shippingLastName !== undefined
                            ? shippingLastName
                            : lockedOrder.shippingLastName;

                        lockedOrder.shippingCountry = shippingCountry !== undefined
                            ? shippingCountry
                            : lockedOrder.shippingCountry;

                        lockedOrder.shippingAddress = shippingAddress !== undefined
                            ? shippingAddress
                            : lockedOrder.shippingAddress;

                        lockedOrder.shippingAddress2 = shippingAddress2 !== undefined
                            ? shippingAddress2
                            : lockedOrder.shippingAddress2;

                        lockedOrder.shippingPostalCode = shippingPostalCode !== undefined
                            ? shippingPostalCode
                            : lockedOrder.shippingPostalCode;

                        lockedOrder.shippingCity = shippingCity !== undefined
                            ? shippingCity
                            : lockedOrder.shippingCity;

                        lockedOrder.shippingPhone = shippingPhone !== undefined
                            ? shippingPhone
                            : lockedOrder.shippingPhone;

                        await lockedOrder.save({
                            transaction: t,
                        });
                    }

                    if (relayPoint) {
                        const orderRelayPoint = await OrderRelayPoint.findOne({
                            where: {
                                orderId: lockedOrder.id,
                            },
                            transaction: t,
                        });

                        const relayPointData = {
                            relayPointId: relayPoint.relayPointId,
                            relayPointName: relayPoint.relayPointName,
                            relayPointAddress: relayPoint.relayPointAddress,
                            relayPointPostalCode: relayPoint.relayPointPostalCode,
                            relayPointCity: relayPoint.relayPointCity,
                            relayPointCountry: relayPoint.relayPointCountry || "France",
                        };

                        if (orderRelayPoint) {
                            await orderRelayPoint.update(relayPointData, {
                                transaction: t,
                            });
                        } else {
                            await OrderRelayPoint.create(
                                {
                                    orderId: lockedOrder.id,
                                    ...relayPointData,
                                },
                                {
                                    transaction: t,
                                }
                            );
                        }
                    }
                });
            }
            const updatedOrder = await Order.findByPk(order.id, {
                include: ORDER_INCLUDES,
            });

            res.status(200).json(updatedOrder);
        },

    // Delete (annuler) an order
    async deleteOrder(req, res) {
        const orderId = parseInt(req.params.id);

        const order = await Order.findByPk(orderId, {
            include: [{ association: "orderLines" }],
        });

        if (!order) {
            notFound("Commande non trouvée.");
        }

        const user = await User.findByPk(req.user.id);

        if (!user) {
            notFound("Utilisateur non trouvé.");
        }

        // Seul le propriétaire, le propriétaire d'une commande invitée ou un admin peut annuler la commande
        const isAdmin = req.user.role === "admin";
        const isOwner = order.userId === req.user.id;
        const isGuestOrderForUser =
            order.userId === null && order.customerEmail === user.email;

        if (!isAdmin && !isOwner && !isGuestOrderForUser) {
            forbidden("Vous n'êtes pas autorisé à annuler cette commande.");
        }

        const previousStatus = order.statut;

        if (!["EN_ATTENTE", "EN_PREPARATION"].includes(previousStatus)) {
            badRequest(
                "Impossible d'annuler une commande qui n'est plus en attente ou en préparation."
            );
        }

        let paymentIntent = null;
        let sessionId = null;

        // Vérification du paiement Stripe pour une commande en préparation
        if (previousStatus === "EN_PREPARATION") {
            if (!order.stripeSessionId) {
                badRequest("Aucune session Stripe associée à cette commande.");
            }

            const session = await stripe.checkout.sessions.retrieve(
                order.stripeSessionId
            );

            if (
                session.payment_status !== "paid" ||
                !session.payment_intent
            ) {
                badRequest("Le paiement Stripe de cette commande n'est pas confirmé.");
            }

            sessionId = session.id;
            paymentIntent =
                typeof session.payment_intent === "string"
                    ? session.payment_intent
                    : session.payment_intent.id;
        }

        // Annulation et restitution du stock dans une transaction SQL
        await sequelize.transaction(async (t) => {
            const lockedOrder = await Order.findByPk(orderId, {
                include: [{ association: "orderLines" }],
                transaction: t,
                lock: {
                    level: t.LOCK.UPDATE,
                    of: Order,
                },
            });

            if (
                !lockedOrder ||
                lockedOrder.statut !== previousStatus ||
                lockedOrder.stripeSessionId !== order.stripeSessionId
            ) {
                conflict(
                    "Cette commande a déjà été modifiée. Actualisez les données."
                );
            }

            const updateData = {
                statut: "ANNULEE",
            };

            if (previousStatus === "EN_PREPARATION") {
                updateData.refundStatus = "EN_COURS";
                updateData.refundRequestedAt = new Date();
                updateData.refundError = null;
            }

            const [updatedRows] = await Order.update(updateData, {
                where: {
                    id: orderId,
                    statut: previousStatus,
                },
                transaction: t,
            });

            if (updatedRows === 0) {
                conflict(
                    "Cette commande a déjà été modifiée et ne peut plus être annulée."
                );
            }

            for (const line of lockedOrder.orderLines) {
                await Product.increment("stockQuantity", {
                    by: line.quantity,
                    where: {
                        id: line.productId,
                        madeToOrder: false,
                    },
                    transaction: t,
                });
            }

            await enqueueEmail({
                eventKey: `commande-annulee-${orderId}`,
                orderId,
                eventType: "COMMANDE_ANNULEE",
                recipientEmail: lockedOrder.customerEmail,
                payload: {
                    orderNumber: lockedOrder.orderNumber,
                },
                transaction: t,
            });
        });

        // Le remboursement Stripe est effectué hors transaction SQL
        if (previousStatus === "EN_PREPARATION") {
            try {
                const refund = await stripe.refunds.create(
                    {
                        payment_intent: paymentIntent,
                        metadata: {
                            orderId: String(orderId),
                            sessionId,
                        },
                    },
                    {
                        idempotencyKey:
                            `refund-cancelled-order-${orderId}-${sessionId}`,
                    }
                );

                await sequelize.transaction(async (t) => {
                    const lockedOrder = await Order.findByPk(orderId, {
                        transaction: t,
                        lock: t.LOCK.UPDATE,
                    });

                    if (
                        !lockedOrder ||
                        lockedOrder.stripeSessionId !== sessionId
                    ) {
                        conflict(
                            "La session Stripe ne correspond plus à la commande."
                        );
                    }

                    lockedOrder.stripeRefundId = refund.id;

                    if (refund.status === "succeeded") {
                        lockedOrder.refundStatus = "REUSSI";
                        lockedOrder.refundCompletedAt = new Date();
                        lockedOrder.refundError = null;

                        await enqueueEmail({
                            eventKey: `remboursement-reussi-${orderId}`,
                            orderId,
                            eventType: "REMBOURSEMENT_REUSSI",
                            recipientEmail: lockedOrder.customerEmail,
                            payload: {
                                orderNumber: lockedOrder.orderNumber,
                            },
                            transaction: t,
                        });
                    } else if (refund.status === "failed") {
                        lockedOrder.refundStatus = "ECHEC";
                        lockedOrder.refundError =
                            "Stripe indique que le remboursement a échoué.";
                    } else {
                        lockedOrder.refundStatus = "EN_COURS";
                        lockedOrder.refundError = null;
                    }

                    await lockedOrder.save({ transaction: t });
                });

                if (refund.status === "succeeded") {
                    return res.status(200).json({
                        message: "Commande annulée et remboursement effectué avec succès.",
                    });
                }

                if (refund.status === "failed") {
                    return res.status(200).json({
                        message: "Commande annulée, mais le remboursement Stripe a échoué. Une intervention est nécessaire.",
                    });
                }

                return res.status(202).json({
                    message: "Commande annulée. Le remboursement Stripe est en cours de traitement.",
                });
            } catch (error) {
                console.error(
                    `Erreur de remboursement Stripe pour la commande ${orderId} :`,
                    error
                );

                try {
                    await Order.update(
                        {
                            refundError: String(
                                error.message || error
                            ).slice(0, 5000),
                        },
                        {
                            where: {
                                id: orderId,
                                stripeSessionId: sessionId,
                                refundStatus: "EN_COURS",
                            },
                        }
                    );
                } catch (trackingError) {
                    console.error(
                        "Impossible d'enregistrer l'erreur de remboursement :",
                        trackingError
                    );
                }

                return res.status(202).json({
                    message: "Commande annulée. Le remboursement nécessite un suivi.",
                });
            }
        }

        return res.status(200).json({
            message: "Commande annulée avec succès.",
        });
    },
};

export { orderController };