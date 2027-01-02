import multer from "multer";
import { ValidationError } from "../utils/error.js";

const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
];

const fileFilter = (req, file, cb) => {
    if (!allowedTypes.includes(file.mimetype)) {
        return cb(
            new ValidationError(
                "Format d'image non autorisé. Formats acceptés : JPG, PNG et WebP."
            )
        );
    }

    cb(null, true);
};

const uploadContactImage = multer({
    storage: multer.memoryStorage(),
    fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
    },
});

const handleContactImageUpload = (req, res, next) => {
    uploadContactImage.single("picture")(req, res, (error) => {
        if (!error) {
            return next();
        }

        if (error instanceof multer.MulterError) {
            const message = error.code === "LIMIT_FILE_SIZE"
                ? "La photo ne doit pas dépasser 5 Mo."
                : "Le fichier envoyé est invalide.";

            return next(new ValidationError(message));
        }

        return next(error);
    });
};

export {
    handleContactImageUpload,
};