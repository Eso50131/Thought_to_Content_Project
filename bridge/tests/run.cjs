const assert = require('node:assert/strict');
const { VaultStore } = require('../build/src/store.js');
const { ThoughtHubServices } = require('../build/src/services.js');
const { BridgeError, joinPath, safeId } = require('../build/src/util.js');
const { createCaptureToken, verifyCaptureToken, authorizeOrigin } = require('../build/src/security.js');
const { registerRoutes } = require('../build/src/routes.js');
const { registerMcpTools } = require('../build/src/mcp.js');
const { mz } = require('../build/src/schemas.js');
const { getAPI, ApiVersionUnsupportedError } = require('../build/src/api-extension.js');

class FakeAdapter {
  constructor() { this.files = new Map(); this.dirs = new Set(['']); }
  async exists(p) { return this.files.has(p) || this.dirs.has(p); }
  async mkdir(p) {
    if (this.dirs.has(p)) return;
    const parent = p.split('/').slice(0,-1).join('/');
    if (!this.dirs.has(parent)) throw new Error(`missing parent ${parent}`);
    this.dirs.add(p);
  }
  async read(p) { if (!this.files.has(p)) throw new Error('not found'); return this.files.get(p); }
  async write(p, data) {
    const parent = p.split('/').slice(0,-1).join('/');
    if (!this.dirs.has(parent)) throw new Error(`missing parent ${parent}`);
    this.files.set(p, data);
  }
  async remove(p) { this.files.delete(p); this.dirs.delete(p); }
  async list(p) {
    const prefix = p ? `${p}/` : '';
    const files = [];
    const folders = [];
    for (const file of this.files.keys()) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length);
      if (rest && !rest.includes('/')) files.push(file);
    }
    for (const dir of this.dirs) {
      if (!dir || !dir.startsWith(prefix) || dir === p) continue;
      const rest = dir.slice(prefix.length);
      if (rest && !rest.includes('/')) folders.push(dir);
    }
    return { files, folders };
  }
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }
function fixture() {
  const adapter = new FakeAdapter();
  const store = new VaultStore(adapter);
  const services = new ThoughtHubServices(store);
  return { adapter, store, services };
}
function sampleConversation(title='P1 Test') {
  return {
    schema_version: '1.0.0', conversation_id: 'conv_test_001', capture_key: 'cap_test_001',
    platform: 'chatgpt', provider_conversation_id: 'provider-1', title,
    url: 'https://chatgpt.com/c/test', captured_at: '2026-11-20T10:00:00.000Z',
    adapter_version: 'chatgpt-adapter/0.1.0', capture_status: 'complete_as_visible',
    coverage: { messages:'complete', branches:'partial', attachments:'not_supported', citations:'complete', tool_events:'partial' },
    messages: [
      { message_id:'msg_user_001', role:'user', sequence:0, content_blocks:[{type:'text',text:'What is the key question?'}], raw_text:'What is the key question?' },
      { message_id:'msg_assistant_001', role:'assistant', sequence:1, content_blocks:[{type:'markdown',text:'A useful answer.'}], raw_text:'A useful answer.', provider_raw:{cookie:'secret',safe_field:'kept'} }
    ], events: [], attachments: [], tags:['test']
  };
}

