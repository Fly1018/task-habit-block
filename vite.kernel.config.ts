import {resolve} from "node:path";
import {defineConfig} from "vite";

// 内核插件脚本：打包为单文件 IIFE 输出 dist/kernel.js，
// 由思源内核加载（siyuan.agent / siyuan.rpc / siyuan.server.private）。
export default defineConfig({
    publicDir: false,
    build: {
        outDir: "dist",
        emptyOutDir: false,
        minify: true,
        sourcemap: false,
        target: "es2017",
        lib: {
            name: "TaskHabitKernel",
            entry: resolve(import.meta.dirname, "src/kernel/index.ts"),
            fileName: () => "kernel.js",
            formats: ["iife"],
        },
        rollupOptions: {
            output: {
                entryFileNames: "kernel.js",
            },
        },
    },
});