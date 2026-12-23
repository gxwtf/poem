# 广学古诗文（Guangxue Poem）

## 项目简介

广学古诗文是一个专注于为中学生提供系统化古诗文学习解决方案的平台，通过现代化的技术手段，让传统文化焕发新的生机。

## 技术栈

- **前端**：React + Next.js (App Router)
- **语言**：TypeScript
- **数据库**：PostgreSQL
- **UI 组件**：shadcn/ui

## 项目结构

采用 Next.js App Router 模式，按功能模块组织代码，确保项目结构清晰可维护。

## 平台特色

- 精选古诗文内容
- 智能学习路径
- 互动式学习体验
- 个性化学习推荐

## 朗读模式（TTS）

背诵弹层里的「朗读模式」播放上线前预生成的本地音频（`data/tts/<version>/<title>.wav` 与 `.json`）和字级时间戳，按区间切片播放并逐字揭开文字。支持全文/按段/正文点选、进度拖动、倍速。

- 运行时只读取本地数据，不调用 TTS、不需要 API Key；未预生成音频的篇目会提示「本篇暂无音频」。
- 上线前由维护者手动运行批量脚本生成：`npm run tts:pregenerate -- --title 过秦论`（全量用 `--yes`），产物写入 `data/tts/`。该目录已加入 `.gitignore`，不随代码提交；发布时需单独同步到服务器（见 `DEPLOY.md`）。
- 阿里云 `ALIYUN_ACCESS_KEY_ID`、`ALIYUN_ACCESS_KEY_SECRET`、`NLS_APP_KEY` 仅批量脚本使用，放在本地 `.env.local`；可用 `npm run tts:import` 从凭据文件导入。
- 批量生成、数据目录、成本与限制：[docs/朗读模式.md](docs/朗读模式.md)

## 开源信息

- **开源协议**：MIT
- **代码仓库**：https://github.com/gxwtf/poem
- **贡献指南**：欢迎提交 Issue 和 Pull Request，共同完善平台功能。

## 数据维护

- **数据更新流程**：通过 scripts/poem-content 目录中的脚本实现
- **原始数据**：json 格式的原始数据存储在 scripts/poem-content 文件夹中
- **数据处理**：使用 ori2full.mjs 脚本将原始数据更新至 src/data 目录中的 full.json
- **完整更新**：运行 ./run.sh 脚本执行多个数据处理步骤，实现前端渲染数据的完整更新
- **小游戏题库**：`scripts/generate-games.mjs` 从 `src/data/poem/**/full.json` 与 `scripts/game-data` 生成 `src/data/games/cards.json`、`poly.json`、`puzzles.json`、`gridgame.json` 和 `strands.json`，运行 `pnpm run generate:games`
- **古诗连词**：采用 `strands.json` 与 `strands-mixed.json`；每篇有独立入口，支持单篇练习、连闯挑战与「全部范围 / 默写真题 / 九宫格」三种混合模式。规则、数据口径和验证方式见 [docs/strands.md](docs/strands.md)；跑 `pnpm run test:strands` 校验题库和棋盘逻辑

## 文言字词积累

登录用户有默认积累本和自定义积累本，可逐条记录字词、释义和例句；每行独立选择是否公开。公开页 `/vocabulary` 按字词拼音排序并支持字词、释义筛选，同一字词的相同释义只展示一张卡片。自动例句只从课内诗文和经过核定的古籍语料中选取，模型回忆的候选也必须回到可信原文核验。维护、评测和 worker 运行方式见[开发文档 · 文言字词积累](https://dev.gxwtf.cn/#/poem/vocabulary)。

## 文档与发布

- [广学古诗文用户文档](https://docs.gxwtf.cn/#/poem/)
- [GitHub 提交与服务器发布流程](DEPLOY.md)

## 备案信息

- **网站名称**：广学古诗文
- **备案号**：京ICP备2025107534号-1
- **运营主体**：广学社技术组
- **联系方式**：gxwtf@foxmail.com
