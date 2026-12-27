import { Plugin, Notice } from "obsidian";
import type { App } from "obsidian";
import { getAPI, ApiVersionUnsupportedError, LOCAL_REST_API_PLUGIN_ID } from "./api-extension";
import { VaultStore } from "./store";
import { ThoughtHubServices } from "./services";
import { registerRoutes } from "./routes";
import { registerMcpTools } from "./mcp";
import { registerOpenApiDescription } from "./openapi";
import { BridgeSettingTab, DEFAULT_SETTINGS } from "./settings";
import type { BridgeSettings } from "./security";

const REQUIRED_API_VERSION = 3;
const HOST_LOADED_EVENT = "obsidian-local-rest-api:loaded";

export default class ThoughtHubBridgePlugin extends Plugin {
  settings: BridgeSettings = { ...DEFAULT_SETTINGS };
  services!: ThoughtHubServices;
  private api: any | undefined;
  private registering = false;
  private storageReady = false;

  async onload(): Promise<void> {
    const stored = await this.loadData();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(stored || {}),
      allowedOrigins: Array.isArray(stored?.allowedOrigins) ? stored.allowedOrigins : [],
      maxPayloadMb: Number.isInteger(stored?.maxPayloadMb) ? stored.maxPayloadMb : 10
    };
    this.services = new ThoughtHubServices(new VaultStore(this.app.vault.adapter as any));
    try {
      await this.services.initialize();
      this.storageReady = true;
    } catch (error) {
      this.settings.hostState = "storage_error";
      console.error("[Thought Hub Bridge] Vault initialization failed", error);
      new Notice("Thought Hub Bridge could not initialize Vault storage. Check the console and Vault permissions.");
    }
    this.addSettingTab(new BridgeSettingTab(this.app, this));
    if (this.storageReady) this.registerWithLocalRestApi();
    this.registerEvent(this.app.workspace.on(HOST_LOADED_EVENT, () => { if (this.storageReady) this.registerWithLocalRestApi(); }));
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private registerWithLocalRestApi(): void {
    if (!this.storageReady || this.registering) return;
    this.registering = true;
    try {
      this.api?.unregister();
      this.api = undefined;
      const api = getAPI(this.app, this.manifest, REQUIRED_API_VERSION);
      if (!api) {
        this.settings.hostState = "waiting_for_local_rest_api";
        void this.saveSettings();
        return;
      }
      this.api = api;
      try {
        registerRoutes(api, this.services, () => this.settings, this.manifest.version);
        registerMcpTools(api, this.services);
        registerOpenApiDescription(api);
        this.settings.hostState = "ready";
        void this.saveSettings();
      } catch (error) {
        api.unregister();
        this.api = undefined;
        this.settings.hostState = "registration_error";
        console.error("[Thought Hub Bridge] API Extension registration failed", error);
        new Notice("Thought Hub Bridge could not register its REST/MCP interfaces. Check Local REST API compatibility and console details.");
        void this.saveSettings();
      }
    } catch (error) {
      if (error instanceof ApiVersionUnsupportedError) {
        this.settings.hostState = "api_version_unsupported";
        new Notice(`Thought Hub Bridge requires Local REST API Extension v${error.requestedVersion}; installed API version is v${error.availableVersion}.`);
      } else {
        this.settings.hostState = "registration_error";
        console.error("[Thought Hub Bridge] Failed to connect to Local REST API", error);
        new Notice("Thought Hub Bridge could not connect to Local REST API. Check that it is enabled.");
      }
      void this.saveSettings();
    } finally {
      this.registering = false;
    }
  }

  onunload(): void {
    this.api?.unregister();
    this.api = undefined;
  }
}

// The Local REST API plugin exposes this Workspace event when its API Extension
// registry becomes available or is reloaded. Keep this augmentation local to the plugin.
declare module "obsidian" {
  interface Workspace {
    on(name: "obsidian-local-rest-api:loaded", callback: () => void): any;
  }
}
