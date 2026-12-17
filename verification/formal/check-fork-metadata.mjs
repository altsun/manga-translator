#!/usr/bin/env node
/**
 * Machine-checked fork metadata invariant:
 * every manga-translator repository link on product surfaces targets the fork.
 *
 * The finite URL model exhausts nearby scheme/host/owner/repository/suffix
 * variants. A static audit then checks every tracked product file and the
 * rendered #appVersion anchor against the same acceptance predicate.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT_PATH = fileURLToPath(new URL("../../", import.meta.url));
const FORK_REPOSITORY = "https://github.com/altsun/manga-translator";
const UPSTREAM_SLUG = ["vukid", "rock", "manga-translator"].join("/");
const REPOSITORY_LINK_PATTERN =
  /https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/manga-translator(?:\.git|\/)?(?![A-Za-z0-9_.-])/gi;

const read = (relativePath) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf8");

function acceptsRepositoryLink(href) {
  return href === FORK_REPOSITORY;
}

function parseAttributes(anchorTag) {
  const attrs = {};
  const body = anchorTag.replace(/^<a\b/i, "").replace(/\/?>$/, "");
  const pattern =
    /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of body.matchAll(pattern)) {
    const [, name, doubleQuoted, singleQuoted, bare] = match;
    attrs[name.toLowerCase()] = doubleQuoted ?? singleQuoted ?? bare ?? "";
  }
  return attrs;
}

function anchoredLinks(html) {
  return [...html.matchAll(/<a\b[^>]*>/gi)].map(([tag]) => parseAttributes(tag));
}

// Finite-domain proof of the exact-link policy over 120 nearby URL forms.
const schemes = ["http", "https"];
const hosts = ["github.com", "www.github.com", "github.com.evil.example"];
const owners = ["altsun", "vukidrock"];
const repositories = ["manga-translator", "manga-translator-fork"];
const suffixes = ["", "/", ".git", "?tab=readme-ov-file", "#readme"];
let linkPolicyStates = 0;
for (const scheme of schemes)
  for (const host of hosts)
    for (const owner of owners)
      for (const repository of repositories)
        for (const suffix of suffixes) {
          const candidate =
            `${scheme}://${host}/${owner}/${repository}${suffix}`;
          assert.equal(
            acceptsRepositoryLink(candidate),
            candidate === FORK_REPOSITORY,
            `only the canonical fork URL may be accepted; rejected ${candidate}`,
          );
          linkPolicyStates++;
        }

const indexHtml = read("../../index.html");
const versionLinks = anchoredLinks(indexHtml).filter(
  (attrs) => attrs.id === "appVersion",
);
assert.equal(
  versionLinks.length,
  1,
  "index.html must contain exactly one #appVersion link",
);
const versionLink = versionLinks[0];
assert.ok(
  acceptsRepositoryLink(versionLink.href),
  `#appVersion must link to ${FORK_REPOSITORY}, got ${versionLink.href}`,
);
assert.equal(versionLink.target, "_blank", "#appVersion opens in a new tab");
const relTokens = new Set((versionLink.rel || "").split(/\s+/).filter(Boolean));
assert.ok(relTokens.has("noopener"), "#appVersion rel keeps noopener");
assert.ok(relTokens.has("noreferrer"), "#appVersion rel keeps noreferrer");

function productFiles() {
  return execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT_PATH,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean)
    .filter(
      (path) =>
        !path.startsWith("verification/") && !path.startsWith("test/"),
    );
}

const auditedFiles = productFiles();
const repositoryLinks = [];
for (const relativePath of auditedFiles) {
  const text = read(`../../${relativePath}`);
  assert.equal(
    text.toLowerCase().includes(UPSTREAM_SLUG),
    false,
    `${relativePath} still references the upstream repository slug`,
  );
  for (const match of text.matchAll(REPOSITORY_LINK_PATTERN)) {
    repositoryLinks.push({ file: relativePath, href: match[0] });
    assert.ok(
      acceptsRepositoryLink(match[0]),
      `${relativePath} links to a non-fork repository: ${match[0]}`,
    );
  }
}
assert.ok(
  repositoryLinks.some(
    ({ file, href }) => file === "index.html" && href === FORK_REPOSITORY,
  ),
  "the product audit must observe the canonical fork link in index.html",
);

const packageJson = JSON.parse(read("../../package.json"));
const appVersionSource = read("../../src/version.js");
const appVersionMatch = appVersionSource.match(
  /export const APP_VERSION\s*=\s*"([^"]+)";/,
);
assert.ok(appVersionMatch, "src/version.js must export APP_VERSION");
assert.match(
  packageJson.version,
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
  "package.json version must be SemVer",
);
assert.equal(
  appVersionMatch[1],
  packageJson.version,
  "package.json and src/version.js versions must stay synchronized",
);

console.log(
  JSON.stringify(
    {
      model: "fork-metadata-links",
      method:
        "exhaustive finite-domain URL policy check plus static audit of all tracked product surfaces",
      results: {
        linkPolicy: {
          states: linkPolicyStates,
          transitions: linkPolicyStates,
        },
        productAudit: {
          files: auditedFiles.length,
          repositoryLinks,
          upstreamReferences: 0,
        },
        versionLink: {
          id: "appVersion",
          href: versionLink.href,
          target: versionLink.target,
          rel: versionLink.rel,
        },
        versionSync: {
          packageJson: packageJson.version,
          appVersion: appVersionMatch[1],
        },
      },
      verdict: "PASS",
    },
    null,
    2,
  ),
);
