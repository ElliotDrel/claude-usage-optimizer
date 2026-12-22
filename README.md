# Claude Usage Optimizer

Claude and Codex subscriptions have a 5-hour usage window that starts with your first message. This sends each one a tiny message four times a day, so your windows start when you want them to.

**Example:** you work from 8:00 and hit your limit at 11:00. If your window started at 8:00, you wait until 13:00. If this started it at 5:05, it resets at 10:05, in the middle of your morning.

It is one small script with no dependencies, no server and no growing logs.

## Setup

You need [Node.js](https://nodejs.org) 20 or newer, and the `claude` CLI, the `codex` CLI, or both, up to date and signed in with your subscription. If a send says `failed`, update that CLI first. On Windows, use their native installers, not the npm versions.

```bash
git clone https://github.com/ElliotDrel/claude-usage-optimizer.git
cd claude-usage-optimizer
node send.mjs
```

You should see `claude: ok` and `codex: ok`. If you don't have one of them, it says `not found` and that's fine. The latest result is also saved in `last-run.txt`, so you can check on scheduled runs.

Then schedule it.

### Windows

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

This sends at 05:05, 10:06, 15:07 and 20:08. For a different first time, add `-Start 06:30`. To use only one of them, add `-Only claude` or `-Only codex`.

To remove it:

```powershell
Unregister-ScheduledTask UsageWindowSender
```

### Mac and Linux

Run `crontab -e` and add these lines with your own paths. Cron needs the folders that contain `node`, `claude` and `codex` in `PATH`.

```
PATH=/usr/local/bin:/opt/homebrew/bin:/home/you/.local/bin:/usr/bin:/bin
5 5 * * * node /path/to/claude-usage-optimizer/send.mjs
6 10 * * * node /path/to/claude-usage-optimizer/send.mjs
7 15 * * * node /path/to/claude-usage-optimizer/send.mjs
8 20 * * * node /path/to/claude-usage-optimizer/send.mjs
```

Check `last-run.txt` after the first scheduled run. If it says `claude: failed` on a Mac, cron may not be able to read your saved login. Run `claude setup-token` and add `CLAUDE_CODE_OAUTH_TOKEN=<your token>` above the lines you added.

## Good to know

- **Picking a time:** set the first send about 2 to 3 hours before your busiest stretch, so the window resets partway through it.
- **Your computer has to be on, and on Windows you have to be signed in** (a locked screen is fine). Missed sends are skipped.
- **Why four sends:** a fifth would run past midnight and still hold a window open when the next morning's first send goes out.

## Looking for the old version?

Version 1 was a web app with a dashboard, usage tracking and automatic timing. [It's still here](https://github.com/ElliotDrel/claude-usage-optimizer/tree/fae2f20eb758be52323128d00aa6c21033ffc291), but it isn't maintained.

## License

MIT
