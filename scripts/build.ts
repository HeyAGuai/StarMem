import { mkdir, copyFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
await mkdir(join(root, "dist/ui"), { recursive: true });
const result = await Bun.build({
  entrypoints: [join(root, "src/ui/main.tsx")], outdir: join(root, "dist/ui"), target: "browser",
  minify: true, naming: "[name].[ext]", external: ["/assets/*"], define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  console.error("StarMem UI build failed");
  process.exit(1);
}
await copyFile(join(root, "src/ui/index.html"), join(root, "dist/ui/index.html"));
await copyFile(join(root, "src/ui/brand.png"), join(root, "dist/ui/brand.png"));
await copyFile(join(root, "src/ui/fonts/wix-madefor-text.ttf"), join(root, "dist/ui/wix-madefor-text.ttf"));
await copyFile(join(root, "src/ui/fonts/OFL.txt"), join(root, "dist/ui/font-license.txt"));
await copyFile(join(root, "docs/USER_GUIDE.md"), join(root, "dist/ui/user-guide.md"));
await copyFile(join(root, "docs/USER_GUIDE.en.md"), join(root, "dist/ui/user-guide.en.md"));
console.log("StarMem UI built.");
