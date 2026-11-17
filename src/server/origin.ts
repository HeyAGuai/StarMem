export function publicOrigin(requestUrl: string) {
  const configured = process.env.STARMEM_PUBLIC_URL;
  return new URL(configured || requestUrl).origin;
}

export function publicPath() {
  return new URL(process.env.STARMEM_PUBLIC_URL || "http://localhost").pathname.replace(/\/?$/, "/");
}
