const { renderEeroNetworkContent } = await import(
    `./eero-network-content.js${new URL(import.meta.url).search}`
);

class EeroNetworkPanel extends HTMLElement {

    connectedCallback() {
        // Home Assistant can assign properties before this element is upgraded.
        for (const property of ["hass", "narrow"]) {
            if (Object.prototype.hasOwnProperty.call(this, property)) {
                const value = this[property];
                delete this[property];
                this[property] = value;
            }
        }
        this.render();
    }

    set hass(hass) {
        this._hass = hass;
        this.render();
    }

    set narrow(narrow) {
        this._narrow = narrow;
        this.render();
    }

    async render() {
        const renderVersion = this._renderVersion = (this._renderVersion ?? 0) + 1;

        if (!this._contentElement) {
            this.innerHTML = `
            <header style="
                display: flex;
                align-items: center;
                height: var(--header-height, 56px);
                padding: 0 16px 0 4px;
                background: var(--app-header-background-color);
                color: var(--app-header-text-color);
            ">
                <ha-menu-button></ha-menu-button>
                <h1 style="margin: 0 16px; font-size: 20px; font-weight: 400;">Network</h1>
            </header>
            <div style="padding: 12px 24px 0;">
                <input class="device-filter" type="search" placeholder="Filter devices by name"
                    aria-label="Filter devices by name" autocomplete="off" style="
                    width: 100%;
                    max-width: 320px;
                    box-sizing: border-box;
                    padding: 8px 12px;
                    font-size: 14px;
                    color: var(--primary-text-color);
                    background: var(--card-background-color, transparent);
                    border: 1px solid var(--divider-color, #ccc);
                    border-radius: 4px;
                ">
            </div>
            <div class="network-content" style="
                padding: 12px 24px 24px;
                font-family: Arial, sans-serif;
                color: var(--primary-text-color);
            ">
                <p>Loading eero devices...</p>
            </div>
            `;
            this._contentElement = this.querySelector(".network-content");
            this._filterInput = this.querySelector(".device-filter");
            this._filterInput.addEventListener("input", () => this.applyFilter());
        }
        const menuButton = this.querySelector("ha-menu-button");
        menuButton.hass = this._hass;
        menuButton.narrow = this._narrow;

        try {
            const content = await renderEeroNetworkContent(this._hass);
            if (renderVersion === this._renderVersion) {
                this._contentElement.removeAttribute("role");
                this._contentElement.innerHTML = content;
                this.applyFilter();
            }
        } catch (error) {
            console.error("Unable to load network clients.", error);
            if (renderVersion === this._renderVersion) {
                this._contentElement.setAttribute("role", "alert");
                this._contentElement.textContent =
                    "Unable to load devices. Refresh to retry. " +
                    (error instanceof Error ? error.message : String(error));
            }
        }
    }

    applyFilter() {
        const query = this._filterInput.value.trim().toLowerCase();
        for (const row of this._contentElement.querySelectorAll(".eero-clients tbody tr")) {
            row.hidden = Boolean(query) && !row.dataset.name.includes(query);
        }
    }
}

customElements.define("eero-panel", EeroNetworkPanel);