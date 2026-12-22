// Asks Claude and Codex one tiny question each, which starts their 5-hour usage windows.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const PROMPT = "Reply with only: ok";
// Skip personal add-ons and settings: loading them can take over a minute.
const COMMANDS = {
  claude: ["-p", PROMPT, "--model", "haiku", "--no-session-persistence", "--safe-mode"],
  codex: ["exec", "-c", "model_reasoning_effort=low", "--sandbox", "read-only", "--skip-git-repo-check",
    "--ephemeral", "--ignore-user-config", PROMPT],
};

// An API key would bill the API instead of using the subscription.
const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;

function send(name) {
  return new Promise((resolve) => {
    // Run in the temp folder so no project instructions get loaded.
    const child = spawn(name, COMMANDS[name], { cwd: tmpdir(), env, stdio: "ignore", timeout: 120_000 });
    child.on("error", (err) => resolve(err.code === "ENOENT" ? "not found" : err.message));
    child.on("exit", (code) => resolve(code === 0 ? "ok" : `failed (${code ?? "timed out"})`));
  });
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(COMMANDS);
const unknown = names.find((name) => !Object.hasOwn(COMMANDS, name));
if (unknown) {
  console.error(`Unknown name "${unknown}". Use: node send.mjs [claude] [codex]`);
  process.exit(2);
}

const results = await Promise.all(names.map(send));
const summary = names.map((name, i) => `${name}: ${results[i]}`).join("\n");
console.log(summary);
// Overwritten every run, so it never grows.
writeFileSync(new URL("last-run.txt", import.meta.url), `${new Date().toLocaleString()}\n${summary}\n`);
// A CLI you don't have is fine, as long as one send worked and none failed.
// Exit explicitly: on some Node versions a missing CLI's timeout keeps the script running.
process.exit(results.includes("ok") && results.every((r) => r === "ok" || r === "not found") ? 0 : 1);
