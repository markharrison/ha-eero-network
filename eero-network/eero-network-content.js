const MESH_DEVICE_IDENTIFIER = ["mqtt", "eero_mesh_network"];
const REGISTRY_CACHE_MS = 30_000;
const STATUS = {
    home: { label: "Online", icon: "🟢", rank: 0 },
    not_home: { label: "Offline", icon: "⚪", rank: 1 },
    unavailable: { label: "Unavailable", icon: "🟡", rank: 2 },
    unknown: { label: "Unknown", icon: "🔴", rank: 3 },
    disabled: { label: "Disabled", icon: "⛔", rank: 4 },
};

let registryCache;

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[character]);
}

function loadRegistries(hass) {
    if (!registryCache || registryCache.connection !== hass.connection ||
        Date.now() >= registryCache.expiresAt) {
        // Bound the cache so later HA updates pick up newly discovered entities.
        const cache = { connection: hass.connection, expiresAt: Infinity };
        cache.request = Promise.all([
            hass.callWS({ type: "config/entity_registry/list" }),
            hass.callWS({ type: "config/device_registry/list" }),
        ]).then((registries) => {
            cache.expiresAt = Date.now() + REGISTRY_CACHE_MS;
            return registries;
        }).catch((error) => {
            if (registryCache === cache) {
                registryCache = undefined;
            }
            throw error;
        });
        registryCache = cache;
    }
    return registryCache.request;
}

function findMeshDevice(devices) {
    const [domain, id] = MESH_DEVICE_IDENTIFIER;
    return devices.find((device) =>
        device.identifiers?.some(([idDomain, idValue]) => idDomain === domain && idValue === id)
    );
}

function entityName(entity, state, device) {
    const name = entity.name || entity.original_name || state?.attributes?.friendly_name;
    const deviceName = device.name_by_user || device.name;
    if (name && deviceName && name.startsWith(`${deviceName} `)) {
        return name.slice(deviceName.length + 1);
    }
    return name || entity.entity_id;
}

function connectionType(entity, attributes) {
    if (typeof attributes.wireless === "boolean") {
        return attributes.wireless ? "Wi-Fi" : "Wired";
    }
    const connection = attributes.connection_type || attributes.connection;
    if (connection) {
        return connection;
    }
    const icon = entity.icon || entity.original_icon || attributes.icon || "";
    if (icon.includes("lan")) {
        return "Wired";
    }
    if (icon.includes("wifi")) {
        return "Wi-Fi";
    }
    return "";
}

function buildClient(entity, hass, device) {
    const state = hass.states[entity.entity_id];
    const attributes = state?.attributes ?? {};
    const statusKey = entity.disabled_by ? "disabled" : (STATUS[state?.state] ? state.state : "unknown");

    return {
        name: entityName(entity, state, device),
        status: STATUS[statusKey],
        connection: connectionType(entity, attributes),
        ip: attributes.ip || attributes.ip_address || attributes.host_ip || "",
        mac: attributes.mac || attributes.mac_address || "",
        lastSeen: attributes.last_seen_connected || "",
        band: /^(none|null|unknown)?$/i.test(String(attributes.band ?? "").trim()) ? "" : String(attributes.band).trim(),
    };
}

function networkValue(entity, state, hass) {
    if (entity.disabled_by) {
        return "Disabled";
    }
    if (!state || state.state === "unknown") {
        return "Unknown";
    }
    if (state.state === "unavailable") {
        return "Unavailable";
    }
    if (state.attributes.device_class === "connectivity") {
        if (state.state === "on") {
            return "Connected";
        }
        if (state.state === "off") {
            return "Disconnected";
        }
    }
    if (hass.formatEntityState) {
        return hass.formatEntityState(state);
    }
    const unit = state.attributes.unit_of_measurement;
    return unit ? `${state.state} ${unit}` : state.state;
}

function compareNames(first, second) {
    return first.name.localeCompare(second.name, undefined, { numeric: true, sensitivity: "base" });
}

function renderNetworkInfo(entities, hass, device) {
    const metrics = entities.map((entity) => {
        const state = hass.states[entity.entity_id];
        return {
            name: entityName(entity, state, device),
            value: networkValue(entity, state, hass),
        };
    }).sort(compareNames);
    return `
        <section class="eero-network-info" aria-labelledby="eero-network-heading">
            <h2 id="eero-network-heading" class="eero-section-heading">Network information</h2>
            ${metrics.length ? `<table class="eero-network-table" aria-labelledby="eero-network-heading">
                <thead>
                    <tr><th scope="col">Item</th><th scope="col">Value</th></tr>
                </thead>
                <tbody>
                    ${metrics.map(({ name, value }) => `
                        <tr><th scope="row">${escapeHtml(name)}</th><td>${escapeHtml(value)}</td></tr>
                    `).join("")}
                </tbody>
            </table>` : "<p>No additional network entities found on the eero Mesh System device.</p>"}
        </section>
    `;
}

