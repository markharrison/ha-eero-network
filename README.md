# HomeAssistant Eero Network

Displays devices on Home Network

Uses <https://github.com/EnricoFlammini/Dashboard_EERO/> to push network to HA.

![Eero network panel](images/screenshot1.jpg)


## Display Panel 

Add `eero-network` folder from repo to `www` 

Update `configuration.yaml`

```
panel_custom:
  - name: eero-panel
    url_path: eero-panel
    sidebar_title: Eero Network
    sidebar_icon: mdi:network
    module_url: /local/eero-network/eero-network-dev.js
    config:
      # Data you want to make available to panel
      hello: null
```

