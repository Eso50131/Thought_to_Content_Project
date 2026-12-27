const captureAuthHeader = [{ name: "Authorization", in: "header", required: true, schema: { type: "string" } }];

export const OPENAPI_DESCRIPTION = {
  tags: [{ name: "Thought Hub Bridge", description: "Local business-semantic capture and knowledge routes." }],
  paths: {
    "/thought-hub/v1/health/": {
      get: { tags: ["Thought Hub Bridge"], summary: "Report Bridge readiness.", security: [], responses: { "200": { description: "Bridge status." } } }
    },
    "/thought-hub/v1/captures/finalize/": {
      post: { tags: ["Thought Hub Bridge"], summary: "Archive a conversation snapshot.", security: [], parameters: captureAuthHeader, responses: { "200": { description: "Snapshot archived." }, "401": { description: "Capture token invalid." } } }
    },
    "/thought-hub/v1/annotations/": {
      post: { tags: ["Thought Hub Bridge"], summary: "Save a user annotation.", security: [], parameters: captureAuthHeader, responses: { "201": { description: "Annotation saved." } } }
    },
    "/thought-hub/v1/captures/{captureId}/status/": {
      get: { tags: ["Thought Hub Bridge"], summary: "Read capture status.", security: [], parameters: [...captureAuthHeader, { name: "captureId", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Capture status." } } }
    },
    "/thought-hub/v1/attachments/{attachmentId}/": {
      put: { tags: ["Thought Hub Bridge"], summary: "Save attachment metadata; binary transfer is deferred to P2.", security: [], parameters: [...captureAuthHeader, { name: "attachmentId", in: "path", required: true, schema: { type: "string" } }], responses: { "202": { description: "Metadata saved." } } }
    }
  }
};

export function registerOpenApiDescription(api: any): void {
  api.addOpenApiDescription(OPENAPI_DESCRIPTION);
}
