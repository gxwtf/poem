import { build } from "esbuild"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// 随 .next 一起快照：部署器切换/回滚 .next 时，worker 的入口也跟着切换。
// 依赖保持 external，由线上 node_modules 提供；只有项目自己的 TypeScript 被捆进来。
await build({
    absWorkingDir: root,
    entryPoints: [path.join(root, "scripts", "vocabulary-worker.ts")],
    outfile: path.join(root, ".next", "vocabulary-worker.cjs"),
    tsconfig: path.join(root, "tsconfig.json"),
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    packages: "external",
    logLevel: "info",
})
