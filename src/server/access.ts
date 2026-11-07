import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { authenticate } from "./auth.ts";
import type { Sql } from "./db.ts";
import { AppError } from "../shared/errors.ts";

export function mountAccessEvents(app: Hono, db: Sql) {
  const listeners = new Map<string, Set<() => void>>();
  app.get("/api/events", async c => {
    const user = await authenticate(c, db, true);
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async stream => {
      let finish!: () => void;
      const closed = new Promise<void>(resolve => { finish = resolve; });
      let previous = "";
      let pending = Promise.resolve();
      const send = () => {
        pending = pending.then(async () => {
          if (stream.aborted || stream.closed) return;
          try {
            const current = await authenticate(c, db, true);
            const projects = await db.query("SELECT project_id FROM project_members WHERE user_id=$1 ORDER BY project_id", [current.id]);
            const data = JSON.stringify({ user: current, project_ids: projects.map(row => row.project_id) });
            if (data !== previous) {
              await stream.writeSSE({ event: "access", data });
              previous = data;
            } else await stream.write(": heartbeat\n\n");
          } catch (error) {
            await stream.writeSSE({ event: error instanceof AppError && error.status === 401 ? "access" : "unavailable",
              data: JSON.stringify({ user: null, project_ids: [] }) });
            finish();
          }
        }).catch(() => { finish(); });
      };
      const subscriptions = listeners.get(user.id) || new Set();
      listeners.set(user.id, subscriptions);
      subscriptions.add(send);
      const timer = setInterval(send, 15000);
      stream.onAbort(finish);
      try { send(); await closed; }
      finally {
        clearInterval(timer);
        subscriptions.delete(send);
        if (!subscriptions.size) listeners.delete(user.id);
      }
    });
  });
  return (userId: string) => { for (const send of listeners.get(userId) || []) send(); };
}
