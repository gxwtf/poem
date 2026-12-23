/*
 * 把 ~/kevin/token/aliyun-tts.txt 里的阿里云凭据导入 .env.local。
 *
 * 用法：
 *   npm run tts:import
 *   npm run tts:import -- --file /path/to/aliyun-tts.txt
 *   npm run tts:import -- --dry-run
 *
 * 凭据文件格式（KEY=VALUE，一行一个；支持 # 注释）：
 *   ALIYUN_ACCESS_KEY_ID=LTAI...
 *   ALIYUN_ACCESS_KEY_SECRET=...
 *   NLS_APP_KEY=...
 *   NLS_TTS_VOICE=siyue
 *
 * 脚本只写 .env.local（已被 .gitignore 忽略），不会打印 Secret 原文。
 */

import { promises as fs } from "fs";
import os from "os";
import path from "path";

const REQUIRED_KEYS = [
    "ALIYUN_ACCESS_KEY_ID",
    "ALIYUN_ACCESS_KEY_SECRET",
    "NLS_APP_KEY",
] as const;

const OPTIONAL_KEYS = [
    "NLS_TTS_VOICE",
    "NLS_GATEWAY_URL",
] as const;

const ALLOWED_KEYS = new Set<string>([
    ...REQUIRED_KEYS,
    ...OPTIONAL_KEYS,
]);

const DEFAULT_CREDENTIAL_FILE = path.join(os.homedir(), "kevin", "token", "aliyun-tts.txt");
const DEFAULT_ENV_FILE = path.join(process.cwd(), ".env.local");

function getArg(name: string): string | undefined {
    const index = process.argv.indexOf(name);
    if (index < 0) return undefined;
    return process.argv[index + 1];
}

function stripQuotes(value: string): string {
    const trimmed = value.trim();
    if (trimmed.length >= 2) {
        const first = trimmed[0];
        const last = trimmed[trimmed.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
            return trimmed.slice(1, -1);
        }
    }
    return trimmed;
}

function parseCredentialText(text: string): Map<string, string> {
    const values = new Map<string, string>();

    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;

        const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
        const equal = withoutExport.indexOf("=");
        if (equal <= 0) continue;

        const key = withoutExport.slice(0, equal).trim();
        const value = stripQuotes(withoutExport.slice(equal + 1));
        if (!ALLOWED_KEYS.has(key)) {
            console.warn(`[warn] 忽略未知字段：${key}`);
            continue;
        }
        values.set(key, value);
    }

    return values;
}

function validate(values: Map<string, string>): void {
    const missing = REQUIRED_KEYS.filter((key) => !values.get(key));
    if (missing.length > 0) {
        throw new Error(`凭据缺少字段：${missing.join(", ")}`);
    }

    const accessKeyId = values.get("ALIYUN_ACCESS_KEY_ID") ?? "";
    if (!accessKeyId.startsWith("LTAI")) {
        console.warn("[warn] AccessKey ID 通常以 LTAI 开头，请确认没有复制错。");
    }

    const secret = values.get("ALIYUN_ACCESS_KEY_SECRET") ?? "";
    if (secret.length < 16) {
        console.warn("[warn] AccessKey Secret 长度偏短，请确认没有截断。");
    }

    const appKey = values.get("NLS_APP_KEY") ?? "";
    if (/\s/.test(appKey)) {
        console.warn("[warn] NLS AppKey 含空白字符，请确认没有复制到多余空格。");
    }
}

/** 更新 .env.local：保留其他变量和注释，只覆盖 TTS 相关字段。 */
async function updateEnvFile(envPath: string, values: Map<string, string>, dryRun: boolean): Promise<void> {
    const desired = new Map(values);

    let existing = "";
    try {
        existing = await fs.readFile(envPath, "utf8");
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT") throw error;
    }

    const seen = new Set<string>();
    const lines = (existing ? existing.split(/\r?\n/) : []).map((line) => {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (!match) return line;
        const key = match[1];
        if (!desired.has(key)) return line;
        seen.add(key);
        const value = desired.get(key) ?? "";
        return `${key}="${value.replace(/"/g, '\\"')}"`;
    });

    for (const [key, value] of desired) {
        if (!seen.has(key)) {
            lines.push(`${key}="${value.replace(/"/g, '\\"')}"`);
        }
    }

    const next = `${lines.join("\n").replace(/\n+$/, "")}\n`;

    if (dryRun) {
        console.log(`[dry-run] 将写入 ${envPath}`);
        for (const key of desired.keys()) {
            console.log(`  ${key} (len=${(desired.get(key) ?? "").length})`);
        }
        return;
    }

    await fs.mkdir(path.dirname(envPath), { recursive: true });
    const temp = `${envPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, next, { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, envPath);
    console.log(`[ok] 已写入 ${envPath}`);
}

async function main(): Promise<void> {
    const credentialFile = path.resolve(getArg("--file") ?? DEFAULT_CREDENTIAL_FILE);
    const envFile = path.resolve(getArg("--env") ?? DEFAULT_ENV_FILE);
    const dryRun = process.argv.includes("--dry-run");

    let raw: string;
    try {
        raw = await fs.readFile(credentialFile, "utf8");
    } catch {
        console.error(`[fail] 读不到凭据文件：${credentialFile}`);
        console.error("先复制模板并填写：");
        console.error("  cp ~/kevin/token/aliyun-tts.example.txt ~/kevin/token/aliyun-tts.txt");
        process.exitCode = 1;
        return;
    }

    const values = parseCredentialText(raw);
    validate(values);

    if (!values.get("NLS_TTS_VOICE")) values.set("NLS_TTS_VOICE", "siyue");
    if (!values.get("NLS_GATEWAY_URL")) {
        values.set("NLS_GATEWAY_URL", "wss://nls-gateway.cn-shanghai.aliyuncs.com/ws/v1");
    }

    await updateEnvFile(envFile, values, dryRun);

    console.log("[ok] 凭据校验通过（未打印原文）");
    console.log("下一步：");
    console.log("  1. npm run tts:pregenerate -- --title 过秦论  （批量生成音频到 data/tts）");
    console.log("  2. 把生成的数据文件随提交一起发布；网站运行时不读取这些 Key");
}

main().catch((error) => {
    console.error("[fail]", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
