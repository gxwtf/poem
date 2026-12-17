# 小游戏数据来源

- `example-cards.json`、`example-poly.json`、`example-puzzles.json`：从曹馨宁老师设计的《文言知识小游戏》示例（`gushi.html`）中提取的字词卡、一词多义与填字数据，已获得作者授权用于本站补充数据。
- 本站自有数据来自 `src/data/poem/**/notes.mdx`、`full.json` 与 `knowledge.mdx`。
- 运行 `node scripts/generate-games.mjs` 生成 `src/data/games/cards.json`（词卡）、`poly.json`（一词多义选择题）与 `puzzles.json`（诗文填字题库）。
- 诗文填字题库从本站各篇 `full.json` 的原文按标点切出 4–9 字、只含常用汉字的句子/分句；另合入示例中未收录的少量句子及 17 条“易错字”标注。
- 一词多义题库经人工审校（见 `poly-audit.md`），成语归属修正写在 `example-poly-overrides.json`；另删除了 2 条语境错误的原句（已、止），并把“劳”的合并义项拆成“慰劳”“使……劳累”两项。
