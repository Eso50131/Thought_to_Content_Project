import test from "node:test";
import assert from "node:assert/strict";
import { updateAnnotationRecord, retractAnnotationRecord, toP1Annotation } from "../src/core.js";

const sample = () => ({
  annotation_id: "ann_test",
  conversation_id: "conv_test",
  message_id: "msg_test",
  annotation_type: "note",
  selected_text: "A marked sentence",
  note: "old note",
  tags: ["old"],
  created_at: "2026-11-23T10:00:00.000Z",
  updated_at: "2026-11-23T10:00:00.000Z",
  status: "active",
  local_sync: { state: "synced", hubRevision: 2, payloadHash: "sha256:old" }
});

test("edit updates note, follow-up/type and tags while preserving anchor identity", () => {
  const original = sample();
  const updated = updateAnnotationRecord(original, {
    annotationType: "follow_up",
    note: "  新的追问内容  ",
    tags: ["核心观点", " 待展开 ", "核心观点", ""]
  }, "2026-11-23T11:00:00.000Z");
  assert.equal(updated.annotation_type, "follow_up");
  assert.equal(updated.note, "  新的追问内容  ");
  assert.deepEqual(updated.tags, ["核心观点", "待展开"]);
  assert.equal(updated.annotation_id, original.annotation_id);
  assert.equal(updated.message_id, original.message_id);
  assert.equal(updated.selected_text, original.selected_text);
  assert.equal(updated.created_at, original.created_at);
  assert.equal(updated.updated_at, "2026-11-23T11:00:00.000Z");
  assert.equal(updated.local_sync.state, "pending");
  assert.equal(updated.local_sync.hubRevision, 2);
  assert.equal(updated.local_sync.payloadHash, "sha256:old");
});

test("edit validates type and tag payload", () => {
  assert.throws(() => updateAnnotationRecord(sample(), { annotationType: "unknown" }), /不支持的标记类型/);
  assert.throws(() => updateAnnotationRecord(sample(), { tags: "not-an-array" }), /标签必须是数组/);
});

test("retract is a soft delete that preserves the annotation and marks it pending", () => {
  const original = sample();
  const retracted = retractAnnotationRecord(original, "2026-11-23T12:00:00.000Z");
  assert.equal(retracted.status, "retracted");
  assert.equal(retracted.annotation_id, original.annotation_id);
  assert.equal(retracted.selected_text, original.selected_text);
  assert.equal(retracted.note, original.note);
  assert.equal(retracted.updated_at, "2026-11-23T12:00:00.000Z");
  assert.equal(retracted.local_sync.state, "pending");
});

test("retracted annotation cannot be edited and repeated retract is idempotent", () => {
  const retracted = retractAnnotationRecord(sample());
  assert.throws(() => updateAnnotationRecord(retracted, { note: "new" }), /已经取消/);
  assert.equal(retractAnnotationRecord(retracted), retracted);
});

test("P1 payload keeps retracted status and excludes local-only sync metadata", () => {
  const retracted = retractAnnotationRecord(sample());
  const payload = toP1Annotation(retracted);
  assert.equal(payload.status, "retracted");
  assert.equal(payload.annotation_id, "ann_test");
  assert.equal("local_sync" in payload, false);
});
