BEGIN;

DO $$
BEGIN
    -- Si le tarif est déjà corrigé, ne rien faire.
    IF EXISTS (
        SELECT 1
        FROM shipping_rates
        WHERE id = 1
          AND shipping_method_id = 1
          AND min_weight = 0.000
          AND max_weight = 20.000
          AND cost = 2.02
    ) THEN
        RETURN;
    END IF;

    -- Corriger uniquement l'ancienne valeur attendue.
    UPDATE shipping_rates
    SET max_weight = 20.000,
        updated_at = NOW()
    WHERE id = 1
      AND shipping_method_id = 1
      AND min_weight = 0.000
      AND max_weight = 0.020
      AND cost = 2.02;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Migration annulée : tarif Lettre Suivie absent ou valeurs inattendues.';
    END IF;
END $$;

COMMIT;