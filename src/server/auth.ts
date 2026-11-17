import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Sql } from "./db.ts";
import { AppError } from "../shared/errors.ts";
import { publicOrigin, publicPath } from "./origin.ts";

export interface Identity {
  id: string; team_id: string; name: string; email: string; role: "admin" | "member"; locale: string;
  device_id?: string; device_created_at?: number;
}
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const opaqueToken = () => randomBytes(32).toString("base64url");

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password: string, encoded: string) {
  const [salt, key] = encoded.split(":");
  const actual = scryptSync(password, salt || "invalid", 64);
  const expected = key && /^[a-f0-9]{128}$/.test(key) ? Buffer.from(key, "hex") : Buffer.alloc(64);
  return timingSafeEqual(actual, expected);
}

export async function authenticate(c: Context, db: Sql, browserOnly = false): Promise<Identity> {
  const auth = c.req.header("Authorization");
  const fields = "u.id,u.team_id,u.name,u.email,u.role,u.locale";
  if (!browserOnly && auth?.startsWith("Bearer ")) {
    const [user] = await db.query<Identity>(`SELECT ${fields},d.id AS device_id,d.created_at AS device_created_at
      FROM devices d JOIN users u ON u.id=d.user_id WHERE d.key_hash=$1 AND d.revoked_at IS NULL AND NOT u.disabled AND u.deleted_at IS NULL`, [hash(auth.slice(7))]);
    if (!user) throw new AppError("unauthorized", 401);
    return user;
  }
  const session = getCookie(c, "sm_session");
  if (!session) throw new AppError("unauthorized", 401);
  const [user] = await db.query<Identity>(`SELECT ${fields} FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=$1 AND s.expires_at>$2 AND NOT u.disabled AND u.deleted_at IS NULL`, [hash(session), Date.now()]);
  if (!user) throw new AppError("unauthorized", 401);
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("Origin") !== publicOrigin(c.req.url)) throw new AppError("invalid_origin", 403);
  return user;
}

export async function createSession(c: Context, db: Sql, userId: string) {
  const token = opaqueToken();
  await db.query("DELETE FROM sessions WHERE expires_at<$1", [Date.now()]);
  await db.query("INSERT INTO sessions VALUES ($1,$2,$3)", [hash(token), userId, Date.now() + 7 * 86400000]);
  setCookie(c, "sm_session", token, {
    httpOnly: true, secure: publicOrigin(c.req.url).startsWith("https:"), sameSite: "Strict", path: publicPath(), maxAge: 7 * 86400,
  });
}

export async function logout(c: Context, db: Sql) {
  const token = getCookie(c, "sm_session");
  if (token) await db.query("DELETE FROM sessions WHERE token_hash=$1", [hash(token)]);
  deleteCookie(c, "sm_session", { path: publicPath() });
}

export async function requireProject(db: Sql, user: Identity, id: string, admin = false) {
  const [project] = await db.query(`SELECT p.*,pm.role AS member_role,pm.joined_at
    FROM projects p JOIN project_members pm ON pm.project_id=p.id
    WHERE p.id=$1 AND pm.user_id=$2 AND p.team_id=$3`, [id, user.id, user.team_id]);
  if (!project || (admin && project.member_role !== "admin")) throw new AppError("forbidden", 403);
  return project;
}

export function requireAdmin(user: Identity) {
  if (user.role !== "admin" || user.device_id) throw new AppError("forbidden", 403);
}