// 1
 test('initialize creates the agreed Vault folders', async () => {
  const { adapter, services } = fixture(); await services.initialize();
  assert.equal(await adapter.exists('00_Inbox/Conversations'), true);
  assert.equal(await adapter.exists('99_System/indexes'), true);
});
// 2
test('finalize writes immutable revision, manifest and Markdown projection', async () => {
  const { adapter, services } = fixture(); await services.initialize();
  const result = await services.finalizeCapture(sampleConversation());
  assert.equal(result.revision, 1);
  assert.equal(await adapter.exists(result.manifest_path), true);
  assert.equal(await adapter.exists(result.markdown_path), true);
  assert.equal(await adapter.exists('00_Inbox/Conversations/2026/11/conv_test_001/revisions/0001.json'), true);
});
// 3
test('same capture key and same canonical payload is idempotent', async () => {
  const { services } = fixture(); await services.initialize();
  const a = await services.finalizeCapture(sampleConversation());
  const b = await services.finalizeCapture(sampleConversation());
  assert.equal(a.revision, b.revision);
  assert.equal(b.idempotent_replay, true);
});
// 4
test('same capture key with changed snapshot creates a new revision', async () => {
  const { services } = fixture(); await services.initialize();
  await services.finalizeCapture(sampleConversation());
  const next = await services.finalizeCapture(sampleConversation('Updated title'));
  assert.equal(next.revision, 2);
  assert.equal(next.idempotent_replay, false);
});
// 5
test('capture key cannot be rebound to another conversation id', async () => {
  const { services } = fixture(); await services.initialize();
  await services.finalizeCapture(sampleConversation());
  const other = sampleConversation(); other.conversation_id = 'conv_other_001';
  await assert.rejects(() => services.finalizeCapture(other), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
});
// 6
test('provider_raw secret fields are stripped before persistence', async () => {
  const { services, adapter } = fixture(); await services.initialize();
  await services.finalizeCapture(sampleConversation());
  const raw = await adapter.read('00_Inbox/Conversations/2026/11/conv_test_001/revisions/0001.json');
  assert.equal(raw.includes('secret'), false);
  assert.equal(raw.includes('safe_field'), true);
});
// 7
test('annotation requires an existing message and is persisted separately', async () => {
  const { services, adapter } = fixture(); await services.initialize();
  await services.finalizeCapture(sampleConversation());
  const saved = await services.saveAnnotation({
    schema_version:'1.0.0', annotation_id:'ann_test_001', conversation_id:'conv_test_001',
    target_type:'text_range', message_id:'msg_user_001', annotation_type:'must_keep',
    selected_text:'key question', prefix_text:'What is the ', suffix_text:'?', note:'Keep this', tags:['core'], created_at:'2026-11-20T10:01:00Z'
  });
  assert.equal(saved.status, 'saved');
  assert.equal(await adapter.exists('01_Annotations/conv_test_001/ann_test_001.json'), true);
});
// 8
test('annotation to unknown message is rejected', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  await assert.rejects(() => services.saveAnnotation({
    schema_version:'1.0.0', annotation_id:'ann_test_002', conversation_id:'conv_test_001', target_type:'message',
    message_id:'msg_missing', annotation_type:'note', created_at:'2026-11-20T10:01:00Z'
  }), (e) => e.code === 'SOURCE_REFERENCE_INVALID');
});
// 9
test('conversation retrieval paginates and preserves capture status', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const page = await services.getConversation({ conversation_id:'conv_test_001', page_size:1 });
  assert.equal(page.messages.length, 1);
  assert.equal(page.meta.next_cursor, '1');
  assert.equal(page.conversation.capture_status, 'complete_as_visible');
});
// 10
test('materials package includes annotations and coverage', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  await services.saveAnnotation({ schema_version:'1.0.0', annotation_id:'ann_test_003', conversation_id:'conv_test_001', target_type:'message', message_id:'msg_user_001', annotation_type:'agree', created_at:'2026-11-20T10:01:00Z' });
  const materials = await services.getConversationMaterials({ conversation_id:'conv_test_001' });
  assert.equal(materials.annotations.length, 1);
  assert.equal(materials.conversation.coverage.branches, 'partial');
});
// 11
test('artifact save/get keeps source links and immutable revision', async () => {
  const { services, adapter } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({ artifact_type:'thinking_dossier', title:'Test Dossier', task_id:'task_test_001', source_ids:['conv_test_001'], source_attribution:[{source_id:'conv_test_001',attribution:'user_confirmed'}], content:'# Core\n\nA test.', format:'markdown', tags:['test'] });
  const artifact = await services.getArtifact({ artifact_id:saved.artifact_id });
  assert.equal(artifact.version, 1);
  assert.equal(artifact.content.includes('A test.'), true);
  assert.equal(saved.content_path, null);
  assert.equal(saved.projection_status, 'disabled');
  assert.equal(artifact.revision_path, saved.revision_path);
  assert.equal(await adapter.exists(saved.revision_path), true);
});
// 12
test('artifact source references are validated', async () => {
  const { services } = fixture(); await services.initialize();
  await assert.rejects(() => services.saveArtifact({ artifact_type:'thinking_dossier', title:'Bad', task_id:'task_test_002', source_ids:['conv_missing'], source_attribution:[{source_id:'conv_missing',attribution:'user_confirmed'}], content:'x', format:'markdown' }), (e) => e.code === 'SOURCE_REFERENCE_INVALID');
});
// 13
test('artifact source linking creates a new version', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({ artifact_type:'analysis_report', title:'Report', task_id:'task_test_003', source_ids:['conv_test_001'], source_attribution:[{source_id:'conv_test_001',attribution:'user_confirmed'}], content:'A report', format:'markdown' });
  const updated = await services.linkArtifactSources({ artifact_id:saved.artifact_id, source_ids:['conv_test_001'], source_attribution:[{source_id:'conv_test_001',attribution:'related'}] });
  assert.equal(updated.version, 2);
});
// 14
test('restart rebuilds indexes from Vault files', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  const status = await restarted.getCaptureStatus({ conversation_id:'conv_test_001' });
  assert.equal(status.revision, 1);
});
// 15
test('path traversal and malformed IDs are rejected', async () => {
  assert.throws(() => joinPath('00_Inbox', '../outside'), (e) => e.code === 'INVALID_PATH');
  assert.throws(() => safeId('conv_../../x', 'conv', 'conversation_id'), (e) => e.code === 'INVALID_PAYLOAD');
});
// 16
test('capture token is one-way stored and verifies', async () => {
  const token = await createCaptureToken();
  assert.equal(await verifyCaptureToken(token.token, token.hash), true);
  assert.equal(await verifyCaptureToken('wrong', token.hash), false);
});
// 17
test('origin allowlist accepts no-Origin local CLI and rejects unknown web Origin', () => {
  assert.doesNotThrow(() => authorizeOrigin(undefined, []));
  assert.doesNotThrow(() => authorizeOrigin('chrome-extension://abc', ['chrome-extension://abc']));
  assert.throws(() => authorizeOrigin('https://evil.example', ['chrome-extension://abc']), (e) => e.code === 'ORIGIN_NOT_ALLOWED');
});
// 18
test('REST routes register health and protected capture endpoint', async () => {
  const { services } = fixture(); await services.initialize();
  const routes = new Map();
  const api = { addPublicRoute(path) { const r = {}; routes.set(path, r); for (const m of ['get','post','put']) r[m] = (fn) => { r[m + 'Handler'] = fn; return r; }; return r; } };
  const settings = { captureTokenHash:null, tokenCreatedAt:null, allowedOrigins:[], maxPayloadMb:10, hostState:'ready' };
  registerRoutes(api, services, () => settings, require('../manifest.json').version);
  const response = { code:200, body:null, status(n){this.code=n;return this;}, json(v){this.body=v;} };
  routes.get('/thought-hub/v1/health/').getHandler({}, response);
  assert.equal(response.body.data.status, 'ready');
  assert.equal(response.body.data.version, require('../manifest.json').version);
  assert.equal(response.body.data.version, require('../package.json').version);
  assert.equal(typeof routes.get('/thought-hub/v1/captures/finalize/').postHandler, 'function');
});
test('MCP requires attribution objects and preserves their metadata on save, link and read', async () => {
  const { services } = fixture();
  await services.initialize();
  await services.finalizeCapture(sampleConversation());
  const tools = new Map();
  registerMcpTools({addMcpTool(t) { tools.set(t.name, t); }}, services);
  const get = (name) => tools.get('thought_hub_' + name);
  const origin = {source_id: 'conv_test_001', attribution:'assistant_proposed', user_stance:'rejected', message_ids:['msg_assistant_001']};
  for (const name of ['save_artifact','link_artifact_sources']) {
    const node = get(name).inputSchema.source_attribution;
    assert.equal(node._def.type._def.typeName,'ZodObject');
    assert.equal(node._def.type._def.shape().source_id.isOptional(), false);
    assert.deepEqual(node.parseValue([origin]).value,[origin]);
    for (const bad of ['text', null, {}, {source_id:1}, {source_id:' '}])
      assert.equal(node.parseValue([bad]).status,'aborted');
  }
  const input = {artifact_type:'thinking_dossier', title:'Attribution', task_id:'task_metadata', content:'Fixture', format:'markdown',
      source_ids:['conv_test_001'], source_attribution:[origin]};
  const bad = await get('save_artifact').callback({...input,source_attribution:[{source_id:'conv_other'}]});
  assert.equal(bad.isError, true);
  const created = (await get('save_artifact').callback(input)).structuredContent.data;
  const extra = {source_id:'external:example', source_type:'external'};
  const linked = (await get('link_artifact_sources').callback({artifact_id:created.artifact_id,source_ids:[extra.source_id],source_attribution:[extra]})).structuredContent.data;
  assert.equal(linked.version,2);
  for (const version of [1,2]) {
    const actual = (await get('get_artifact').callback({artifact_id:created.artifact_id,version})).structuredContent.data;
    assert.deepEqual(actual.source_attribution,version===1?[origin]:[origin,extra]);
    assert.equal(actual.content_path,null);
    assert.equal(actual.content_hash,version===1?created.content_hash:linked.content_hash);
  }
});
// 19
test('MCP registers the eight specified business tools', async () => {
  const { services } = fixture(); await services.initialize();
  const tools = new Map();
  registerMcpTools({ addMcpTool(def) { tools.set(def.name, def); } }, services);
  assert.equal(tools.size, 8);
  assert.ok(tools.has('thought_hub_get_conversation_materials'));
  assert.ok(tools.get('thought_hub_save_artifact').outputSchema);
});
// 20
test('MCP tool callback returns structured result', async () => {
  const { services } = fixture(); await services.initialize();
  let def;
  registerMcpTools({ addMcpTool(d) { if (d.name === 'thought_hub_search_conversations') def = d; } }, services);
  const output = await def.callback({ query:'nothing', limit:5 });
  assert.equal(output.structuredContent.ok, true);
  assert.equal(Array.isArray(output.structuredContent.data.items), true);
});

