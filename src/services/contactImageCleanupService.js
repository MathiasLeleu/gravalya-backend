import { listImages, deleteImage, } from "./cloudinaryService.js";

const RETENTION_YEARS = 3;
const CLEANUP_INTERVAL = 24 * 60 * 60 * 1000;

let cleanupInProgress = false;

const cleanupOldContactImages = async () => {
    if (cleanupInProgress) {
        return;
    }

    cleanupInProgress = true;

    try {
        const cutoffDate = new Date();
        cutoffDate.setUTCFullYear(
            cutoffDate.getUTCFullYear() - RETENTION_YEARS
        );

        let nextCursor = null;
        let deletedCount = 0;

        do {
            const result = await listImages({
                folder: "gravelya/contact",
                nextCursor,
                maxResults: 100,
            });

            for (const image of result.resources || []) {
                const createdAt = new Date(image.created_at);

                if (
                    !image.public_id ||
                    Number.isNaN(createdAt.getTime()) ||
                    createdAt > cutoffDate
                ) {
                    continue;
                }

                await deleteImage(image.public_id);
                deletedCount++;
            }

            nextCursor = result.next_cursor || null;
        } while (nextCursor);

        if (deletedCount > 0) {
            console.log(
                `[Contact cleanup] ${deletedCount} ancienne(s) photo(s) supprimée(s).`
            );
        }
    } catch (error) {
        console.error(
            "[Contact cleanup] Erreur pendant le nettoyage :",
            error
        );
    } finally {
        cleanupInProgress = false;
    }
};

export const startContactImageCleanupWorker = () => {
    cleanupOldContactImages();

    setInterval(
        cleanupOldContactImages,
        CLEANUP_INTERVAL
    );
};