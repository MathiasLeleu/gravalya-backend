import { sequelize } from './connection.js';
import { User } from './User.js';
import { Order } from './Order.js';
import { Product } from './Product.js';
import { Category } from './Category.js';
import { ProductCategory } from './Product_Category.js';
import { ShippingMethod } from './Shipping_Method.js';
import { ShippingRate } from './Shipping_Rate.js';
import { OrderRelayPoint } from './Order_Relay_Point.js';
import { OrderLine } from './Order_Line.js';
import { Picture } from './Picture.js';
import { EmailOutbox } from './Email_Outbox.js';

// One-To-Many relations

User.hasMany(Order, {
    as: 'orders',
    foreignKey: 'userId',
});

Order.belongsTo(User, {
    as: 'user',
    foreignKey: 'userId',
});


Order.hasMany(OrderLine, {
    as: 'orderLines',
    foreignKey: 'orderId',
});

OrderLine.belongsTo(Order, {
    as: 'order',
    foreignKey: 'orderId',
});

Product.hasMany(OrderLine, {
    as: 'orderLines',
    foreignKey: 'productId',
});

OrderLine.belongsTo(Product, {
    as: 'product',
    foreignKey: 'productId',
});


Product.belongsTo(Category, {
    as: 'category',
    foreignKey: 'categoryId',
});

Category.hasMany(Product, {
    as: 'products',
    foreignKey: 'categoryId',
});

Product.belongsToMany(Category, {
    as: 'categories',
    through: ProductCategory,
    foreignKey: 'productId',
    otherKey: 'categoryId',
});

Category.belongsToMany(Product, {
    as: 'categorizedProducts',
    through: ProductCategory,
    foreignKey: 'categoryId',
    otherKey: 'productId',
});

Order.hasOne(OrderRelayPoint, {
    as: 'orderRelayPoint',
    foreignKey: 'orderId',
});

OrderRelayPoint.belongsTo(Order, {
    as: 'order',
    foreignKey: 'orderId',
});


Order.belongsTo(ShippingMethod, {
    as: 'shippingMethod',
    foreignKey: 'shippingMethodId',
});

ShippingMethod.hasMany(Order, {
    as: 'orders',
    foreignKey: 'shippingMethodId',
});


Order.belongsTo(ShippingRate, {
    as: 'shippingRate',
    foreignKey: 'shippingRateId',
});

ShippingRate.hasMany(Order, {
    as: 'orders',
    foreignKey: 'shippingRateId',
});


ShippingMethod.hasMany(ShippingRate, {
    as: 'shippingRates',
    foreignKey: 'shippingMethodId',
});

ShippingRate.belongsTo(ShippingMethod, {
    as: 'shippingMethod',
    foreignKey: 'shippingMethodId',
});

Product.hasMany(Picture, {
    as: 'pictures',
    foreignKey: 'productId',
});

Picture.belongsTo(Product, {
    as: 'product',
    foreignKey: 'productId',
});

// Many-To-Many relations

Order.belongsToMany(Product, {
    through: OrderLine,
    as: 'products',
    foreignKey: 'orderId',
    otherKey: 'productId',
});

Product.belongsToMany(Order, {
    through: OrderLine,
    as: 'orders',
    foreignKey: 'productId',
    otherKey: 'orderId',
});

Order.hasMany(EmailOutbox, {
    as: 'emailOutboxEvents',
    foreignKey: 'orderId',
    onDelete: 'SET NULL',
});

EmailOutbox.belongsTo(Order, {
    as: 'order',
    foreignKey: 'orderId',
    onDelete: 'SET NULL',
});

export { User, Order, Product, Category, ShippingMethod, ShippingRate, OrderRelayPoint, OrderLine, Picture, EmailOutbox, sequelize };