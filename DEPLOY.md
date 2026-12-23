# 广学古诗文部署指南

广学古诗文的生产部署遵循 [广学统一部署器](https://github.com/gxwtf/deploy/blob/main/docs/MAINTAINERS.md)。**生产构建、切换、重启、冒烟和代码回滚一律通过 `gxdeploy`，不要在项目目录直接 `pnpm build`，也不要手工 `systemctl restart` 生产服务，不要用 `sudo gxdeploy`。** 日常构建可以用 `gxdeploy build gxpoem`，它不会改线上。

| 项 | 值 |
| --- | --- |
| 应用目录 | `/home/gxwtf/gxwtf_poem` |
| 代码仓库 | [`gxwtf/poem`](https://github.com/gxwtf/poem)，默认分支 `master` |
| 站点 | [poem.gxwtf.cn](https://poem.gxwtf.cn/) |
| 统一项目名 | `gxpoem` |
| 服务 | `gxpoem.service`（Web）+ `gxpoem-vocab-worker.service`（字词后台任务） |
| 项目清单 | `gxpoem.service,gxpoem-vocab-worker.service` 在 `gxdeploy` 的 `deploy/projects.conf` 第三列 |

`gxdeploy` 是 `~/gxdeploy/scripts/project.sh` 的软链，在服务器上以 `gxwtf` 用户运行。它从当前项目目录构建，因此服务器工作区就是发布内容来源。

## 0. 首次启用字词 worker

这是安装系统服务的一次性准备，不是日常发布步骤。先确认服务器 `.env` 已有 `AI_BASE_URL`、`AI_API_KEY`、`AI_VOCAB_MODEL`，且文件权限只允许服务账号读取；这些值不能写进 `NEXT_PUBLIC_`、systemd 单元或命令历史。

在服务器上安装仓库里的单元并设为开机启动：

```bash
cd /home/gxwtf/gxwtf_poem
sudo install -m 644 deploy/gxpoem-vocab-worker.service /etc/systemd/system/gxpoem-vocab-worker.service
sudo systemctl daemon-reload
sudo systemctl enable gxpoem-vocab-worker.service
```

单元运行的是 `.next/vocabulary-worker.cjs`，不是项目目录源码；这个文件由 `pnpm build` 在 Next 构建之后自动生成，并包含在 `gxdeploy` 的 `.next` 快照中。单元带 `ConditionPathExists`：回滚到尚无该文件的旧快照时，systemd 会跳过启动 worker，不会拖垮主站。第一次正常部署后 worker 由部署器启动，不需要手工 start。只有部署仓库的 `projects.conf` 已登记 `gxpoem.service,gxpoem-vocab-worker.service` 后，后续部署和回滚才会同时管理这两个服务。

`gxdeploy` 会在开始部署或回滚前确认清单里的附加服务 unit 已安装；没有安装时会中止，不会切到一半再报错。部署仓库列出多个服务时，配套的 `deploy.sh` 必须已经支持附加服务（同一次 deploy 仓库提交提供）。

## 1. 每次发布前的检查

先完成数据库更新（见下一节），再部署新代码。`gxdeploy` 的快照里的 `db.dump` 是迁移发生后的状态，**不能代替迁移前备份**；迁移必须保持向后兼容，因为 `rollback` 只回代码、不回数据库。

```bash
cd /home/gxwtf/gxwtf_poem
git status --short --branch
git pull --ff-only origin master
git status --short
```

部署器会 rsync 服务器工作区，未提交改动也会上线；工作区必须干净。代码、依赖要有序推进：

- 依赖清单或锁文件变化时，先在项目目录运行 `pnpm install --frozen-lockfile`。部署器不安装依赖。
- Prisma schema 变化后，在项目目录运行 `pnpm exec prisma generate`，后续数据库命令和源码脚本才会使用新客户端。部署器构建时也会在隔离副本中生成。
- 运行 `gxdeploy log | tail -3`，确认最近 30 分钟没人部署。部署器没有锁，不要并行部署。
- 确认本次 `gxdeploy` 仓库版本已支持附加服务，并且 `projects.conf` 中 `gxpoem` 那一行登记了两个服务。

只有文档改动且不涉及站内页面、API、构建配置或数据库时，核对提交即可，不必部署。

## 2. 数据库更新流程（先于 gxdeploy）

先判断本次改动：只有 Prisma schema 变化才需要结构迁移；诗文 seed、字词语料导入属于结构迁移之后的数据同步。生产库和目标必须确认清楚，开发库、测试库和生产库不能混用。

### 2.1 先备份

```bash
cd /home/gxwtf/gxwtf_poem
backup="/home/gxwtf/backups/gxwtf_poem_$(date +%Y%m%d_%H%M%S).dump"
pg_dump --format=custom --file="$backup" gxwtf_poem
pg_restore --list "$backup" >/dev/null
```

连接参数按服务器已有 PostgreSQL 配置提供，不要把密码写进脚本或提交到仓库。更新涉及写锁，安排在维护窗口；恢复备份会丢失备份后的写入。

### 2.2 核对历史与真实结构

```bash
pnpm exec prisma migrate status
psql gxwtf_poem -c 'SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at;'
```

仓库过去没有跟踪所有旧迁移文件，可能出现库里有记录、本地目录没有对应文件的情况。**历史不一致时不要用 `migrate dev`、`migrate reset`、`db push` 去修，也不要直接运行 `migrate deploy` 猜哪些已应用。**

- 完整、健康的 Prisma 基线：走正常的 `pnpm exec prisma migrate deploy`。
- 基线不一致：按下面步骤执行本次已评审的增量 SQL。只允许新增对象或已评审的回填，不能包含未确认的删表、改旧列。

### 2.3 本次字词功能的两份增量迁移

`20261220000000_vocabulary` 建词条、义项组、公开卡片、任务和引文表；`20261220010000_vocabulary_quote_context` 增加课内逐句注释/译文和核验索引。必须按顺序执行，不能跳过第一份。

```bash
psql -v ON_ERROR_STOP=1 -1 --dbname gxwtf_poem \
  -f prisma/migrations/20261220000000_vocabulary/migration.sql
psql -v ON_ERROR_STOP=1 -1 --dbname gxwtf_poem \
  -f prisma/migrations/20261220010000_vocabulary_quote_context/migration.sql
```

`ON_ERROR_STOP` 和 `-1` 保证每份迁移要么完整成功，要么整份回滚。第一份会尝试创建 `pg_trgm` 扩展；账号没权限时先解决权限，不要删掉语句后假装迁移完整。**只有 SQL 成功后**才登记：

```bash
pnpm exec prisma migrate resolve --applied 20261220000000_vocabulary
pnpm exec prisma migrate resolve --applied 20261220010000_vocabulary_quote_context
```

登记前失败时不要插入 `_prisma_migrations`。重复执行已成功的 SQL 会因对象已存在而失败，这是正常的重复执行保护。

### 2.4 同步内容数据

结构成功后运行：

```bash
pnpm run vocab:corpus
```

它把课内诗文句和受控古籍快照幂等写入 `vocabulary_quotes`，不改用户积累本，也不启动服务。诗文或语料文件改变后也要重跑。其它内容按发布范围使用 `pnpm exec tsx prisma/seed.ts`，不要顺带执行未评审的 seed。

### 2.5 验证

```bash
psql gxwtf_poem -Atc "SELECT to_regclass('public.vocabulary_public_cards'), to_regclass('public.vocabulary_jobs');"
psql gxwtf_poem -Atc "SELECT migration_name, finished_at IS NOT NULL FROM _prisma_migrations WHERE migration_name IN ('20261220000000_vocabulary', '20261220010000_vocabulary_quote_context') ORDER BY migration_name;"
```

第一条应返回两个表名，第二条应有两条已完成记录。再确认 `vocabulary_quotes` 有语料。页面因为暂时没有公开词条而显示空状态是正常的；表不存在导致的 500 不是空状态。

## 3. 用统一部署器发布

```bash
gxdeploy build gxpoem     # 可选：先在隔离副本验证构建，不改线上
gxdeploy deploy gxpoem
```

部署器会：在 `~/.build-gxpoem` 生成 Prisma Client 并执行 `pnpm build`（项目构建脚本还会把 worker 打成 `.next/vocabulary-worker.cjs`）→ 建 `.next` 和 `db.dump` 快照 → 切 `.next` → 停止旧 worker → 重启 `gxpoem.service` 和 `gxpoem-vocab-worker.service` → 冒烟 → 写部署日志。命令末尾应该看到 `部署成功：...`。

部署器只管理主服务和附加服务，不执行本项目的数据库迁移，也不安装依赖。数据库按第 2 节先行，依赖按第 1 节先行。

部署后检查：

```bash
gxdeploy log | tail -3
gxdeploy smoke gxpoem
systemctl is-active gxpoem.service gxpoem-vocab-worker.service
journalctl -u gxpoem-vocab-worker.service -n 80 --no-pager
```

业务上再确认 `/vocabulary` 可达、`/api/vocabulary/config` 返回 `aiEnabled: true`、匿名写接口返回 401、公开页面能看到公开词条。线上验证不要留下公开测试内容。自动选句是否完成看 `vocabulary_jobs` 的状态和 `lastError`；自动选句依赖 worker，公开浏览和手动例句不依赖。

### 朗读模式 TTS 数据（手动同步）

朗读模式的预生成音频位于 `data/tts/<学段>/<篇名>.{wav,json}`，该目录已加入 `.gitignore`，不随代码提交，也不会被 `git pull` 或 `gxdeploy` 自动带上。代码更新后需单独同步；服务器运行时只读取这些本地文件，不需要阿里云 Key。

```bash
rsync -av -e 'ssh -p 6000' data/tts/ gxwtf@39.105.54.184:/home/gxwtf/gxwtf_poem/data/tts/
```

同步后再执行 `gxdeploy deploy gxpoem`（或在已切换代码的快照上重启服务）。新增篇目、篇名变更或拼音改动后，先用 `npm run tts:pregenerate` 重新生成对应音频；线上可在「背诵 → 朗读模式」中确认能直接播放且无合成请求。

### 代码回滚

```bash
gxdeploy rollback gxpoem
```

它恢复上一份 `.next` 快照（包含那一版的 worker bundle）并重启主服务和 worker，数据库**不会**回滚。旧快照没有 `.next/vocabulary-worker.cjs` 时，worker 的 `ConditionPathExists` 使其跳过启动，主站仍可回滚。若部署器提示依赖与产物不一致，按提示核对上一版 `package.json` 和锁文件，回退依赖并重新安装后通过 `gxdeploy` 重新部署，不要直接运行 `pnpm build` 或手工重启生产服务。

数据库迁移失败且在事务内回滚时，修正原因后重试同一份 SQL；不恢复备份来撤销一条已回滚的语句。只有迁移破坏了旧数据，才在维护窗口从第 2.1 节备份恢复。

## 4. 本机开发库

本机只更新 `gxwtf_poem` 开发库时，按第 2 节的检查、备份、单事务 SQL、登记、`vocab:corpus` 和验证执行，**不安装或启动 systemd worker**。已有开发库迁移历史不一致，不要直接 `migrate deploy`。本机运行 `pnpm dev` 时，schema 或依赖更新后要重启开发进程，只刷新浏览器不会加载新的 Prisma Client。

## 5. 交付记录

部署和线上验收完成后，更新 `../dev/poem/vocabulary.md`、架构文档和本指南中的实际结果、限制和待办。不记录密钥。未能实际执行的步骤要明确标记为待办，不能写成已完成。
