import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type { Config } from "./config";
import { insertSendLog, type SendLogRow } from "./db";
import { postDiscordNotification } from "./notifier";

// D-02: Questions ported verbatim from git history (claude_message_send_with_CC_CLI.py)
const QUESTIONS = [
  "What is the best method to incorporate with a database in Python? (Answer in 1 sentence.)",
  "What are 3 key principles for writing clean code? (Answer in 1 sentence.)",
  "How should I structure error handling in Python? (Answer in 1 sentence.)",
  "What are best practices for API design? (Answer in 1 sentence.)",
  "How do you implement proper logging? (Answer in 1 sentence.)",
  "What are secure coding practices? (Answer in 1 sentence.)",
  "How should I organize a Python project? (Answer in 1 sentence.)",
  "What are testing best practices? (Answer in 1 sentence.)",
  "How do you optimize database queries? (Answer in 1 sentence.)",
  "What design patterns should I know? (Answer in 1 sentence.)",
];

function pickQuestion(): string {
  const index = Math.floor(Math.random() * QUESTIONS.length);
  return QUESTIONS[index];
}

interface SendOptions {
  timeoutMs?: number;
  scheduledFor?: string | null;
  isAnchor?: number;
}

type Provider = SendLogRow["provider"];

function buildCommand(
  provider: Provider,
  question: string
): { args: string[]; env: NodeJS.ProcessEnv } {
  if (provider === "codex") {
    return {
      args: [
        "exec",
        "-m", process.env.CODEX_MODEL?.trim() || "gpt-5.6-luna",
        "-c", "model_reasoning_effort=low",
        "--sandbox", "read-only",
        "--skip-git-repo-check",
        "--ephemeral",
        question,
      ],
      env: process.env,
    };
  }
  // claude CLI requires a writable HOME to store its config; service user has HOME=/nonexistent
  const claudeHome = path.join(os.tmpdir(), "claude-home");
  return {
    args: ["-p", question, "--model", "haiku"],
    env: { ...process.env, HOME: claudeHome },
  };
}

/**
 * send — fire one question at Claude and, when CODEX_SENDS=true, one at Codex.
 * Each writes its own send_log row. Resolves with the Claude row without
 * waiting for Codex: the scheduler marks a slot done only after this resolves,
 * so a slow Codex run would make the next tick send the same slot again.
 */
export async function send(config: Config, opts?: SendOptions): Promise<SendLogRow> {
  if (config.codexSends) {
    void sendTo("codex", config, opts).catch((err: unknown) =>
      console.error("[sender] codex:", err)
    );
  }
  return sendTo("claude", config, opts);
}

function sendTo(
  provider: Provider,
  config: Config,
  opts?: SendOptions
): Promise<SendLogRow> {
  // Claude must time out before the next 60s scheduler tick, or a hung send goes
  // out twice. Codex is not awaited, so it can take longer.
  const timeoutMs = opts?.timeoutMs ?? (provider === "codex" ? 120_000 : 45_000);
  const scheduledFor = opts?.scheduledFor ?? null;
  const isAnchor = opts?.isAnchor ?? 0;
  const startTime = Date.now();
  const question = pickQuestion();

  return new Promise((resolve) => {
    // D-06: spawn from os.tmpdir() to prevent loading project CLAUDE.md (Pitfall 1)
    const cwd = os.tmpdir();

    // T-03-04: Always use array form — never shell: true (prevents injection)
    const { args, env } = buildCommand(provider, question);
    const child = spawn(provider, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });

    let stdout = "";
    let stderr = "";
    // Pitfall 2: finished flag guards against timeout race condition
    let finished = false;

    child.stdout?.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr?.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    // Enforce configurable timeout (D-04)
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
    }, timeoutMs);

    child.on("error", (err: Error) => {
      clearTimeout(timer);
      if (finished) return;
      finished = true;

      const duration = Date.now() - startTime;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[sender] ${provider}:`, msg);

      const row = insertSendLog(config, {
        fired_at: new Date().toISOString(),
        scheduled_for: scheduledFor,
        is_anchor: isAnchor,
        status: "error",
        duration_ms: duration,
        question,
        response_excerpt: null,
        error_message: msg,
        provider,
      });

      // Fire webhook notification on send failure (NOTIFY-01, D-05)
      void postDiscordNotification(
        "Send Failure",
        `${provider} send scheduled for ${scheduledFor || "manual trigger"} failed with status 'error': ${msg}`,
        new Date()
      );

      resolve(row);
    });

    child.on(
      "exit",
      (code: number | null, signal: NodeJS.Signals | null) => {
        clearTimeout(timer);
        if (finished) return;
        finished = true;

        const duration = Date.now() - startTime;
        let status: string;
        let responseExcerpt: string | null = null;
        let errorMessage: string | null = null;

        if (signal === "SIGTERM" || duration >= timeoutMs) {
          status = "timeout";
          errorMessage = `Timeout after ${timeoutMs}ms`;
        } else if (code === 0) {
          status = "ok";
          // T-03-06: cap response excerpt at 500 chars to avoid memory exhaustion
          responseExcerpt = stdout.slice(0, 500) || null;
        } else {
          status = "error";
          // Keep the tail: codex prints its banner and prompt to stderr first, and
          // Discord rejects alerts over 4096 characters.
          errorMessage = stderr.slice(-1000) || `Exit code ${code}`;
        }

        const row = insertSendLog(config, {
          fired_at: new Date().toISOString(),
          scheduled_for: scheduledFor,
          is_anchor: isAnchor,
          status,
          duration_ms: duration,
          question,
          response_excerpt: responseExcerpt,
          error_message: errorMessage,
          provider,
        });

        // Fire webhook notification on send failure (NOTIFY-01, D-05)
        if (status !== "ok") {
          void postDiscordNotification(
            "Send Failure",
            `${provider} send scheduled for ${scheduledFor || "manual trigger"} failed with status '${status}': ${errorMessage || "unknown error"}`,
            new Date()
          );
        }

        resolve(row);
      }
    );
  });
}

export { QUESTIONS };