// 21
test('minimal MCP schema nodes expose Zod-v3-compatible type definitions', () => {
  const required = mz.string();
  const optional = mz.string().optional();
  const tags = mz.array(mz.string());
  assert.equal(required._def.typeName, 'ZodString');
  assert.equal(required.isOptional(), false);
  assert.equal(optional._def.typeName, 'ZodOptional');
  assert.equal(optional.isOptional(), true);
  assert.equal(tags._def.typeName, 'ZodArray');
  assert.equal(tags._def.type._def.typeName, 'ZodString');
});
// 22
test('API Extension helper resolves v3 and rejects an older host', () => {
  const app = { plugins: { plugins: { 'obsidian-local-rest-api': { getPublicApi: () => ({ apiVersion:3 }) } } } };
  assert.equal(getAPI(app, { id:'thought-hub-bridge' }, 3).apiVersion, 3);
  const old = { plugins: { plugins: { 'obsidian-local-rest-api': { getPublicApi: () => ({ apiVersion:2 }) } } } };
  assert.throws(() => getAPI(old, { id:'thought-hub-bridge' }, 3), ApiVersionUnsupportedError);
});
// 23
test('bundled main.js loads with Obsidian runtime externalized', () => {
  const Module = require('node:module');
  const original = Module._load;
  Module._load = function(request, parent, isMain) {
    if (request === 'obsidian') return {
      Plugin: class Plugin {},
      PluginSettingTab: class PluginSettingTab { constructor(app, plugin) { this.app=app; this.plugin=plugin; this.containerEl={innerHTML:''}; } },
      Notice: class Notice {}
    };
    return original.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../dist/main.js')];
    const pluginModule = require('../dist/main.js');
    assert.equal(typeof pluginModule.default, 'function');
  } finally { Module._load = original; }
});

