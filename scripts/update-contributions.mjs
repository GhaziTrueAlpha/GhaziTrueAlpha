#!/usr/bin/env node
/**
 * update-contributions.mjs
 *
 * Builds `profile/contributions.svg` — a live open-source contribution card
 * for the GitHub profile README. Data comes from the GitHub Search and Users
 * REST APIs (pull requests authored by the profile owner, public orgs).
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/update-contributions.mjs
 *
 * When GITHUB_TOKEN is not set, the script falls back to `gh auth token`
 * so it can also be run locally.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USERNAME = process.env.PROFILE_USERNAME || 'GhaziTrueAlpha';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = path.join(ROOT, 'profile', 'contributions.svg');
const API = 'https://api.github.com';
const RECENT_LIMIT = 5;

function resolveToken() {
  // PROFILE_TOKEN is an optional repository secret with read access to private
  // repositories. Without it, the workflow's GITHUB_TOKEN only sees public PRs
  // (plus PRs in this repository).
  const explicit = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
  if (explicit) return explicit.trim();
  try {
    return execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

const TOKEN = resolveToken();

async function getJson(url) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': `${USERNAME}-profile-contributions`,
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    throw new Error(`GitHub API ${res.status} for ${url}: ${body}`);
  }
  return res.json();
}

async function searchPulls(query) {
  const items = [];
  let total = 0;

  for (let page = 1; page <= 10; page += 1) {
    const url =
      `${API}/search/issues?q=${encodeURIComponent(query)}` +
      `&per_page=100&page=${page}&sort=updated&order=desc`;
    const data = await getJson(url);
    total = data.total_count;
    items.push(...data.items);
    if (data.items.length < 100 || items.length >= Math.min(total, 1000)) break;
  }

  return { total, items };
}

function repoOf(item) {
  const match = /repos\/([^/]+)\/([^/]+)$/.exec(item.repository_url || '');
  return match ? `${match[1]}/${match[2]}` : '';
}

function ascii(value) {
  return String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function truncate(value, max) {
  const clean = ascii(value);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3).trimEnd()}...`;
}

function xml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtDate(value) {
  return value ? String(value).slice(0, 10) : '';
}

function renderSvg({ merged, open, orgs, repos, recentMerged }) {
  const W = 900;
  const PAD = 28;
  const ROW_H = 27;
  const rows = Math.max(recentMerged.length, 1);
  const footerRuleY = 212 + rows * ROW_H + 4;
  const footerTextY = footerRuleY + 21;
  const H = footerTextY + 22;
  const updated = new Date().toISOString().slice(0, 10);

  const font =
    "'Segoe UI', -apple-system, BlinkMacSystemFont, Ubuntu, 'Helvetica Neue', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

  const stats = [
    { value: merged.total, label: 'Merged PRs' },
    { value: open.total, label: 'Open PRs' },
    { value: repos, label: 'Repositories' },
    { value: orgs.length, label: 'Organizations' },
  ];

  const out = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="contrib-title contrib-desc">`,
  );
  out.push(`<title id="contrib-title">Open Source Contributions - ${xml(USERNAME)}</title>`);
  out.push(
    `<desc id="contrib-desc">${xml(USERNAME)} has authored ${merged.total} public merged pull requests and ${open.total} public open pull requests across ${repos} repositories.</desc>`,
  );
  out.push(`<defs>
    <linearGradient id="contrib-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0D1117"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
  </defs>`);
  out.push(
    `<rect width="${W}" height="${H}" rx="14" fill="url(#contrib-bg)" stroke="#30363D" stroke-width="1"/>`,
  );

  // Header
  out.push(
    `<text x="${PAD}" y="42" font-family="${font}" font-size="21" font-weight="700" fill="#79C0FF">Open Source Contributions</text>`,
  );
  out.push(
    `<text x="${W - PAD}" y="41" text-anchor="end" font-family="${font}" font-size="12" fill="#8B949E">updated ${updated}</text>`,
  );
  out.push(
    `<text x="${PAD}" y="64" font-family="${font}" font-size="12.5" fill="#8B949E">github.com/${xml(USERNAME)} | public pull requests authored across open-source projects</text>`,
  );
  out.push(
    `<line x1="${PAD}" y1="80" x2="${W - PAD}" y2="80" stroke="#21262D" stroke-width="1"/>`,
  );

  // Stat boxes
  const gap = 12;
  const boxW = (W - PAD * 2 - gap * (stats.length - 1)) / stats.length;
  stats.forEach((stat, index) => {
    const x = PAD + index * (boxW + gap);
    out.push(
      `<rect x="${x.toFixed(1)}" y="96" width="${boxW.toFixed(1)}" height="68" rx="10" fill="#161B22" stroke="#30363D" stroke-width="1"/>`,
    );
    out.push(
      `<text x="${(x + boxW / 2).toFixed(1)}" y="132" text-anchor="middle" font-family="${font}" font-size="28" font-weight="700" fill="#F0F6FC">${xml(stat.value)}</text>`,
    );
    out.push(
      `<text x="${(x + boxW / 2).toFixed(1)}" y="152" text-anchor="middle" font-family="${font}" font-size="11.5" letter-spacing="0.3" fill="#8B949E">${xml(stat.label)}</text>`,
    );
  });

  // Recently merged
  out.push(
    `<text x="${PAD}" y="190" font-family="${font}" font-size="11" font-weight="700" letter-spacing="1.2" fill="#8B949E">RECENTLY MERGED</text>`,
  );

  let y = 212;
  if (!recentMerged.length) {
    out.push(
      `<text x="${PAD}" y="${y}" font-family="${font}" font-size="13" fill="#C9D1D9">No merged pull requests yet.</text>`,
    );
  }
  recentMerged.forEach((pr) => {
    const repo = repoOf(pr);
    const repoLabel = truncate(`${repo} #${pr.number}`, 27);
    const titleLabel = truncate(pr.title, 64);
    const date = fmtDate(pr.pull_request?.merged_at || pr.closed_at);
    out.push(
      `<text x="${PAD}" y="${y}" font-family="${mono}" font-size="12" fill="#79C0FF">${xml(repoLabel)}</text>`,
    );
    out.push(
      `<text x="${PAD + 228}" y="${y}" font-family="${font}" font-size="12.5" fill="#C9D1D9">${xml(titleLabel)}</text>`,
    );
    out.push(
      `<text x="${W - PAD}" y="${y}" text-anchor="end" font-family="${mono}" font-size="11.5" fill="#8B949E">${xml(date)}</text>`,
    );
    y += ROW_H;
  });

  // Footer
  out.push(
    `<line x1="${PAD}" y1="${footerRuleY}" x2="${W - PAD}" y2="${footerRuleY}" stroke="#21262D" stroke-width="1"/>`,
  );
  out.push(
    `<text x="${PAD}" y="${footerTextY}" font-family="${font}" font-size="11.5" fill="#8B949E">${xml(merged.total)} public merged pull requests | ${xml(orgs.length)} public organizations | regenerated daily by GitHub Actions</text>`,
  );
  out.push('</svg>');

  return `${out.join('\n')}\n`;
}

async function main() {
  const [merged, open, orgs] = await Promise.all([
    searchPulls(`author:${USERNAME} type:pr is:merged`),
    searchPulls(`author:${USERNAME} type:pr is:open`),
    getJson(`${API}/users/${USERNAME}/orgs?per_page=100`).catch(() => []),
  ]);

  const repoNames = new Set();
  for (const item of [...merged.items, ...open.items]) {
    const repo = repoOf(item);
    if (repo) repoNames.add(repo);
  }

  const recentMerged = merged.items
    .slice()
    .sort((a, b) =>
      String(b.pull_request?.merged_at || b.closed_at || b.updated_at).localeCompare(
        String(a.pull_request?.merged_at || a.closed_at || a.updated_at),
      ),
    )
    .slice(0, RECENT_LIMIT);

  const svg = renderSvg({
    merged,
    open,
    orgs,
    repos: repoNames.size,
    recentMerged,
  });

  await mkdir(path.dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, svg, 'utf8');

  console.log(
    `Wrote ${path.relative(ROOT, OUT_FILE)} — merged=${merged.total} open=${open.total} repos=${repoNames.size} orgs=${orgs.length}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