function renderConnection(connection, band) {
    const icon = connection === "Wi-Fi" ? "mdi:wifi" :
        connection === "Wired" ? "mdi:ethernet-cable" : "";
    if (!icon) {
        return escapeHtml(connection || "-");
    }
    const label = connection === "Wi-Fi" && band ? `${connection} ${band}` : connection;
    const bandLabel = connection === "Wi-Fi" && band ?
        `<span class="eero-band" aria-hidden="true">${escapeHtml(String(band).replace(/\s*GHz$/i, "G"))}</span>` : "";
    return `<ha-icon class="eero-connection-icon" icon="${icon}" role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"></ha-icon>${bandLabel}`;
}

function formatLastSeen(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) {
        return "";
    }
    const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    if (date.toDateString() === new Date().toDateString()) {
        return time;
    }
    return `${time}\u00A0\u00A0${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
}

function renderClients(clients) {
    const showIp = clients.some((client) => client.ip);
    const showLastSeen = clients.some((client) => client.status !== STATUS.home && client.lastSeen);
    const onlineCount = clients.filter((client) => client.status === STATUS.home).length;

    return `
        <div style="overflow-x: auto;">
            <table class="eero-clients">
                <caption>${onlineCount} of ${clients.length} eero network clients online</caption>
                <thead>
                    <tr>
                        <th scope="col">Device</th>
                        <th scope="col"></th>
                        <th scope="col"></th>
                        ${showIp ? '<th scope="col">IP address</th>' : ""}
                        <th scope="col">MAC address</th>
                        ${showLastSeen ? '<th scope="col">Last seen</th>' : ""}
                    </tr>
                </thead>
                <tbody>
                    ${clients.map((client) => `
                        <tr data-name="${escapeHtml(client.name.toLowerCase())}">
                            <td>${escapeHtml(client.name)}</td>
                            <td title="${escapeHtml(client.status.label)}">${client.status.icon}</td>
                            <td>${renderConnection(client.connection, client.band)}</td>
                            ${showIp ? `<td>${escapeHtml(client.ip || " ")}</td>` : ""}
                            <td class="mono">${escapeHtml(client.mac || " ")}</td>
                            ${showLastSeen ? `<td>${client.status === STATUS.home ? "" :
                                escapeHtml(formatLastSeen(client.lastSeen))}</td>` : ""}
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
}

export async function renderEeroNetworkContent(hass) {
    if (!hass) {
        return "<p>Waiting for Home Assistant...</p>";
    }

    const [entities, devices] = await loadRegistries(hass);
    const meshDevice = findMeshDevice(devices);
    if (!meshDevice) {
        return "<p>eero Mesh System device not found. Check that the eero MQTT bridge is publishing discovery messages.</p>";
    }

    const meshEntities = entities.filter((entity) => entity.device_id === meshDevice.id);
    const clients = meshEntities
        .filter((entity) =>
            entity.entity_id.startsWith("device_tracker.")
        )
        .map((entity) => buildClient(entity, hass, meshDevice))
        .sort(compareNames);

    const networkEntities = meshEntities.filter((entity) =>
        !entity.entity_id.startsWith("device_tracker.")
    );

    return `
        <style>
            .eero-network-info { margin-top: 24px; }
            .eero-section-heading { font-size: 20px; font-weight: 400; }
            .network-content > .eero-section-heading { margin-top: 0; }
            .eero-network-table { width: auto; max-width: 100%; border-collapse: collapse; }
            .eero-network-table th, .eero-network-table td {
                padding: 12px 8px;
                border-bottom: 1px solid var(--divider-color, #ccc);
                text-align: start;
                overflow-wrap: anywhere;
            }
            .eero-network-table tbody th { font-weight: 400; }
            .eero-clients { width: auto; border-collapse: collapse; }
            .eero-clients caption { text-align: start; padding-bottom: 8px; }
            .eero-clients th, .eero-clients td {
                padding: 12px 8px;
                border-bottom: 1px solid var(--divider-color, #ccc);
                text-align: start;
                white-space: nowrap;
            }
            .eero-clients .mono { font-family: monospace; }
            .eero-band {
                margin-inline-start: 2px;
                font-size: 9px;
                color: var(--secondary-text-color);
                vertical-align: middle;
            }
            .eero-connection-icon {
                --mdc-icon-size: 20px;
                display: inline-block;
                width: 20px;
                height: 20px;
                vertical-align: middle;
            }
        </style>
        <h2 class="eero-section-heading">Device Information</h2>
        ${clients.length ? renderClients(clients) : "<p>No eero client trackers found on the eero Mesh System device.</p>"}
        ${renderNetworkInfo(networkEntities, hass, meshDevice)}
    `;
}