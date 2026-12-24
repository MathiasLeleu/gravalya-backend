BEGIN;

ALTER TABLE public.order_relay_points
    ALTER COLUMN relay_point_id TYPE VARCHAR(50)
    USING relay_point_id::VARCHAR(50);

COMMIT;