const root = new URL(".", import.meta.url).pathname;
const result = await Bun.build({
  entrypoints: [root + "prototype.tsx"],
  outdir: root,
  naming: "prototype.js",
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!result.success) throw new Error("Prototype build failed");
console.log("Built design/prototype/index.html");
