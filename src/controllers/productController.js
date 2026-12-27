import { Product } from '../models/Product.js';
import { Category } from '../models/Category.js';
import { ProductCategory } from '../models/Product_Category.js';
import { sequelize } from '../models/connection.js';
import { badRequest, conflict, notFound } from '../utils/error.js';

const productController = {

    // Get all products
    async showAllProducts(req, res) {
        const products = await Product.findAll({
            where: {
                active: true
            },
            include: [
                { association: 'category' },
                { association: 'categories', through: { attributes: [] } },
                { 
                    association: 'pictures', 
                    where: { isMain: true },
                }
            
            ]
        });
        res.status(200).json(products);
    },

    // Get all products for admin
    async showAllProductsAdmin(req, res) {
        const products = await Product.findAll({
            include: [
                { association: 'category' },
                { association: 'categories', through: { attributes: [] } },
                {
                    association: 'pictures',
                    where: { isMain: true },
                    required: false,
                }
            ]
        });

        res.status(200).json(products);
    },

    // Get all products from a category
    async showProductsByCategory(req, res) {
        const { slug } = req.params;

        const category = await Category.findOne({
            where: { slug }
        });

        if (!category) {
            notFound("Catégorie non trouvée.");
        }

        console.log("Slug reçu :", slug);
        console.log("Catégorie trouvée :", category.id, category.name);

        const products = await Product.findAll({
            where: {
                active: true,
            },
            include: [
                { association: 'category' },
                {
                    association: 'categories',
                    where: { id: category.id },
                    through: {
                        attributes: [],
                    },
                    required: true,
                },
                {
                    association: 'pictures',
                    where: { isMain: true },
                },
            ],
        });

        res.status(200).json(products);
    },

    // Get a single product by ID
    async showOneProduct(req, res) {
        const productId = parseInt(req.params.id);
        const product = await Product.findByPk(productId, {
            include: [
                { association: 'category' },
                { association: 'categories', through: { attributes: [] } },
                { association: 'pictures' }
            ]
        });

        if (!product) {
            notFound("Produit non trouvé.");
        }

        res.status(200).json(product);
    },

    // Create a new product
    async createProduct(req, res) {
        const {
            name,
            description,
            price,
            weight,
            height,
            length,
            width,
            stockQuantity,
            categoryId,
            categoryIds,
            madeToOrder = false,
            customizationOptions = {}
        } = req.body;

        if (
            name === undefined || name === null ||
            description === undefined || description === null ||
            price === undefined || price === null ||
            weight === undefined || weight === null ||
            height === undefined || height === null ||
            length === undefined || length === null ||
            width === undefined || width === null ||
            stockQuantity === undefined || stockQuantity === null ||
            categoryId === undefined || categoryId === null
        ) {
            badRequest('Tous les champs requis doivent être renseignés.');
        }

        const selectedCategoryIds = categoryIds ?? [categoryId];

        if (!selectedCategoryIds.includes(categoryId)) {
            badRequest('La catégorie principale doit faire partie des catégories sélectionnées.');
        }

        const existingName = await Product.findOne({
            where: { name }
        });

        if (existingName) {
            conflict('Ce nom de produit est déjà utilisé.');
        }

        const categories = await Category.findAll({
            where: {
                id: selectedCategoryIds
            },
            attributes: ['id']
        });

        if (categories.length !== selectedCategoryIds.length) {
            badRequest('Une ou plusieurs catégories sélectionnées sont introuvables.');
        }

        const newProduct = await sequelize.transaction(async (transaction) => {
            const product = await Product.create({
                name,
                description,
                price,
                weight,
                height,
                length,
                width,
                stockQuantity,
                categoryId,
                madeToOrder,
                customizationOptions
            }, { transaction });

            await ProductCategory.bulkCreate(
                selectedCategoryIds.map((selectedCategoryId) => ({
                    productId: product.id,
                    categoryId: selectedCategoryId
                })),
                { transaction }
            );

            return product;
        });

        const productWithCategories = await Product.findByPk(newProduct.id, {
            include: [
                { association: 'category' },
                { association: 'categories', through: { attributes: [] } }
            ]
        });

        res.status(201).json(productWithCategories);
    },

    // Update a product by ID
    async updateProduct(req, res) {
        const productId = parseInt(req.params.id);
        const product = await Product.findByPk(productId);

        if (!product) {
            notFound("Produit non trouvé.");
        }

        const { categoryId, categoryIds, ...updates } = req.body;

        let selectedCategoryIds;

        if (categoryIds !== undefined) {
            selectedCategoryIds = categoryIds;

            const primaryCategoryId = categoryId ??
                (categoryIds.includes(product.categoryId)
                    ? product.categoryId
                    : categoryIds[0]);

            if (!selectedCategoryIds.includes(primaryCategoryId)) {
                badRequest('La catégorie principale doit faire partie des catégories sélectionnées.');
            }

            updates.categoryId = primaryCategoryId;
        } else if (categoryId !== undefined) {
            selectedCategoryIds = [categoryId];
            updates.categoryId = categoryId;
        }

        if (selectedCategoryIds !== undefined) {
            const categories = await Category.findAll({
                where: {
                    id: selectedCategoryIds
                },
                attributes: ['id']
            });

            if (categories.length !== selectedCategoryIds.length) {
                badRequest('Une ou plusieurs catégories sélectionnées sont introuvables.');
            }
        }

        await sequelize.transaction(async (transaction) => {
            await product.update(updates, { transaction });

            if (selectedCategoryIds !== undefined) {
                await ProductCategory.destroy({
                    where: { productId },
                    transaction
                });

                await ProductCategory.bulkCreate(
                    selectedCategoryIds.map((selectedCategoryId) => ({
                        productId,
                        categoryId: selectedCategoryId
                    })),
                    { transaction }
                );
            }
        });

        const updatedProduct = await Product.findByPk(productId, {
            include: [
                { association: 'category' },
                { association: 'categories', through: { attributes: [] } }
            ]
        });

        res.status(200).json(updatedProduct);
    }

}

export { productController };