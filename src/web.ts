import type { Hono, MiddlewareHandler } from "hono";
import { join } from "node:path";
import { bodyLimit } from "hono/body-limit";

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Frame-Options", "DENY");
  c.header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  c.header("Cache-Control", "no-store");
  return bodyLimit({ maxSize: 1024 * 1024, onError: ctx => ctx.json({ error: { code: "invalid_input" } }, 413) })(c, next);
};

export function mountUi(app: Hono) {
  const dir = join(import.meta.dir, "../dist/ui");
  app.on("GET", ["/user-guide.md", "/user-guide.en.md"], async c => {
    const name = c.req.path.slice(1);
    const file = Bun.file(join(dir, name));
    if (!await file.exists()) return c.notFound();
    return new Response(file, { headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="StarMem-${name}"`,
    } });
  });
  app.get("/assets/*", async c => {
    const file = c.req.path.replace("/assets/", "");
    if (!/^[\w.-]+\.(?:js|css|png|webp|ico|ttf|txt)$/.test(file)) return c.notFound();
    const asset = Bun.file(join(dir, file));
    if (!await asset.exists()) return c.notFound();
    return new Response(asset);
  });
  app.get("/", async c => {
    const file = Bun.file(join(dir, "index.html"));
    return await file.exists() ? new Response(file, { headers: { "Content-Type": "text/html; charset=utf-8" } }) : c.text("Run: bun run build", 503);
  });
}
