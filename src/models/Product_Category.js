import { sequelize } from "./connection.js";
import { Model, DataTypes } from "sequelize";

export class ProductCategory extends Model {}

ProductCategory.init(
    {
        productId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            primaryKey: true,
            field: "product_id",
        },
        categoryId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            primaryKey: true,
            field: "category_id",
        },
    },
    {
        sequelize,
        modelName: "ProductCategory",
        tableName: "product_categories",
        timestamps: true,
    }
);