# 广学古诗文发布流程

先将本次改动提交到 GitHub，确认已进入对应仓库的默认分支，再登录生产服务器拉取该提交。发布完成后，核对服务器提交和线上实际内容。

| 发布目标 | GitHub 默认分支 | 第一服务器目录 | 线上入口 |
| --- | --- | --- | --- |
| 广学古诗文应用 | [`gxwtf/poem` 的 `master`](https://github.com/gxwtf/poem/tree/master) | `/home/gxwtf/gxwtf_poem` | [poem.gxwtf.cn](https://poem.gxwtf.cn/) |
| 用户文档和公告 | [`gxwtf/docs` 的 `main`](https://github.com/gxwtf/docs/tree/main) | `/home/gxwtf/gxwtf_docs` | [docs.gxwtf.cn](https://docs.gxwtf.cn/) |

## 1. 先发布到 GitHub

1. 在对应仓库基于最新默认分支准备改动。提交前执行 `git status --short --branch`、`git diff --cached --check` 和 `git diff --cached`，确认暂存区只有本次发布的文件。应用改动在本地运行相应检查。
2. 将提交推到 GitHub。走 Pull Request 时，确认已经合入表中的默认分支。两个仓库都有改动时，分别确认各自的合入结果。
3. 记录准备部署的默认分支完整提交 SHA。以下读取命令可在本机运行，返回的 SHA 用于服务器核对。

   ```bash
   git ls-remote https://github.com/gxwtf/poem.git refs/heads/master
   git ls-remote https://github.com/gxwtf/docs.git refs/heads/main
   ```

## 2. 核对生产检出并拉取

使用已有权限的账号连接第一服务器。应用服务为 `gxpoem.service`，由 Nginx 将流量转发到本机 `1234` 端口。用户文档由 Nginx 直接提供目录中的静态文件。

```bash
ssh -p 6000 gxwtf@39.105.54.184
```

按本次发布目标选择下列一组变量，把 `release` 改成在 GitHub 确认的完整 SHA。命令示例在服务器的 Bash 中运行。

```bash
# 广学古诗文应用
cd /home/gxwtf/gxwtf_poem
branch=master
repo=gxwtf/poem
release='填入应用提交 SHA'
```

```bash
# 用户文档和公告
cd /home/gxwtf/gxwtf_docs
branch=main
repo=gxwtf/docs
release='填入文档提交 SHA'
```

先核对远端、分支和变更范围，记录更新前的 SHA 供核验。

```bash
(
    set -eu
    case "$(git remote get-url origin)" in
        "git@github.com:${repo}.git"|"https://github.com/${repo}.git") ;;
        *) echo 'origin 与发布目标不符' >&2; exit 1 ;;
    esac
    test "$(git branch --show-current)" = "$branch"
    git status --short --branch
    git rev-parse HEAD
    git fetch origin "refs/heads/$branch"
    test "$(git rev-parse FETCH_HEAD)" = "$release"
    git merge-base --is-ancestor HEAD "$release"
    git diff --name-status HEAD "$release"
)
```

有服务器本地改动时，先看 `git status --short` 和相关路径的 `git diff`。与发布范围重叠时，备份原始差异，核对更新前后的内容能否一起保留，再合并并验证。分支分叉时先查明服务器独有的提交。远端 HEAD 已前进时，先在 GitHub 核对新的发布范围。

通过上面的检查后，拉取已确认的 SHA。文档站随后即可验证线上内容。应用按下一节处理。

```bash
(
    set -eu
    git pull --ff-only origin "$release"
    test "$(git rev-parse HEAD)" = "$release"
    git status --short --branch
)
```

## 3. 应用构建与重启

应用代码、前端样式、构建配置或站内显示的 MDX、JSON 有变化时，重新构建并重启 `gxpoem.service`。只修改仓库内面向维护者的说明文件时，核对服务器提交即可。

- 依赖清单、锁文件或依赖安装配置有变化时，先运行 `pnpm install --frozen-lockfile`。
- Prisma schema 有变化时，运行 `pnpm exec prisma generate`，并按该次发布中已评审的数据库变更步骤执行。
- `src/data` 或 `scripts/dictation` 中供数据库镜像使用的数据有变化时，按本次已检查的同步方案运行 `pnpm exec tsx prisma/seed.ts`。该脚本会写入生产数据库，发布前核对同步范围。

构建通过后再重启。使用具备服务重启权限的账号执行，随后检查 systemd 状态。

```bash
(
    set -eu
    cd /home/gxwtf/gxwtf_poem
    pnpm run build
    sudo systemctl restart gxpoem.service
    systemctl is-active gxpoem.service
    journalctl -u gxpoem.service -n 30 --no-pager
)
```

## 4. 线上验收

- 应用在服务器内检查 `curl -fsS http://127.0.0.1:1234/ -o /dev/null`。从本机访问公网首页、受影响的页面或接口，确认关键内容和交互。 [广学古诗文](https://poem.gxwtf.cn/)
- 文档从本机打开改动的页面，检查正文、目录入口和链接。也可以直接请求对应的 `.md` 路径，核对本次新增或修改的文字。 [用户文档站](https://docs.gxwtf.cn/)
- 发布记录写明两个仓库中实际部署的提交、线上验收结果，以及本次实际执行的构建、数据同步或重启步骤。

需要回滚时，在 GitHub 提交回退，确认进入默认分支后沿用上述流程。涉及生产数据库的发布，按该次发布的数据库恢复方案处理。 [广学古诗文开发文档](https://dev.gxwtf.cn/#/poem/architecture)