// 24
test('startup recovers an orphaned immutable revision without a manifest', async () => {
  const adapter = new FakeAdapter();
  const dirs = ['00_Inbox','00_Inbox/Conversations','00_Inbox/Conversations/2026','00_Inbox/Conversations/2026/11','00_Inbox/Conversations/2026/11/conv_test_001','00_Inbox/Conversations/2026/11/conv_test_001/revisions'];
  for (const d of dirs) adapter.dirs.add(d);
  const snapshot = sampleConversation();
  snapshot.revision = 1; snapshot.content_hash = 'sha256:orphan'; snapshot.saved_at = '2026-11-20T10:01:00Z';
  adapter.files.set('00_Inbox/Conversations/2026/11/conv_test_001/revisions/0001.json', JSON.stringify(snapshot));
  const services = new ThoughtHubServices(new VaultStore(adapter)); await services.initialize();
  assert.equal(await adapter.exists('00_Inbox/Conversations/2026/11/conv_test_001/manifest.json'), true);
  assert.equal(await adapter.exists('00_Inbox/Conversations/2026/11/conv_test_001/conversation.md'), true);
  assert.equal((await services.getCaptureStatus({conversation_id:'conv_test_001'})).revision, 1);
});
// 25
test('startup rebuilds a missing or stale Markdown projection from raw revision', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  adapter.files.delete('00_Inbox/Conversations/2026/11/conv_test_001/conversation.md');
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  assert.equal(await adapter.exists('00_Inbox/Conversations/2026/11/conv_test_001/conversation.md'), true);
});
// 26
test('concurrent duplicate finalization is serialized and idempotent', async () => {
  const { services } = fixture(); await services.initialize();
  const [a,b] = await Promise.all([services.finalizeCapture(sampleConversation()), services.finalizeCapture(sampleConversation())]);
  assert.equal(a.revision, 1); assert.equal(b.revision, 1);
  assert.equal([a.idempotent_replay,b.idempotent_replay].filter(Boolean).length, 1);
});
// 27
test('annotation updates retain the original creation time and archive a prior version', async () => {
  const { services, adapter } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const base = { schema_version:'1.0.0', annotation_id:'ann_update_001', conversation_id:'conv_test_001', target_type:'message', message_id:'msg_user_001', annotation_type:'note', created_at:'2026-11-20T10:01:00Z' };
  await services.saveAnnotation({...base, note:'first'});
  const updated = await services.saveAnnotation({...base, created_at:'2026-11-20T11:00:00Z', note:'second'});
  assert.equal(updated.revision, 2);
  const current = JSON.parse(await adapter.read('01_Annotations/conv_test_001/ann_update_001.json'));
  assert.equal(current.created_at, '2026-11-20T10:01:00.000Z');
  assert.equal(await adapter.exists('01_Annotations/conv_test_001/ann_update_001.revisions/0002.json'), true);
});
// 28
test('protected REST route accepts valid token and rejects missing token', async () => {
  const { services } = fixture(); await services.initialize();
  const routes = new Map();
  const api = { addPublicRoute(path) { const r={}; routes.set(path,r); for (const m of ['get','post','put']) r[m]=(fn)=>{r[m+'Handler']=fn;return r;}; return r; } };
  const token = await createCaptureToken();
  const settings = { captureTokenHash:token.hash, tokenCreatedAt:new Date().toISOString(), allowedOrigins:['chrome-extension://testid'], maxPayloadMb:10, hostState:'ready' };
  registerRoutes(api, services, () => settings, require('../manifest.json').version);
  const invoke = async (auth) => { const response={code:200,body:null,status(n){this.code=n;return this;},json(v){this.body=v;}}; await routes.get('/thought-hub/v1/captures/finalize/').postHandler({headers:{authorization:auth,origin:'chrome-extension://testid','content-type':'application/json'},body:sampleConversation(),ip:'127.0.0.1'},response); return response; };
  const denied = await invoke(undefined); assert.equal(denied.code,401);
  const accepted = await invoke(`Bearer ${token.token}`); assert.equal(accepted.body.ok,true); assert.equal(accepted.body.data.revision,1);
});

