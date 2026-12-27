BEGIN;

CREATE TABLE product_categories (
    product_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    CONSTRAINT product_categories_pkey
        PRIMARY KEY (product_id, category_id),

    CONSTRAINT product_categories_product_fkey
        FOREIGN KEY (product_id)
        REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    CONSTRAINT product_categories_category_fkey
        FOREIGN KEY (category_id)
        REFERENCES categories(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
);

CREATE INDEX product_categories_category_id_idx
    ON product_categories(category_id);

-- Reprendre toutes les catégories principales déjà attribuées.
INSERT INTO product_categories (product_id, category_id, created_at, updated_at)
SELECT id, category_id, NOW(), NOW()
FROM products;

COMMIT;