# L1 README contributor attribution

Reviewed default branch: `fork-main`, exact base `9093d057e224bbe7fe317d86277db9a77a027ddc`. Add only the missing contributor `@YousufJumani` for confirmed merged pull request(s). Preserve historical contributor rows, graph link if already present, and all other README text. No code, configuration, workflow, dependency/version, or publication changes.

## Independent source record

On 29 December 2026, authenticated read-only GitHub CLI returned public PR author login, state MERGED, full PR head/merge SHA and exact base ref `fork-main` using:

```sh
gh pr view <number> --repo altsun/manga-translator --json number,state,headRefOid,mergeCommit,baseRefName,author
```

| GitHub login | PR | Full HEAD | Merge commit | State |
| --- | --- | --- | --- | --- |
| @jinshanshan1237 | [#98](https://github.com/altsun/manga-translator/pull/98) | `97039c8589a7380260c6042dc0c6202409b88fba` | `3dce3c2eca563341d7838afeee8d85a09f869af4` | MERGED |
| @YousufJumani | [#101](https://github.com/altsun/manga-translator/pull/101) | `a85b803a33de3bcb205dc6f9c2dca1dc41fe2da1` | `32871e502321809c466b0d054f6b44a39b267433` | MERGED |
| @YousufJumani | [#107](https://github.com/altsun/manga-translator/pull/107) | `93689691196a03f54eba80cc3d71b00dc8e798d7` | `9093d057e224bbe7fe317d86277db9a77a027ddc` | MERGED |

All recorded merge commits are ancestors of the exact reviewed base (local Git ancestry, not inferred from commit authors or contribution graphs). The literal attribution table derives from this independently retrieved PR metadata; the checker does not derive expected accounts/PR numbers from the README. The offline receipt verifies exact URLs and merge ancestry, not live future author/state changes.

## Reproducible bounded checks

```sh
python verification/readme-contributor-attribution/check.py
python -O verification/readme-contributor-attribution/check.py
```

Positive controls accept the exact added row(s); negative controls reject missing/duplicate additions, wrong account/PR URLs and changed historical text, including a wrong literal row passed to the checker to exercise independent account/repository validation. All prior text is preserved by exact base comparison (working tree CRLF normalized to LF for Windows checkout). Existing link-only README redirects, when present, remain unchanged. The exact source pin for shared verification as of review was Agent Ops `3ed815ae3d55aa405935b203e47987bc19ad6eda`, blob `046dd48a645793299cc22b12fe3aa70aaf0835be`, matching local pin. L1 docs-only; no runtime behavior changed. No production/CD, live external link fetch, paid or scanner action. The oracle relies on the frozen GitHub PR response and repository history, not comprehensive contributor enumeration or proof of future availability.

Native Windows Python normal and optimized (-O) exit 0: 2 positive, 14 reason-specific negative controls, three exact merged-record ancestries, 1 unchanged README redirect(s). No unexpected acceptance or rejection in the bounded controls; no network from the verifier. No runtime/CI/CD actions performed.
