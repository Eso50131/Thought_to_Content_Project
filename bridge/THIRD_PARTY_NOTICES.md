# Third-party notices

## Obsidian Local REST API API Extension

Thought Hub Bridge integrates with the public API Extension surface of `obsidian-local-rest-api` and includes a small helper equivalent in behavior to the upstream `getAPI` lookup helper. The helper resolves the host plugin's documented `getPublicApi(manifest)` entry point and checks `apiVersion`; it does not copy the host's REST/MCP server implementation.

Project: https://github.com/coddingtonbear/obsidian-local-rest-api
Copyright: Copyright (c) 2023, Adam Coddington
License: MIT

MIT License

Copyright (c) 2023, Adam Coddington

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice (including the next paragraph) shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Zod v3 schema conventions

The MCP schema adapter follows the structural field metadata conventions consumed by the Local REST API API Extension v3 (Zod v3 type names and `_def` fields). It is a project-local compatibility adapter, not a copied Zod distribution and not a full implementation of Zod.

Project: https://github.com/colinhacks/zod
License: MIT (upstream license applies to Zod; no Zod source files are bundled in this project).
