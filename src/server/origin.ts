export function publicOrigin(requestUrl: string) {
  const configured = process.env.STARMEM_PUBLIC_URL;
  return new URL(configured || requestUrl).origin;
}
