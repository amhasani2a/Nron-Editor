/* Reproducible post-init settings; no workstation paths or signing keys. */
const fs = require("node:fs");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(pkg.version || "0.2.0"));
const versionCode = match
  ? Number(match[1]) * 1000000 + Number(match[2]) * 1000 + Number(match[3])
  : 2000;

const path = "src-tauri/gen/android/gradle.properties";
let text = fs.readFileSync(path, "utf8");
const settings = {
  "org.gradle.jvmargs":
    "-Xmx768m -XX:MaxMetaspaceSize=768m -XX:ActiveProcessorCount=2 -Dfile.encoding=UTF-8",
  "org.gradle.workers.max": "1",
  "org.gradle.daemon": "false",
  "org.gradle.parallel": "false",
  "kotlin.compiler.execution.strategy": "in-process",
};
for (const [key, value] of Object.entries(settings)) {
  const re = new RegExp("^" + key.replace(/\./g, "\\.") + "=.*$", "m");
  text = re.test(text)
    ? text.replace(re, key + "=" + value)
    : text + "\n" + key + "=" + value;
}
fs.writeFileSync(path, text + "\n");
console.log(
  `Android: bounded Gradle memory, pinned applicationId com.nron.editor, versionCode=${versionCode}, versionName=${pkg.version}.`,
);

// Keep the fix reproducible after `tauri android init` on CI and other machines.
fs.copyFileSync(
  "native/android/MainActivity.kt",
  "src-tauri/gen/android/app/src/main/java/com/nron/editor/MainActivity.kt",
);
const manifest = "src-tauri/gen/android/app/src/main/AndroidManifest.xml";
let xml = fs.readFileSync(manifest, "utf8");
if (!xml.includes("android:windowSoftInputMode="))
  xml = xml.replace(
    'android:launchMode="singleTask"',
    'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"',
  );
fs.writeFileSync(manifest, xml);

const appGradle = "src-tauri/gen/android/app/build.gradle.kts";
let gradle = fs
  .readFileSync(appGradle, "utf8")
  .replace(/compileSdk = \d+/, "compileSdk = 36")
  .replace(/targetSdk = \d+/, "targetSdk = 36")
  .replace(/applicationId = "[^"]+"/, 'applicationId = "com.nron.editor"');

if (/versionCode\s*=/.test(gradle)) {
  gradle = gradle.replace(/versionCode\s*=\s*[^\n]+/, `versionCode = ${versionCode}`);
} else {
  gradle = gradle.replace(
    'applicationId = "com.nron.editor"',
    `applicationId = "com.nron.editor"\n        versionCode = ${versionCode}`,
  );
}
if (/versionName\s*=/.test(gradle)) {
  gradle = gradle.replace(
    /versionName\s*=\s*[^\n]+/,
    `versionName = "${pkg.version}"`,
  );
} else {
  gradle = gradle.replace(
    `versionCode = ${versionCode}`,
    `versionCode = ${versionCode}\n        versionName = "${pkg.version}"`,
  );
}
fs.writeFileSync(appGradle, gradle);
