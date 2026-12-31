import {existsSync, readFileSync} from "node:fs";
import {resolve} from "node:path";
import {defineConfig} from "vite";
import {viteStaticCopy} from "vite-plugin-static-copy";

const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, "plugin.json"), "utf8")) as {
    icon?: string;
    preview?: string;
};
const images = [
    ["icon", "icon.png"],
    ["preview", "preview.png"],
].flatMap(([field, fallback]) => {
    const fileName = manifest[field as "icon" | "preview"] || (existsSync(resolve(import.meta.dirname, fallback)) ? fallback : "");
    return fileName && existsSync(resolve(import.meta.dirname, fileName)) ? [{src: `./${fileName}`, dest: "./"}] : [];
});

export default defineConfig({
    plugins: [
        viteStaticCopy({
            targets: [
                ...images,
                {src: "./plugin.json", dest: "./"},
                {src: "./README*.md", dest: "./"},
                {src: "./LICENSE", dest: "./"},
            ],
        }),
    ],
    build: {
        outDir: "dist",
        emptyOutDir: true,
        minify: true,
        sourcemap: false,
        lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            fileName: () => "index.js",
            cssFileName: "index",
            formats: ["cjs"],
        },
        rollupOptions: {
            external: ["siyuan"],
            output: {
                entryFileNames: "[name].js",
                assetFileNames: (assetInfo) => assetInfo.name ?? "asset",
            },
        },
    },
});