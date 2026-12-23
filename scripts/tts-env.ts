/*
 * 给 tsx 脚本加载 Next 的环境变量。
 *
 * Next 运行时会自动加载 .env / .env.local / .env.development；
 * 批量 TTS 脚本不经过 Next，所以必须显式加载一次，才能读到
 * .env.local 里仅批量脚本使用的阿里云 Key。
 */

import { loadEnvConfig } from "@next/env";

export type LoadedEnv = {
    files: string[];
};

export function loadProjectEnv(): LoadedEnv {
    const result = loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
        info: () => {},
        error: () => {},
    });

    return {
        files: result.loadedEnvFiles.map((file) => file.path),
    };
}
