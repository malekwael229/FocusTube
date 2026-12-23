const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Tests cannot click the browser's access prompt, so this copy of a build starts with every site allowed.
function createGrantedBuild(build) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "focustube-granted-"));
  fs.cpSync(build, directory, { recursive: true });
  const manifestPath = path.join(directory, "manifest.json");
  const { optional_host_permissions: hosts, ...manifest } = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, host_permissions: hosts }));
  process.on("exit", () => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

module.exports = { createGrantedBuild };
