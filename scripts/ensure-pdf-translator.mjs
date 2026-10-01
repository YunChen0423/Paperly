import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = process.cwd();
const python = join(root, ".venv-pdf2zh", "bin", "python");

// Local development uses the explicit setup script. Render's native Node
// runtime does not run that script, so prepare the shared PDF layout runtime
// during its build. Docker images already create the venv before npm build.
if (process.env.RENDER !== "true" || existsSync(python)) process.exit(0);

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log("Preparing Paperly PDF translation runtime for Render...");
run("python3", ["-m", "venv", ".venv-pdf2zh"]);
run(python, [
  "-m", "pip", "install", "--disable-pip-version-check",
  "numpy>=2.0.2",
  "pdf2zh==1.9.11",
  "argostranslate",
  "tencentcloud-sdk-python-tmt==3.0.1257",
]);
run(python, [
  "-c",
  "from importlib.metadata import version; version('argostranslate'); version('pdf2zh')",
]);
