import { expect, test } from "bun:test";
import { appUrl } from "../src/ui/api.ts";

test("browser requests retain the mount path, query and origin", () => {
  for (const base of ["https://starmem.example.com/starmem/", "https://203.0.113.10/starmem/", "http://127.0.0.1:37720/"]) {
    const root = new URL(base);
    expect(appUrl("/api/projects?limit=20&q=hello%20world", `${base}#projects`))
      .toBe(`${root.origin}${root.pathname}api/projects?limit=20&q=hello%20world`);
    expect(appUrl("/api/events", base)).toBe(`${base}api/events`);
  }
});
