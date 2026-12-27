declare module "obsidian" {
  export interface PluginManifest { id: string; name: string; version: string; minAppVersion: string; }
  export interface EventRef { }
  export interface AdapterList { files: string[]; folders: string[]; }
  export interface DataAdapter {
    exists(path: string): Promise<boolean>;
    mkdir(path: string): Promise<void>;
    read(path: string): Promise<string>;
    write(path: string, data: string): Promise<void>;
    list(path: string): Promise<AdapterList>;
    remove(path: string): Promise<void>;
  }
  export interface Vault { adapter: DataAdapter; }
  export interface Workspace {
    on(name: string, callback: () => void): EventRef;
  }
  export interface App {
    vault: Vault;
    workspace: Workspace;
    plugins?: { enabledPlugins?: Set<string>; plugins?: Record<string, any> };
  }
  export class Plugin {
    app: App;
    manifest: PluginManifest;
    loadData(): Promise<any>;
    saveData(data: any): Promise<void>;
    addSettingTab(tab: PluginSettingTab): void;
    registerEvent(event: EventRef): void;
    onload(): Promise<void> | void;
    onunload(): void;
  }
  export class PluginSettingTab {
    app: App;
    plugin: Plugin;
    containerEl: HTMLElement;
    constructor(app: App, plugin: Plugin);
    display(): void;
  }
  export class Notice { constructor(message: string, timeout?: number); }
}
