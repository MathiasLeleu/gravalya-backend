const sendcloudService = {
    
    async createShipment(payload) {
        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const response = await fetch(
            "https://panel.sendcloud.sc/api/v3/shipments",
            {
                method: "POST",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                },
                body: JSON.stringify(payload),
            }
        );

        const responseText = await response.text();

        let data;

        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            data = {};
        }

        if (!response.ok) {
            const error = new Error(
                data.message ||
                data.detail ||
                `Erreur Sendcloud lors de la création de l'expédition (HTTP ${response.status}).`
            );

            error.status = response.status;
            error.details = data;

            throw error;
        }

        return data;
    },

    async getShipmentByReference(externalReferenceId) {
        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const params = new URLSearchParams({
            external_reference_id: externalReferenceId,
        });

        const response = await fetch(
            `https://panel.sendcloud.sc/api/v3/shipments?${params.toString()}`,
            {
                method: "GET",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    Accept: "application/json",
                },
            }
        );

        const responseText = await response.text();

        let data;

        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            data = {};
        }

        if (!response.ok) {
            const error = new Error(
                data.message ||
                data.detail ||
                `Erreur Sendcloud lors de la recherche d'expédition (HTTP ${response.status}).`
            );

            error.status = response.status;
            error.details = data;

            throw error;
        }

        return data;
    },
    
    async getShipmentById(shipmentId) {
        if (
            shipmentId === undefined ||
            shipmentId === null ||
            String(shipmentId).trim() === ""
        ) {
            throw new Error(
                "Identifiant d'expédition Sendcloud invalide."
            );
        }

        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const response = await fetch(
            `https://panel.sendcloud.sc/api/v3/shipments/${encodeURIComponent(String(shipmentId))}`,
            {
                method: "GET",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    Accept: "application/json",
                },
            }
        );

        const responseText = await response.text();

        let data;

        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            data = {};
        }

        if (!response.ok) {
            const error = new Error(
                data.message ||
                data.detail ||
                data.errors?.[0]?.detail ||
                `Erreur Sendcloud lors de la récupération de l'expédition (HTTP ${response.status}).`
            );

            error.status = response.status;
            error.details = data;

            throw error;
        }

        return data;
    },

    async getShipmentLabel(parcelId) {
        if (
            parcelId === undefined ||
            parcelId === null ||
            String(parcelId).trim() === ""
        ) {
            throw new Error("Identifiant de colis Sendcloud invalide.");
        }

        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const response = await fetch(
            `https://panel.sendcloud.sc/api/v3/parcels/${encodeURIComponent(String(parcelId))}/documents/label`,
            {
                method: "GET",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    Accept: "application/pdf",
                },
            }
        );

        if (!response.ok) {
            const errorText = await response.text();

            const error = new Error(
                `Erreur Sendcloud lors du téléchargement de l'étiquette (HTTP ${response.status}).`
            );

            error.status = response.status;
            error.details = errorText;

            throw error;
        }

        return Buffer.from(await response.arrayBuffer());
    },
    
    async getShippingOptions({
        postalCode,
        city,
        weight,
        carrierCode,
        deliveryType,
    }) {
        const payload = {
            from_address: {
                country_code: "FR",
                postal_code: process.env.SENDCLOUD_FROM_POSTAL_CODE,
                city: process.env.SENDCLOUD_FROM_CITY,
            },
            to_address: {
                country_code: "FR",
                postal_code: postalCode,
                city,
            },
            parcels: [
                {
                    weight: {
                        value: String(weight),
                        unit: "kg",
                    },
                },
            ],
            carrier_code: carrierCode,
            calculate_quotes: true,
        };

        payload.functionalities = {
            last_mile:
                deliveryType === "Point relais"
                    ? "service_point"
                    : "home_delivery",
        };

        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const response = await fetch(
            "https://panel.sendcloud.sc/api/v3/shipping-options",
            {
                method: "POST",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                },
                body: JSON.stringify(payload),
            }
        );

        const responseText = await response.text();

        let data;

        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            data = { rawResponse: responseText };
        }

        if (!response.ok) {
            console.error("Erreur options Sendcloud :", {
                status: response.status,
                details: data,
            });

            const error = new Error(
                data.message ||
                data.detail ||
                data.errors?.[0]?.detail ||
                `Impossible de récupérer les options de livraison Sendcloud (HTTP ${response.status}).`
            );

            error.status = response.status;
            error.details = data;

            throw error;
        }

        return data;

    },
    
    async getServicePoints({
        countryCode,
        postalCode,
        city,
        carrierCode,
    }) {
        const params = new URLSearchParams({
            country_code: countryCode,
            address_postal_code: postalCode,
            address_city: city,
            carrier_code: carrierCode,
            limit: "10",
        });

        const credentials = Buffer.from(
            `${process.env.SENDCLOUD_PUBLIC_KEY}:${process.env.SENDCLOUD_PRIVATE_KEY}`
        ).toString("base64");

        const response = await fetch(
            `https://panel.sendcloud.sc/api/v3/service-points?${params.toString()}`,
            {
                method: "GET",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    Accept: "application/json",
                },
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.message ||
                "Impossible de récupérer les points relais Sendcloud."
            );
        }

        return data;
    },
};

export default sendcloudService;