// 29
test('Markdown projection uses safe fences for code containing triple backticks', async () => {
  const { services, adapter } = fixture(); await services.initialize();
  const snapshot = sampleConversation();
  snapshot.messages[0].content_blocks = [{type:'code', language:'js', text:"const x = ```;\nconsole.log(x);"}];
  await services.finalizeCapture(snapshot);
  const md = await adapter.read('00_Inbox/Conversations/2026/11/conv_test_001/conversation.md');
  assert.ok(md.includes('````js'));
});
// 30
test('REST route rejects a disallowed Origin even with a valid token', async () => {
  const { services } = fixture(); await services.initialize();
  const routes = new Map(); const api = { addPublicRoute(path) { const r={}; routes.set(path,r); for (const m of ['get','post','put']) r[m]=(fn)=>{r[m+'Handler']=fn;return r;}; return r; } };
  const token = await createCaptureToken(); const settings={captureTokenHash:token.hash,allowedOrigins:['chrome-extension://allowed'],maxPayloadMb:10,hostState:'ready'};
  registerRoutes(api, services, () => settings, require('../manifest.json').version);
  const res={code:200,body:null,status(n){this.code=n;return this;},json(v){this.body=v;}};
  await routes.get('/thought-hub/v1/captures/finalize/').postHandler({headers:{authorization:`Bearer ${token.token}`,origin:'chrome-extension://blocked'},body:sampleConversation(),ip:'127.0.0.1'},res);
  assert.equal(res.code,403); assert.equal(res.body.error.error_code,'ORIGIN_NOT_ALLOWED');
});
// 31
test('REST route enforces configured request body size limit', async () => {
  const { services } = fixture(); await services.initialize();
  const routes = new Map(); const api = { addPublicRoute(path) { const r={}; routes.set(path,r); for (const m of ['get','post','put']) r[m]=(fn)=>{r[m+'Handler']=fn;return r;}; return r; } };
  const token = await createCaptureToken(); const settings={captureTokenHash:token.hash,allowedOrigins:[],maxPayloadMb:1,hostState:'ready'};
  registerRoutes(api, services, () => settings, require('../manifest.json').version);
  const res={code:200,body:null,status(n){this.code=n;return this;},json(v){this.body=v;}};
  await routes.get('/thought-hub/v1/captures/finalize/').postHandler({headers:{authorization:`Bearer ${token.token}`,'content-length':String(2*1024*1024)},body:sampleConversation(),ip:'127.0.0.1'},res);
  assert.equal(res.code,413); assert.equal(res.body.error.error_code,'PAYLOAD_TOO_LARGE');
});
// 32
test('startup rebuilds Artifact index from immutable revision records', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({artifact_type:'thinking_dossier',title:'Index Rebuild',task_id:'task_index_001',source_ids:['conv_test_001'],source_attribution:[],content:'Rebuild test',format:'markdown'});
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  const loaded = await restarted.getArtifact({artifact_id:saved.artifact_id});
  assert.equal(loaded.title,'Index Rebuild');
});

