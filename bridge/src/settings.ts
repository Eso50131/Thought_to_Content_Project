import { PluginSettingTab, Notice } from "obsidian";
import type { App } from "obsidian";
import type { BridgeSettings } from "./security";
import { createCaptureToken, tokenStatus } from "./security";

export const DEFAULT_SETTINGS: BridgeSettings = {
  captureTokenHash: null,
  tokenCreatedAt: null,
  allowedOrigins: [],
  maxPayloadMb: 10,
  hostState: "waiting_for_local_rest_api"
};

export class BridgeSettingTab extends PluginSettingTab {
  private pendingToken: string | null = null;
  constructor(app: App, private readonly bridge: any) { super(app, bridge); }

  display(): void {
    const root = this.containerEl;
    root.innerHTML = "";
    const heading = document.createElement("h2");
    heading.textContent = "Thought Hub Bridge";
    root.appendChild(heading);

    const state = document.createElement("p");
    state.className = "thought-hub-setting-status";
    state.textContent = `Local REST API: ${this.bridge.settings.hostState}`;
    root.appendChild(state);

    const tokenHeading = document.createElement("h3");
    tokenHeading.textContent = "Capture token";
    root.appendChild(tokenHeading);
    const status = tokenStatus(this.bridge.settings);
    const tokenStatusEl = document.createElement("p");
    tokenStatusEl.textContent = status.paired ? `Paired · created ${status.created_at}` : "Not paired. Generate a scoped token for Thought Capture.";
    root.appendChild(tokenStatusEl);

    const tokenButton = document.createElement("button");
    tokenButton.textContent = status.paired ? "Rotate capture token" : "Generate capture token";
    tokenButton.addEventListener("click", async () => {
      const generated = await createCaptureToken();
      this.bridge.settings.captureTokenHash = generated.hash;
      this.bridge.settings.tokenCreatedAt = new Date().toISOString();
      await this.bridge.saveSettings();
      this.pendingToken = generated.token;
      this.display();
      new Notice("Capture token generated. Copy it now; the plaintext is shown only once.");
    });
    root.appendChild(tokenButton);

    if (this.pendingToken) {
      const tokenBox = document.createElement("input");
      tokenBox.className = "thought-hub-token";
      tokenBox.type = "text";
      tokenBox.readOnly = true;
      tokenBox.value = this.pendingToken;
      root.appendChild(tokenBox);
      const copy = document.createElement("button");
      copy.textContent = "Copy token";
      copy.addEventListener("click", async () => {
        await navigator.clipboard.writeText(this.pendingToken || "");
        new Notice("Capture token copied.");
      });
      root.appendChild(copy);
      const hide = document.createElement("button");
      hide.textContent = "Hide token";
      hide.addEventListener("click", () => { this.pendingToken = null; this.display(); });
      root.appendChild(hide);
    }

    const originHeading = document.createElement("h3");
    originHeading.textContent = "Allowed browser extension Origins";
    root.appendChild(originHeading);
    const originHelp = document.createElement("p");
    originHelp.textContent = "One Origin per line, e.g. chrome-extension://YOUR_EDGE_EXTENSION_ID. Leave empty until the browser extension is installed. Requests without an Origin (PowerShell/local CLI) remain allowed.";
    root.appendChild(originHelp);
    const origins = document.createElement("textarea");
    origins.rows = 4;
    origins.style.width = "100%";
    origins.value = (this.bridge.settings.allowedOrigins || []).join("\n");
    root.appendChild(origins);
    const saveOrigins = document.createElement("button");
    saveOrigins.textContent = "Save allowed Origins";
    saveOrigins.addEventListener("click", async () => {
      this.bridge.settings.allowedOrigins = origins.value.split(/[\r\n,]+/).map((x: string) => x.trim()).filter(Boolean).filter((x: string) => /^(https?:\/\/|chrome-extension:\/\/|moz-extension:\/\/)/.test(x));
      await this.bridge.saveSettings();
      new Notice("Allowed Origins saved.");
    });
    root.appendChild(saveOrigins);

    const sizeHeading = document.createElement("h3");
    sizeHeading.textContent = "Capture request limit";
    root.appendChild(sizeHeading);
    const size = document.createElement("input");
    size.type = "number";
    size.min = "1";
    size.max = "25";
    size.value = String(this.bridge.settings.maxPayloadMb || 10);
    root.appendChild(size);
    const saveSize = document.createElement("button");
    saveSize.textContent = "Save limit";
    saveSize.addEventListener("click", async () => {
      const value = Number(size.value);
      if (!Number.isInteger(value) || value < 1 || value > 25) { new Notice("Enter a value from 1 to 25 MB."); return; }
      this.bridge.settings.maxPayloadMb = value;
      await this.bridge.saveSettings();
      new Notice("Payload limit saved.");
    });
    root.appendChild(saveSize);
  }
}
