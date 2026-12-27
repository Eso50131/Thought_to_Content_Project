# Source attribution reference

P1 accepts `source_attribution` as an array of objects. Each item must reference a `source_id` included in `source_ids`. The P1 service explicitly checks external references: an `external:` source ID must have `source_type: external` or `attribution: external`. P1 does not enforce a fixed origin enum or require claim fields; this Skill Pack adds a stricter project convention.

## Dimensions

`attribution` (origin): `user_original`, `assistant_proposed`, `jointly_derived`, `external`.

`user_stance`: `confirmed`, `rejected`, `unclear`, `not_expressed`.

Never collapse the two dimensions. An assistant-originated claim that the user agreed with remains `assistant_proposed` with `user_stance=confirmed`.

## Recommended entry

```json
{
  "source_id": "conv_...",
  "claim_id": "claim_01",
  "claim": "Claim text",
  "attribution": "jointly_derived",
  "user_stance": "confirmed",
  "evidence_message_ids": ["msg_..."],
  "annotation_ids": ["ann_..."],
  "description": "Why this source supports the claim"
}
```

For external sources, use `source_id: external:<stable-id>` and `source_type: external` or `attribution: external`. Add URL/title/date metadata where available. Do not invent source IDs or citations.

P1 limits: `source_ids` <=100; `source_attribution` <=200. Ensure every `source_id` has at least one attribution record. Every attribution `source_id` must belong to `source_ids`.