// 33
test('startup rebuilds a missing Artifact projection from its immutable revision', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({artifact_type:'content_package',title:'Projection Recovery',task_id:'task_projection_001',source_ids:['conv_test_001'],source_attribution:[],content:'Restore this projection',format:'markdown'});
  adapter.files.delete(saved.content_path);
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  const projection = await adapter.read(saved.content_path);
  assert.ok(projection.includes('Restore this projection'));
  assert.ok(projection.includes('version: 1'));
});

// 34
test('Artifact recovery ignores tampered content_path and regenerates the managed path', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({artifact_type:'analysis_report',title:'Path Guard',task_id:'task_path_001',source_ids:['conv_test_001'],source_attribution:[],content:'Safe path',format:'markdown'});
  const revPath = `99_System/artifact-revisions/${saved.artifact_id}/v0001.json`;
  const record = JSON.parse(await adapter.read(revPath)); record.content_path = '../../outside.md';
  adapter.files.set(revPath, JSON.stringify(record)); adapter.files.delete(saved.content_path);
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  assert.equal(await adapter.exists('../../outside.md'), false);
  assert.equal(await adapter.exists(saved.content_path), true);
});

// 35
test('attachment metadata is persisted separately and returned in materials', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveAttachmentMetadata('att_test_001', {conversation_id:'conv_test_001',message_id:'msg_user_001',filename:'diagram.png',mime_type:'image/png',size_bytes:1234,source_url:'https://example.test/diagram.png'});
  assert.equal(saved.status,'metadata_saved_binary_upload_deferred');
  const materials = await services.getConversationMaterials({conversation_id:'conv_test_001'});
  assert.equal(materials.attachments.length,1);
  assert.equal(materials.attachments[0].metadata_path,'90_Assets/conv_test_001/att_test_001.metadata.json');
});
// 36
test('capture status includes content hash without returning message text', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const status = await services.getCaptureStatus({conversation_id:'conv_test_001'});
  assert.ok(status.content_hash.startsWith('sha256:'));
  assert.equal(Object.prototype.hasOwnProperty.call(status,'messages'),false);
});
// 37
test('Artifact reads bound the returned content length', async () => {
  const { services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({artifact_type:'thinking_dossier',title:'Bounded',task_id:'task_bound_001',source_ids:['conv_test_001'],source_attribution:[],content:'x'.repeat(5000),format:'markdown'});
  const artifact = await services.getArtifact({artifact_id:saved.artifact_id,max_chars:1000});
  assert.equal(artifact.content.length,1000); assert.equal(artifact.content_truncated,true);
});

// 38
test('full plugin lifecycle initializes Vault, registers REST/MCP and unregisters on unload', async () => {
  const Module = require('node:module'); const original = Module._load;
  let apiUnregisters = 0; const routes = new Map(); const tools = [];
  const api = { apiVersion:3, addPublicRoute(path) { const r={}; routes.set(path,r); for (const m of ['get','post','put']) r[m]=(fn)=>{r[m+'Handler']=fn;return r;}; return r; }, addMcpTool(def){tools.push(def);}, addOpenApiDescription(){}, unregister(){apiUnregisters++;} };
  class FakePlugin { constructor(app,manifest){this.app=app;this.manifest=manifest;this.data=null;this.events=[];this.tabs=[];} async loadData(){return this.data;} async saveData(v){this.data=v;} addSettingTab(v){this.tabs.push(v);} registerEvent(v){this.events.push(v);} }
  class FakeSettingTab { constructor(app,plugin){this.app=app;this.plugin=plugin;this.containerEl={innerHTML:''};} }
  class FakeNotice {}
  const adapter = new FakeAdapter();
  const app = { vault:{adapter}, workspace:{on(name,cb){return {name,cb};}}, plugins:{plugins:{'obsidian-local-rest-api':{getPublicApi:()=>api}}} };
  Module._load = function(request,parent,isMain){ if(request==='obsidian') return {Plugin:FakePlugin,PluginSettingTab:FakeSettingTab,Notice:FakeNotice}; return original.call(this,request,parent,isMain); };
  try {
    delete require.cache[require.resolve('../dist/main.js')];
    const PluginClass = require('../dist/main.js').default;
    const plugin = new PluginClass(app,{id:'thought-hub-bridge',name:'Thought Hub Bridge',version:'1.0.0',minAppVersion:'1.5.0'});
    await plugin.onload();
    assert.equal(plugin.settings.hostState,'ready');
    assert.equal(tools.length,8);
    assert.ok(routes.has('/thought-hub/v1/health/'));
    assert.equal(await adapter.exists('00_Inbox/Conversations'),true);
    plugin.onunload(); assert.equal(apiUnregisters,1);
  } finally { Module._load = original; }
});
// 39
test('plugin registers when Local REST API loads after Bridge', async () => {
  const Module = require('node:module'); const original = Module._load;
  let loadedCallback; let registrations = 0;
  const api = { apiVersion:3, addPublicRoute(){registrations++;return {get(){return this;},post(){return this;},put(){return this;}};}, addMcpTool(){}, addOpenApiDescription(){}, unregister(){} };
  class FakePlugin { constructor(app,manifest){this.app=app;this.manifest=manifest;this.data=null;} async loadData(){return null;} async saveData(v){this.data=v;} addSettingTab(){} registerEvent(){} }
  class FakeSettingTab { constructor(app,plugin){this.containerEl={innerHTML:''};} }
  const adapter = new FakeAdapter(); const app={vault:{adapter},workspace:{on(n,cb){loadedCallback=cb;return {n};}},plugins:{plugins:{}}};
  Module._load=function(request,parent,isMain){if(request==='obsidian')return {Plugin:FakePlugin,PluginSettingTab:FakeSettingTab,Notice:class{}};return original.call(this,request,parent,isMain);};
  try {
    delete require.cache[require.resolve('../dist/main.js')];
    const PluginClass=require('../dist/main.js').default; const plugin=new PluginClass(app,{id:'thought-hub-bridge'});
    await plugin.onload(); assert.equal(plugin.settings.hostState,'waiting_for_local_rest_api'); assert.equal(registrations,0);
    app.plugins.plugins['obsidian-local-rest-api']={getPublicApi:()=>api}; loadedCallback();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(registrations,5); assert.equal(plugin.settings.hostState,'ready');
    plugin.onunload();
  } finally {Module._load=original;}
});

// 40
test('Artifact Markdown frontmatter can reconstruct a missing immutable sidecar', async () => {
  const { adapter, services } = fixture(); await services.initialize(); await services.finalizeCapture(sampleConversation());
  const saved = await services.saveArtifact({artifact_type:'thinking_dossier',title:'Frontmatter Recovery',task_id:'task_frontmatter_001',source_ids:['conv_test_001'],source_attribution:[{source_id:'conv_test_001',attribution:'user_confirmed'}],content:'Recovered from the Markdown projection.',format:'markdown',tags:['recovery']});
  const record = JSON.parse(await adapter.read(saved.revision_path));
  await adapter.write(record.content_path, services.renderArtifact(record));
  adapter.files.delete(saved.revision_path);
  const restarted = new ThoughtHubServices(new VaultStore(adapter)); await restarted.initialize();
  const artifact = await restarted.getArtifact({artifact_id:saved.artifact_id});
  assert.equal(artifact.title,'Frontmatter Recovery');
  assert.equal(artifact.content,'Recovered from the Markdown projection.');
  assert.equal(artifact.source_ids[0],'conv_test_001');
  assert.equal(await adapter.exists(saved.revision_path),true);
});

test('knowledge artifacts keep complete version history without numbered projections on save, link, or restart', async () => {
  const { adapter, services } = fixture();
  await services.initialize();
  await services.finalizeCapture(sampleConversation());
  for (const artifactType of ['thinking_dossier', 'knowledge_item', 'knowledge_context']) {
    for (const format of ['markdown', 'json']) {
      const content = JSON.stringify({value: '完整档案'.repeat(15000)});
      const saved = await services.saveArtifact({artifact_type:artifactType,title:'测试档案',task_id:'task_projection_002',source_ids:['conv_test_001'],source_attribution:[],content,format});
      assert.equal(saved.projection_status, 'disabled');
      const record = JSON.parse(await adapter.read(saved.revision_path));
      assert.equal(await adapter.exists(record.content_path), false);
      const linked = await services.linkArtifactSources({artifact_id:saved.artifact_id,source_ids:['conv_test_001'],source_attribution:[]});
      assert.equal(linked.projection_status, 'disabled');
      assert.equal(JSON.parse(await adapter.read(linked.revision_path)).content, content);
      assert.equal(await adapter.exists(record.content_path), false);
      const restarted = new ThoughtHubServices(new VaultStore(adapter));
      await restarted.initialize();
      assert.equal(await adapter.exists(record.content_path), false);
      const result = await restarted.getArtifact({artifact_id:saved.artifact_id,version:1,max_chars:200000});
      assert.equal(result.content, content);
      assert.equal(result.revision_path, saved.revision_path);
      assert.equal(result.content_path, null);
      const search = await restarted.searchKnowledge({artifact_type:artifactType,query:'测试档案'});
      const hit = search.items.find(item => item.artifact_id === saved.artifact_id);
      assert.equal(hit.revision_path, linked.revision_path);
      assert.equal(hit.content_path, null);
    }
  }
});

// 41
test('public API Extension route parses raw application/json request stream before validation', async () => {
  const { services } = fixture(); await services.initialize();
  const routes = new Map();
  const api = { addPublicRoute(path) { const r={}; routes.set(path,r); for (const m of ['get','post','put']) r[m]=(fn)=>{r[m+'Handler']=fn;return r;}; return r; } };
  const token = await createCaptureToken();
  const settings = { captureTokenHash:token.hash, tokenCreatedAt:new Date().toISOString(), allowedOrigins:[], maxPayloadMb:10, hostState:'ready' };
  registerRoutes(api, services, () => settings, require('../manifest.json').version);
  const { EventEmitter } = require('node:events');
  const req = new EventEmitter();
  req.method = 'POST'; req.headers = { authorization:`Bearer ${token.token}`, 'content-type':'application/json; charset=utf-8', 'content-length':'2048' }; req.ip='127.0.0.1';
  const res = { code:200, body:null, status(n){this.code=n;return this;}, json(v){this.body=v;} };
  const pending = routes.get('/thought-hub/v1/captures/finalize/').postHandler(req,res);
  setTimeout(() => { req.emit('data', Buffer.from(JSON.stringify(sampleConversation()))); req.emit('end'); }, 10);
  await pending;
  assert.equal(res.code,200);
  assert.equal(res.body.ok,true);
  assert.equal(res.body.data.revision,1);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; process.stdout.write(`PASS ${name}\n`); }
    catch (error) { process.stderr.write(`FAIL ${name}\n${error.stack || error}\n`); process.exitCode = 1; }
  }
  process.stdout.write(`\n${passed}/${tests.length} tests passed.\n`);
  if (passed !== tests.length) process.exitCode = 1;
})();
