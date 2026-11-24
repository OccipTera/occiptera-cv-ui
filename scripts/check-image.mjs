// The web image build files agree with the code they package (plan 10):
// the container ends as the unprivileged user 101 and takes the API address at start.
// Run with: node scripts/check-image.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`check-image: ${message}`);
  process.exit(1);
}

const dockerfile = readFileSync(join(root, "Dockerfile"), "utf-8");
const users = [...dockerfile.matchAll(/^USER (\S+)$/gm)].map((m) => m[1]);
if (users.length === 0 || users.at(-1) !== "101") {
  fail("the Dockerfile must end as USER 101 (an unprivileged user)");
}

const script = readFileSync(join(root, "docker", "40-write-config.sh"), "utf-8");
if (!script.includes("API_BASE_URL")) {
  fail("docker/40-write-config.sh must take the API address from API_BASE_URL");
}
if (!script.includes("https://")) {
  fail("docker/40-write-config.sh must accept an https:// API address");
}

console.log("check-image: the web image runs unprivileged and takes the API address at start");
