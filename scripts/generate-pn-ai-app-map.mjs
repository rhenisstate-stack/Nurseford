#!/usr/bin/env node
/**
 * Generates the PN AI app map from the real Next.js app directory.
 *
 * PN AI uses this map to understand what pages/features actually exist in
 * PubNurse. It is regenerated automatically before `next dev` / `next build`
 * (see package.json `predev` / `prebuild`), so it stays in sync with the app
 * instead of relying on hand-written route lists.
 */
import {
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const appDir = join(root, "src", "app");
const outDir = join(root, "src", "lib", "ai", "generated");
const outFile = join(outDir, "app-map.json");

const HUMANIZE = (segment) =>
  segment
    .replace(/\[\.{0,3}([^\]]+)\]/g, "$1")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase())
    .trim();

function toRoutePath(dir) {
  const rel = relative(appDir, dir).split(sep).join("/");
  let route = `/${rel}`;
  // Remove route groups, e.g. /(web) /(livexams)
  route = route.replace(/\/\([^)]+\)/g, "");
  // Dynamic segments -> readable placeholders
  route = route
    .replace(/\[\.\.\.([^\]]+)\]/g, ":$1*")
    .replace(/\[([^\]]+)\]/g, ":$1");
  route = route.replace(/\/+/g, "/");
  if (route.length > 1) route = route.replace(/\/$/, "");
  return route || "/";
}

function extractMetadata(source) {
  const title =
    source.match(/title:\s*[`'"]([^`'"]+)[`'"]/)?.[1] ??
    source.match(/title:\s*\{\s*default:\s*[`'"]([^`'"]+)[`'"]/)?.[1] ??
    "";
  const description =
    source.match(/description:\s*[`'"]([^`'"]+)[`'"]/)?.[1] ?? "";
  const redirectTo = source.match(/redirect\(\s*[`'"]([^`'"]+)[`'"]/)?.[1] ?? "";
  return { title, description, redirectTo };
}

function collectPages(dir, routes, seen) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "_next") continue;
    const full = join(dir, name);
    const stat = statSync(full);

    if (stat.isDirectory()) {
      collectPages(full, routes, seen);
      continue;
    }

    if (name !== "page.tsx" && name !== "page.ts" && name !== "page.jsx") {
      continue;
    }

    const path = toRoutePath(dir);
    if (path === "/api" || path.startsWith("/api/")) continue;
    if (seen.has(path)) continue;

    const source = readFileSync(full, "utf8");
    const meta = extractMetadata(source);
    const segments = path.split("/").filter(Boolean);
    const group = segments[0] || "root";
    const fallbackTitle = segments.length
      ? HUMANIZE(segments[segments.length - 1])
      : "Home";

    seen.add(path);
    routes.push({
      path,
      title: meta.title || fallbackTitle,
      description: meta.description || "",
      group,
      redirectTo: meta.redirectTo || undefined,
    });
  }
}

function collectDashboards() {
  const dashboardsDir = join(appDir, "dashboards");
  try {
    return readdirSync(dashboardsDir)
      .filter((name) => statSync(join(dashboardsDir, name)).isDirectory())
      .filter((name) => !name.startsWith("(") && !name.startsWith("_"))
      .sort();
  } catch {
    return [];
  }
}

function collectExamPrograms() {
  const file = join(
    root,
    "src",
    "lib",
    "constants",
    "dashboards",
    "examOptions.ts"
  );
  try {
    const source = readFileSync(file, "utf8");
    const out = [];
    const re = /\{\s*value:\s*["']([^"']+)["'],\s*label:\s*["']([^"']+)["']/g;
    let match;
    while ((match = re.exec(source))) {
      out.push({ value: match[1], label: match[2] });
    }
    return out;
  } catch {
    return [];
  }
}

const routes = [];
collectPages(appDir, routes, new Set());
routes.sort((a, b) => a.path.localeCompare(b.path));

const payload = {
  generatedAt: new Date().toISOString(),
  routeCount: routes.length,
  dashboards: collectDashboards(),
  examPrograms: collectExamPrograms(),
  routes,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

console.log(
  `[PN AI] Generated app map: ${routes.length} routes -> ${relative(
    root,
    outFile
  )}`
);
