BEGIN;

DO $$
DECLARE
    domicile_id INTEGER;
    relay_id INTEGER;
BEGIN
    SELECT id INTO domicile_id
    FROM shipping_methods
    WHERE name = 'Mondial Relay'
      AND carrier = 'Mondial Relay'
      AND delivery_type = 'Domicile';

    SELECT id INTO relay_id
    FROM shipping_methods
    WHERE name = 'Mondial Relay'
      AND carrier = 'Mondial Relay'
      AND delivery_type = 'Point relais';

    IF domicile_id IS NULL OR relay_id IS NULL THEN
        RAISE EXCEPTION
            'Migration annulée : méthodes Mondial Relay introuvables.';
    END IF;

    IF domicile_id <> 6 OR relay_id <> 7 THEN
        RAISE EXCEPTION
            'Migration annulée : IDs inattendus (domicile %, relais %).',
            domicile_id, relay_id;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM shipping_rates
        WHERE shipping_method_id IN (domicile_id, relay_id)
    ) THEN
        RAISE EXCEPTION
            'Migration annulée : des tarifs Mondial Relay existent déjà. Vérification manuelle nécessaire.';
    END IF;

    INSERT INTO shipping_rates
        (shipping_method_id, min_weight, max_weight, cost, created_at, updated_at)
    VALUES
        (domicile_id, 0,    250,  4.99, NOW(), NOW()),
        (domicile_id, 251,  500,  7.49, NOW(), NOW()),
        (domicile_id, 501,  1000, 9.49, NOW(), NOW()),
        (domicile_id, 1001, 2000, 10.99, NOW(), NOW()),
        (domicile_id, 2001, 3000, 16.39, NOW(), NOW()),

        (relay_id, 0,    500,  4.15, NOW(), NOW()),
        (relay_id, 501,  1000, 5.99, NOW(), NOW()),
        (relay_id, 1001, 3000, 7.99, NOW(), NOW());
END $$;

COMMIT;