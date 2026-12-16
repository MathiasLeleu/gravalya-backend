import { sequelize } from "./connection.js";
import { Model, DataTypes } from "sequelize";

export class Order extends Model {}

Order.init(
    {
        statut: {
            type: DataTypes.ENUM("EN_ATTENTE", "EN_PREPARATION", "CONFIRMEE", "EXPEDIEE", "LIVREE", "ANNULEE"),
            allowNull: false,
            defaultValue: "EN_ATTENTE",
        }, 
        orderNumber: {
            type: DataTypes.STRING(50),
            allowNull: false,
            unique: true,
        },
        idempotencyKey: {
            type: DataTypes.UUID,
            allowNull: true,
            unique: true,
        },
        customerEmail: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        amount: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
            validate: {
                min: 0,
            },
        }, 
        stripeSessionId: {
            type: DataTypes.STRING(255),
            allowNull: true,
            unique: true,
        },
        paidAt: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        refundStatus: {
            type: DataTypes.ENUM(
                "AUCUN",
                "EN_COURS",
                "REUSSI",
                "ECHEC"
            ),
            allowNull: false,
            defaultValue: "AUCUN",
        },
        stripeRefundId: {
            type: DataTypes.STRING(255),
            allowNull: true,
            unique: true,
        },
        refundRequestedAt: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        refundCompletedAt: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        refundError: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        
        // Suivi de l'expédition Sendcloud
        sendcloudStatus: {
            type: DataTypes.STRING(20),
            allowNull: false,
            defaultValue: "NON_CREEE",
            validate: {
                isIn: [["NON_CREEE", "EN_COURS", "CREEE", "ERREUR", "DRY_RUN", "ANNULEE"]],
            },
        },
        sendcloudShipmentId: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        sendcloudParcelId: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        sendcloudTrackingNumber: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        sendcloudTrackingUrl: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        sendcloudLabelUrl: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        sendcloudError: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        sendcloudCreatedAt: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        totalWeight: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: false,
            validate: {
                min: 0,
            },  
        },
        shippingCost: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
            validate: {
                min: 0,
            },
        },
        shippingMethodId: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        shippingRateId: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        userId: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        shippingFirstName: {
            type: DataTypes.STRING(50),
            allowNull: false,
        }, 
        shippingLastName: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        shippingCountry: {
            type: DataTypes.STRING(100),
            allowNull: false,
            defaultValue: "France",
        },
        shippingAddress: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },shippingAddress2: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        shippingPostalCode: {
            type: DataTypes.STRING(5),
            allowNull: false,
        },
        shippingCity: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        shippingPhone: {
            type: DataTypes.STRING(20),
            allowNull: false,
        }
    },
    {
        sequelize,
        tableName: "orders"
    }
);