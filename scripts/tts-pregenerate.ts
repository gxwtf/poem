/*
 * 批量 TTS 脚本（唯一使用阿里云 TTS API Key 的地方）。
 *
 * 产品上线前由维护者手动对每一篇运行一次，把整篇音频与逐字时间写入
 * data/tts/<version>/<title>.{wav,json}（数据目录，不是缓存目录）。
 * 网站运行时只读取这些文件，不会调用 TTS，也不需要 API Key。
 *
 * 用法：
 *   npm run tts:pregenerate -- --title 过秦论
 *   npm run tts:pregenerate -- --version senior --dry-run
 *   npm run tts:pregenerate -- --version senior --limit 20
 *   npm run tts:pregenerate -- --yes
 *   npm run tts:pregenerate -- --title 过秦论 --force
 *
 * 默认跳过已生成且正文/拼音未变化的篇目；--force 强制重新生成。
 * 阿里云模式下既没有 --title 也没有 --limit 时，需要显式加 --yes 才会处理全部篇目。
 */

import { promises as fs } from "fs";
import path from "path";
import { hasAliyunConfig } from "../src/lib/tts/aliyun";
import { generateArticleAsset, inspectArticleAsset } from "../src/lib/tts/generate";
import { getTtsDataRoot } from "../src/lib/tts/store";
import { loadProjectEnv } from "./tts-env";

function getArg(name: string): string | undefined {
    const index = process.argv.indexOf(name);
    if (index < 0) return undefined;
    return process.argv[index + 1];
}

async function main(): Promise<void> {
    const env = loadProjectEnv();
    console.log(`[info] 环境文件：${env.files.length > 0 ? env.files.map((file) => path.relative(process.cwd(), file)).join(", ") : "未发现"}`);

    const versionArg = getArg("--version");
    if (versionArg !== undefined && versionArg !== "junior" && versionArg !== "senior") {
        console.error("[fail] --version 只能是 junior 或 senior");
        process.exitCode = 1;
        return;
    }
    const versions: ("junior" | "senior")[] = versionArg === "junior" || versionArg === "senior"
        ? [versionArg]
        : ["junior", "senior"];
    const onlyTitle = getArg("--title");
    const limit = Number(getArg("--limit") ?? 0);
    const dryRun = process.argv.includes("--dry-run");
    const force = process.argv.includes("--force");
    const yes = process.argv.includes("--yes");

    if (!dryRun && !hasAliyunConfig()) {
        console.error("[fail] 缺少阿里云 TTS 凭据：请在 .env.local 配置 ALIYUN_ACCESS_KEY_ID、ALIYUN_ACCESS_KEY_SECRET、NLS_APP_KEY（仅批量脚本需要）。");
        process.exitCode = 1;
        return;
    }
    if (!dryRun && !onlyTitle && !(limit > 0) && !yes) {
        console.warn("将处理全部篇目并调用阿里云 TTS（可能产生费用）。");
        console.warn("请加 --title 过秦论、--limit N，或显式加 --yes 确认。");
        process.exitCode = 1;
        return;
    }

    console.log(`[info] 数据目录：${getTtsDataRoot()}`);

    let done = 0;
    let generated = 0;
    let skipped = 0;
    let failed = 0;
    let matched = 0;

    for (const version of versions) {
        const dir = path.join(process.cwd(), "src", "data", "poem", version);
        let entries;
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            console.warn(`[skip] ${version}: 目录不存在`);
            continue;
        }

        entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            if (onlyTitle && entry.name !== onlyTitle) continue;

            const previewFile = path.join(dir, entry.name, "preview.json");
            try {
                await fs.access(previewFile);
            } catch {
                continue;
            }
            matched += 1;

            if (dryRun) {
                try {
                    const info = await inspectArticleAsset({ version, title: entry.name });
                    console.log(`[dry-run] ${version}/${entry.name} ${info.state}（${info.textLength} 字，voice=${info.voice}）`);
                } catch (error) {
                    failed += 1;
                    const message = error instanceof Error ? error.message : String(error);
                    console.error(`[dry-run] ${version}/${entry.name} failed: ${message}`);
                }
                done += 1;
                if (limit > 0 && done >= limit) {
                    finish(done, generated, skipped, failed, matched);
                    return;
                }
                continue;
            }

            const started = Date.now();
            try {
                const result = await generateArticleAsset({ version, title: entry.name, force });
                const elapsed = ((Date.now() - started) / 1000).toFixed(1);
                if (result.generated) {
                    generated += 1;
                    console.log(`[${version}] ${entry.name} generated ${elapsed}s`);
                } else {
                    skipped += 1;
                    console.log(`[${version}] ${entry.name} skipped（音频已是最新）`);
                }
            } catch (error) {
                failed += 1;
                const message = error instanceof Error ? error.message : String(error);
                console.error(`[${version}] ${entry.name} failed: ${message}`);
            }
            done += 1;
            if (limit > 0 && done >= limit) {
                finish(done, generated, skipped, failed, matched);
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 300));
        }
    }

    finish(done, generated, skipped, failed, matched);
}

function printSummary(done: number, generated: number, skipped: number, failed: number): void {
    console.log(`done: ${done}, generated: ${generated}, skipped: ${skipped}, failed: ${failed}`);
}

function finish(done: number, generated: number, skipped: number, failed: number, matched: number): void {
    printSummary(done, generated, skipped, failed);
    if (matched === 0) {
        console.error("[fail] 未找到任何匹配的篇目，请检查 --version / --title 或篇目目录是否存在 preview.json");
    }
    process.exitCode = failed > 0 || matched === 0 ? 1 : 0;
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
