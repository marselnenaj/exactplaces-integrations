#!/usr/bin/env node
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { DEFAULT_BASE_URL, scanRepository } from "../src/scanner.mjs";

const VERSION = "1.0.1";

function printHelp() {
  const help = `exactplaces-migrate v${VERSION}
Scan and migrate Google Maps, Mapbox, and HERE URLs to ExactPlaces drop-in endpoints.

Usage:
  exactplaces-migrate scan [dir] [options]    Preview matches and unified diffs (default, dry-run)
  exactplaces-migrate apply [dir] [options]   Apply URL rewrites in place

Options:
  --dry-run                Preview changes without modifying files (default)
  --apply                  Rewrite matching files in place
  --json                   Output machine-readable JSON report
  --base-url <url>         Override ExactPlaces base URL (default: ${DEFAULT_BASE_URL})
  -h, --help               Show this help message
  -v, --version            Show CLI version

Examples:
  npx @exactplaces/migrate scan .
  npx @exactplaces/migrate scan ./src --json
  npx @exactplaces/migrate apply ./src
`;
  process.stdout.write(help);
}

export function parseArgs(argv) {
  const args = Array.from(argv);
  let command = null;
  let targetDir = ".";
  let apply = false;
  let dryRunExplicit = false;
  let json = false;
  let baseUrl = DEFAULT_BASE_URL;
  let help = false;
  let version = false;

  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "-v" || arg === "--version") {
      version = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--apply") {
      apply = true;
    } else if (arg === "--dry-run") {
      dryRunExplicit = true;
      apply = false;
    } else if (arg === "--base-url") {
      const next = args[++i];
      if (!next) {
        throw new Error("Missing value for --base-url.");
      }
      baseUrl = next;
    } else if (arg.startsWith("--base-url=")) {
      baseUrl = arg.slice("--base-url=".length);
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length > 0) {
    if (positional[0] === "scan" || positional[0] === "apply") {
      command = positional[0];
      targetDir = positional[1] || ".";
      if (positional.length > 2) {
        throw new Error(`Unexpected extra argument: ${positional[2]}`);
      }
    } else {
      command = "scan";
      targetDir = positional[0];
      if (positional.length > 1) {
        throw new Error(`Unexpected extra argument: ${positional[1]}`);
      }
    }
  } else {
    command = "scan";
  }

  if (command === "apply" && !dryRunExplicit) {
    apply = true;
  }

  return { command, targetDir, apply, json, baseUrl, help, version };
}

function formatHumanReport(report) {
  const lines = [];
  lines.push(
    `ExactPlaces Migrate (${report.mode}) — scanned ${report.filesScanned} files, matched ${report.filesMatched} files (${report.totalHits} URL hits)`
  );
  lines.push(
    `Providers: google=${report.byProvider.google}, mapbox=${report.byProvider.mapbox}, here=${report.byProvider.here}`
  );
  if (report.skipped.escapingSymlinks > 0) {
    lines.push(`Safety: skipped ${report.skipped.escapingSymlinks} symlink(s) outside scan root.`);
  }
  lines.push("");

  if (report.files.length === 0) {
    lines.push("No Google Maps, Mapbox, or HERE geocoding/routing URLs found.");
    return `${lines.join("\n")}\n`;
  }

  for (const fileEntry of report.files) {
    const status = fileEntry.applied ? "APPLIED" : "DRY-RUN";
    lines.push(`[${status}] ${fileEntry.file} (${fileEntry.hits.length} hit${fileEntry.hits.length === 1 ? "" : "s"})`);
    if (fileEntry.diff) {
      lines.push(fileEntry.diff);
    }
    lines.push("");
  }

  if (report.mode === "dry-run") {
    lines.push("Run with `exactplaces-migrate apply <dir>` or `--apply` to write these changes.");
  } else {
    lines.push(`Updated ${report.filesUpdated} file(s). Remember to set your ExactPlaces API key (pk_live_* for browser, sk_live_* for server).`);
  }

  return `${lines.join("\n")}\n`;
}

export async function runCli(argv = process.argv.slice(2)) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      printHelp();
      return 0;
    }
    if (opts.version) {
      process.stdout.write(`${VERSION}\n`);
      return 0;
    }

    const report = await scanRepository(opts.targetDir, {
      apply: opts.apply,
      baseUrl: opts.baseUrl
    });

    if (opts.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatHumanReport(report));
    }
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }
}

let isDirectExecution = false;
if (process.argv[1]) {
  try {
    isDirectExecution = import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    isDirectExecution = import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectExecution) {
  runCli().then((code) => {
    process.exitCode = code;
  });
}
