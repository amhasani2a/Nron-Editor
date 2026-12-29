const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const esbuild = require("esbuild");

esbuild.buildSync({
  stdin: {
    contents: [
      "import DOMPurify from 'dompurify';",
      "import * as fflate from 'fflate';",
      "import Virastar from 'virastar';",
      "import nspell from 'nspell';",
      "import * as updater from '@tauri-apps/plugin-updater';",
      "import * as fs from '@tauri-apps/plugin-fs';",
      "import * as dialog from '@tauri-apps/plugin-dialog';",
      "window.DOMPurify = DOMPurify;",
      "window.NronZip = fflate;",
      "window.NronVirastar = Virastar;",
      "window.NronSpellEngine = nspell;",
      "window.NronUpdate = updater;",
      "window.NronNative = { fs, dialog };",
    ].join(" "),
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  format: "iife",
  target: ["chrome100", "safari15"],
  outfile: "src/js/vendor.js",
  legalComments: "eof",
});

// Build gzip-compressed offline Persian Hunspell dictionary from dictionary-fa.
const dictPkgDir = path.join(process.cwd(), "node_modules", "dictionary-fa");
const dictOutDir = path.join(process.cwd(), "src", "assets", "dict");
const licOutDir = path.join(process.cwd(), "src", "assets", "licenses");
if (fs.existsSync(dictPkgDir)) {
  fs.mkdirSync(dictOutDir, { recursive: true });
  fs.mkdirSync(licOutDir, { recursive: true });
  for (const [srcName, dstName] of [
    ["index.aff", "fa.aff.gz"],
    ["index.dic", "fa.dic.gz"],
  ]) {
    const raw = fs.readFileSync(path.join(dictPkgDir, srcName));
    fs.writeFileSync(
      path.join(dictOutDir, dstName),
      zlib.gzipSync(raw, { level: 9 }),
    );
  }
  const licFile = path.join(dictPkgDir, "license");
  if (fs.existsSync(licFile)) {
    fs.copyFileSync(
      licFile,
      path.join(licOutDir, "dictionary-fa-Apache-2.0.txt"),
    );
  }
}
