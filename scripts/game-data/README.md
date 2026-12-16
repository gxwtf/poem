# 小游戏数据来源

- `example-cards.json`、`example-poly.json`：从曹馨宁老师设计的《文言知识小游戏》示例（`gushi.html`）中提取的字词卡与一词多义数据，已获得作者授权用于本站补充数据。
- 本站自有数据来自 `src/data/poem/**/notes.mdx`、`full.json` 与 `knowledge.mdx`。
- 运行 `node scripts/generate-games.mjs` 生成 `src/data/games/cards.json`（词卡）与 `src/data/games/poly.json`（一词多义选择题）。
- 一词多义题库经人工审校（见 `poly-audit.md`），成语归属修正写在 `example-poly-overrides.json`；另删除了 2 条语境错误的原句（已、止），并把“劳”的合并义项拆成“慰劳”“使……劳累”两项。
