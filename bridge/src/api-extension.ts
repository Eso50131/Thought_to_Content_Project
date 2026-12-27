import type { App, PluginManifest } from "obsidian";

export const LOCAL_REST_API_PLUGIN_ID = "obsidian-local-rest-api";
export class ApiVersionUnsupportedError extends Error {
  constructor(public requestedVersion: number, public availableVersion: number) {
    super(`Obsidian Local REST API does not support API version ${requestedVersion}. The installed plugin supports API version ${availableVersion}.`);
    this.name = "ApiVersionUnsupportedError";
  }
}

// Kept byte-for-byte in behavior with the upstream publicApi.js helper. The helper is
// intentionally tiny and dependency-free; upstream MIT attribution is in THIRD_PARTY_NOTICES.md.
export function getAPI(app: App, manifest: PluginManifest, version?: number): any | undefined {
  const plugins = (app as any).plugins?.plugins;
  const plugin = plugins?.[LOCAL_REST_API_PLUGIN_ID];
  if (!plugin) return undefined;
  const api = plugin.getPublicApi(manifest);
  if (version !== undefined) {
    const availableVersion = api.apiVersion ?? 1;
    if (availableVersion < version) throw new ApiVersionUnsupportedError(version, availableVersion);
  }
  return api;
}
