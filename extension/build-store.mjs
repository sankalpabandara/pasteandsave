// Packages the extension for the web stores, into store/ at the repository
// root (not committed):
//
//   pasteandsave-chrome-store-<version>.zip   for the Chrome Web Store
//   pasteandsave-firefox-<version>.zip        for addons.mozilla.org
//
// Both copies are the same extension as the one on pasteandsave.com, YouTube
// included. They differ only in which manifest sits at the top: manifest.json
// for Chrome, manifest-firefox.json for Firefox. The Chrome Web Store does not
// welcome extensions that save YouTube videos, so the listing text (the
// manifest name and description) never names YouTube; the capability is there,
// it just is not advertised. See docs/extension-store-listing.md.
//
//   node extension/build-store.mjs

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { extensionFiles, repoRoot, writePackage } from "./zip.mjs";

function json(obj) {
  return Buffer.from(JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function main() {
  const files = extensionFiles();
  const text = (name) => files.find((f) => f.name === name).data.toString("utf8");
  const chromeManifest = JSON.parse(text("manifest.json"));
  const firefoxManifest = JSON.parse(text("manifest-firefox.json"));
  if (chromeManifest.version !== firefoxManifest.version) {
    throw new Error(`manifest versions differ: ${chromeManifest.version} and ${firefoxManifest.version}`);
  }
  const version = chromeManifest.version;
  const outDir = path.join(repoRoot, "store");
  // Each store wants its own manifest at the top, and nothing for the other.
  const shared = files.filter((f) => !f.name.startsWith("manifest") && f.name !== "README.md");

  const chrome = [...shared, { name: "manifest.json", data: json(chromeManifest) }].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  writePackage(chrome, path.join(outDir, `pasteandsave-chrome-store-${version}.zip`));

  const firefox = [...shared, { name: "manifest.json", data: json(firefoxManifest) }].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  writePackage(firefox, path.join(outDir, `pasteandsave-firefox-${version}.zip`));
  fs.writeFileSync(path.join(outDir, "README.txt"), "Built by extension/build-store.mjs. Upload these to the stores; do not commit.\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
