# gitea-axi

Agent-facing Gitea CLI with private credential profiles, named writes with preview and confirmation, and an open raw API passthrough.

[Why](#why-this-exists) · [Quickstart](#quickstart) · [Commands](#commands) · [Safety](#safety) · [Configuration](#configuration) · [Limitations](#limitations) · [Development](#development) · [License](#license)

## Why this exists

Agents need bounded, predictable output and explicit write controls instead of guessed API calls and unbounded responses.
gitea-axi offers a bounded repository dashboard, detailed reads, Actions task summaries, bounded search, repository, release, issue, label and pull request mutations, and classified raw API requests.
Output defaults to compact TOON, with optional JSON and structured errors.
Reads are bounded, and named writes require an exact operation grant, a preview and a matching confirmation.
`api GET` is a read and `api` with any other method is a write.
Raw writes are sent directly unless the profile `writes` setting restricts them, and Gitea's own permissions decide what the account may do.
See [Limitations](#limitations) for verification scope.

## Quickstart

Requires Node.js 24.11.0 or later (below 25).
Install the public npm package:

```sh
npm install -g @knowttl/gitea-axi
gitea-axi --version
```

Without a configured profile, the dashboard exits 1 with `AUTH_REQUIRED` and asks for a configured profile or an explicit anonymous `--origin`:

```text
error:
  code: AUTH_REQUIRED
  operation: dashboard
```

Configure a profile as described in [Configuration](#configuration), then check local credentials, read issues and verify the identity:

```sh
gitea-axi config path
gitea-axi auth status
gitea-axi issue list --repo OWNER/NAME --state open --limit 2
gitea-axi doctor
```

Anonymous reads need an explicit `--origin`, for example `gitea-axi issue list --repo OWNER/NAME --origin https://gitea.example.test`.

## Use with your agent

The generated [skill](generated/SKILL.md) is the full command reference for agents.
After `npm install -g @knowttl/gitea-axi`, run `gitea-axi setup hooks` to register session context for Claude Code, Codex and OpenCode through the shared `axi-sdk-js` installer.
It writes one marker-matched SessionStart entry to `~/.claude/settings.json` and `~/.codex/hooks.json` and adds a managed plugin under `~/.config/opencode/plugins/`.
Setup never reads, creates or changes `~/.codex/config.toml`.
Codex 0.124.0 and later run hooks by default, so only someone who turned hooks off needs to act: set `hooks = true` under `[features]` in that file, or `codex_hooks = true` on Codex 0.124.0 to 0.128.0.
Rerunning it repairs stale or duplicate managed entries and leaves unrelated configuration unchanged.
The shared installer edits a private staging copy first.
Setup checks every result before it touches a real file.
Each changed file is then replaced atomically, keeping its mode, symbolic link and unrelated content.
Setup refuses, changing nothing, when a file is malformed, a broken link, edited by another hook that mentions `gitea-axi-hook`, or would need any other change.
The error names the file and the manual step instead.
If a later replacement fails, the error names the agents already updated.
Setup uses the home directory only and does not follow `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `XDG_CONFIG_HOME`.
The registered `gitea-axi-hook` reads only local profile configuration, never resolves secrets or contacts Gitea, and always exits zero.
Setup refuses temporary directories, the npx cache, worktrees and paths that would need shell quoting, because the hook must outlive the install that registered it.

## Commands

`gitea-axi capabilities` lists all 124 retained baseline leaves, including explicit gaps.
Use `gitea-axi capabilities C038` to inspect a command's baseline outcome and captured flags.
Discussions, gists, projects, issue lock/transfer/subissue workflows, draft transitions, HEAD and jq/template compatibility remain unavailable.
`update` and `update --check` will not be built and refuse before effects.
Install a newer version with npm or run the latest one with `npx -y`.
The generated [skill](generated/SKILL.md), help and host inventory share the executable registry.
Every host inventory command is labelled `read`, `write`, `local-read`, `local-write`, `pending-write` or `gap`.
`api` is labelled `write`, and its `callEffects` object marks `GET` calls as reads and `POST`, `PUT`, `PATCH` and `DELETE` calls as writes.
Command groups support `--help` to list their subcommands; unknown-command errors identify the requested command.
See the [catalogue contract](docs/catalogue-contract.md) for investigated versions and pending checks.

### Actions runs

`run list` reads Gitea 1.23.4 Actions task summaries with workflow, branch, status, event and commit filters across bounded pages.
Versions older than 1.24 may return an empty task list even when workflow runs exist; empty output discloses this limitation.
An unavailable or hidden task route reports `CAPABILITY_GAP`.
`--user` and unmapped fields fail explicitly.
Task IDs and status strings do not establish run identity, job conclusions or terminal run results.
All seven run commands and five workflow commands remain discoverable with `--help`.
Run detail, watch, logs, downloads and workflow controls report explicit capability gaps.
Mutating run and workflow controls remain unsupported pending contract commissioning.
Full workflow run APIs require Gitea 1.24 or later; the retained workflow, artifact and job-log routes remain pending commissioning here.

### Search

`search issues|prs|repos|commits "text"` searches at most 20 pages and 1000 candidates per collection, then filters, sorts and applies the total output limit (default 1000).
Search sorts creation and update times chronologically across time zone offsets before applying the output limit.
Issue and PR searches support exact arbitrary author and assignee names and comma-separated label ANY matching; an unknown label alone matches nothing.
Use `--repo OWNER/NAME` for repository scope or `--owner OWNER` for issue, PR and repository searches.
Repository search supports `--language` and integer `--stars` comparisons.
Commit search requires `--repo`, resolves `--revision` (default repository branch) to a SHA and discloses that ancestry scope.
Results disclose truncation and scope; totals are unknown when candidate collection is incomplete.
Queries accept plain text; unsupported qualifiers, review predicates and `authorAssociation` fail explicitly.
`search code` remains unresolved because repository contents cannot substitute for indexed code search.

### Reads, output and exit codes

Command syntax:

```text
gitea-axi repo view --repo OWNER/NAME --origin https://gitea.example.test
gitea-axi --repo OWNER/NAME
gitea-axi issue list --repo OWNER/NAME --state open --limit 2
gitea-axi pr view 7 --repo OWNER/NAME --reviews --checks
gitea-axi pr view 7 --repo OWNER/NAME --fields number,title,headRefOid
gitea-axi pr checks 7 --repo OWNER/NAME --watch --timeout 30
gitea-axi api GET repos/OWNER/NAME
gitea-axi auth status
gitea-axi profile list
gitea-axi config path
gitea-axi doctor
```

Raw `api GET` contents reads support root and nested directories, returning directory arrays (including empty arrays) or individual file, symlink and submodule objects under `data`.
Nullable contents and link fields are accepted while non-null values retain their schema type checks.
Use literal slashes for nested paths such as `repos/OWNER/NAME/contents/src/main.ts`, `repos/OWNER/NAME/editorconfig/src/main.ts` and Git ref filters such as `repos/OWNER/NAME/git/refs/heads/main`.
This multi-segment support applies only to those GET routes; other route parameters and raw writes retain single-segment matching.
Encoded route separators and traversal remain refused.

Anonymous reads require an explicit origin; repository selection follows the rules below.
Anonymous HTTP reads require `--allow-insecure-http` for that selected origin.
The tool follows no redirects and never imports tea or Git credentials.
Output uses TOON by default; `--json` selects JSON for results, structured errors and help.
Version aliases remain plain text when combined with `--json`.
Structured errors use stdout, with exit 1 for operational failures and exit 2 for usage errors.
Business reads share a 30-second deadline, except check watches use their explicit timeout; each request has a 2,000,000-byte response limit.
The check-watch timeout includes initial repository reads; polling cannot extend the client's deadline.
`repo view` instead gives each of its server version, specification and repository requests a separate 30-second timeout.
An explicit repository wins over a matching local origin remote; a remote never changes the selected profile.
`-R` aliases `--repo`, with the same duplicate-selector checks.
For the default dashboard, use `gitea-axi --repo OWNER/NAME` or `gitea-axi -R OWNER/NAME`.
Hosted repository reads require an explicit repository.
Lists default to 30 returned records, except `run list` and `release list` default to 10; collection scans stop at 20 pages or at least 1000 unique records and retain at most 1000.
Automatic page queries apply only to routes whose retained Gitea specification declares a `page` parameter.
Unpaginated collections, including inline review comments and attachment metadata, are complete unless the server supplies a continuation link or the collection exceeds the record bound; a response of 50 records alone does not imply another page.
Issue and PR lists filter before globally sorting the collected records and applying the return limit.
Milestone selectors use exact names, including numeric-looking names.
List output distinguishes unknown totals from known totals and reports continuation and truncation.
For an unpaginated collection without a continuation link, a missing server total is inferred from the unique records received.
Issue, PR and run lists expose `unfiltered_total` as the server count before client-side filtering; `total` is the filtered count when the bounded read is complete, otherwise null.
Truncated output includes guidance to raise `--limit` (maximum 1000), or use raw API pagination when the bounded read is incomplete.
The dashboard shows a compact repository projection (ID, full name, visibility, default branch, open issue and PR counts, and update time), plus up to five issues, PRs, labels, releases and task summaries per section.
Dashboard sections report permission failures as partial results and point truncated sections to the corresponding standalone list command with `--repo` and `--limit`.
Issue and PR bodies default to 1000 characters, diffs to 10000 characters, and rendered output to 100000 characters.
`--full` expands bodies and diffs within the response and output ceilings.
Diffs retain an unchanged source prefix sized to fit the serialized output, including escaping and metadata; `chars` reports the original length and `truncated` indicates omitted text.
`pr checks` exits 8 for pending checks and 1 for failed or absent checks; watches require an explicit deadline.
During check polling, SIGINT or SIGTERM aborts in-flight PR and status requests, including paginated responses, and returns `cancelled: true` with exit code 8.
Cancellation preserves the last completed check result; before any completed result, it returns empty items and zero counts, with the head SHA if already read, otherwise null.
Commits without statuses return an empty check result; watches continue waiting for checks to register until the deadline or cancellation.
`--fields` refuses unknown names and fields without an evidenced Gitea equivalent, and cannot combine with detail expansion flags.
PR statusCheckRollup explicitly identifies partial commit statuses, and `fullDatabaseId` is a numeric vendor ID rather than a GraphQL node ID.
Raw reads accept `api [GET] <relative-path>`, including administrative routes, and refuse absolute URLs, traversal, secret query fields and unclassified routes.
Routes that mint or return the account's own access tokens are always refused.
Routes that return or set another party's secret, such as hooks, runner registration tokens, push mirrors and creating or updating an OAuth2 application, open only with `showSecrets: true`.
A hosted run refuses every credential route as earlier releases did, unless `showSecrets` is explicitly true, and then it opens only those secret routes.
A hosted run also refuses every other administrative route and every text or binary download route, whatever `showSecrets` says, as releases before 0.2 did.
Gitea decides whether the account may use an administrative route, and its HTTP 403 is returned as `PERMISSION_DENIED` with Gitea's message.
Text and binary download routes, such as `raw`, `media`, `archive` and `.diff` or `.patch`, return `data`, `encoding` and `bytes`.
`encoding` is `utf8` when the body is valid UTF-8 text, otherwise `base64`.
Before a binary body is encoded, its raw bytes are scanned for each configured credential, raw or in its JSON or URL form, in UTF-8, UTF-16LE, UTF-16BE, hex in any case, and base64 or base64url at any byte alignment.
A match is refused with `SECRET_IN_RESPONSE`.
The scan cannot see a credential inside a compressed archive, such as zip or tar.gz, or inside an encrypted file.
Credentials shorter than 8 characters are not scanned for, so that a short value does not refuse harmless binaries.
Paths with slashes in the file, ref or archive name, such as `repos/o/r/archive/refs/heads/main.zip`, are matched as one parameter.
These reads keep the 2,000,000-byte response limit and the 100,000-character output limit.
Secret query fields are usage errors with exit code 2.
Encoded slash and backslash separators are refused in API paths; encoded query text remains supported.
HTTP 401, 403 and ambiguous 404 responses remain distinct failures, and rate-limit retry hints never cause automatic retries.
Transport failures include a short safe cause, such as `ECONNRESET` or `TLS error`, for API requests and attachment downloads.

### Issues and labels

Issue mutations include `create`, `edit`, `close`, `reopen`, `comment`, `delete`, `pin` and `unpin`.
Label mutations include `create`, `edit` and `delete`; edit and delete accept an exact label name or ID.
Create accepts repeatable `--assignee` and `--label` names and an exact `--milestone` title.
Edit uses repeatable `--add-assignee`, `--remove-assignee`, `--add-label` and `--remove-label`, preserving unrelated memberships.
Create, edit and comment accept `--body` or `--body-file`; body files must be owned, mode 0600, and at most 1000000 bytes.
Use `--body-file -` for bounded stdin.
Close accepts an optional `--comment`, recorded as a separate write step.
GitHub-only type, project, close-reason and duplicate flags are refused before mutation.
Create, edit and comment accept repeatable `--attach FILE` with an additional attachment operation grant.
Comment attachments bind the newly created comment ID; creation attachments bind the newly created parent identity.
An attachment failure reports the existing parent ID and number for reconciliation without repeating creation.
Label colours normalize to six lowercase hexadecimal digits, and renaming preserves the label ID.
Issue and label deletion require a complete collection and at least one remaining control record before dispatch.

### Pull requests

`pr view` includes both user and team review requests in `reviewRequests`: users have `login` and `name`, while teams have `type: team`, `id` and `name`.
Pull request mutations include `create`, `edit`, `close`, `reopen`, `comment`, `update-branch` and `merge`.
Creation requires explicit `--title`, `--base` and `--head` branch names in the selected repository.
PR creation, base edits, updates and merges support slash-containing branch names such as `work/topic` and `release/stable`, resolving exact Git refs rather than prefix matches.
Branch resolution binds commit identities into preview and confirmation while preserving API path separator and traversal protections.
Cross-repository heads, draft and project inputs remain unavailable.
Create accepts repeatable `--reviewer` user names and `--team-reviewer` team names, plus issue-style assignees, labels and milestone selectors.
Edit accepts `--base`, text fields and assignee/label deltas, plus repeatable `--add-reviewer`, `--remove-reviewer`, `--add-team-reviewer` and `--remove-team-reviewer` deltas.
Existing reviewers and teams remain present unless explicitly removed.
Reviewer edits run before field edits, so an upstream reviewer rejection leaves requested field edits unapplied.
Create requires the `repoCreatePullRequest` grant.
When reviewers are requested, create resolves reviewer user identities first, then requests reviewers after creation as a separate guarded step requiring the additional `repoCreatePullReviewRequests` grant.
If the reviewer step fails after creation, the error reports the created PR ID and number for reconciliation without retrying.
Close with `--comment` records closure and comment as separate steps and reports partial outcomes without retrying.
Successful writes verify the same PR identity, expected fields and memberships through fresh reads.
Update-branch verifies that the resulting head contains both its previous head and base commits; conflicts never report completion.
Verification stops once both commits are proven present, so older base history need not be traversed; it reads at most 1000 commits and refuses completion if that bound prevents proof.
Merge requires exactly one of `--merge`, `--squash`, `--rebase` or `--method merge|squash|rebase`, and a full `--match-head-commit` SHA.
It sends the vendor `head_commit_id` precondition and verifies the closed, merged PR, base branch tip and final commit topology.
Merge commits retain the previous base and checked head as parents; squash uses one new commit on the previous base; rebase verifies the rewritten linear chain and original commit messages.
These are offline protocol and topology checks, not live vendor atomicity or content-equivalence commissioning.
`--auto`, `--admin` and `--delete-branch` each report a capability gap because their semantics remain unverified.
`pr review` reports a compatibility gap before workflow validation or posting; see the [catalogue contract](docs/catalogue-contract.md) for C043 and CX-007.
Supplying `--match-head-commit` does not enable reviews or weaken this refusal to a warning.

### Repositories

Repository mutations include API-only `repo create NAME|OWNER/NAME`, `repo edit` and `repo fork`.
Create requires exactly one of `--public` or `--private`, and accepts `--description` and `--template OWNER/NAME`.
An unqualified name uses the authenticated user; another owner selects an organization.
The operation grants are `createCurrentUserRepo`, `createOrgRepo`, `generateRepo`, `repoEdit` and `createFork` respectively.
Template creation uses the generate endpoint with Git content enabled, then compares the complete resulting Git tree with the template.
Templates containing `.gitea/template` are refused before mutation with `CAPABILITY_GAP`: `Transforming templates not yet supported`.
Edit supports `--description`, `--visibility public|private`, `--default-branch`, `--enable-issues` and `--enable-wiki`.
Boolean flags accept explicit `=true` and `=false`, including disabling issues or wiki.
Fork takes a source through `--repo` or a positional OWNER/NAME and optionally `--org` for the destination.
Verification checks the destination identity, requested fields and fork parent.
Internal visibility refuses before mutation.
See [Local Git workflows and owned stacks](#local-git-workflows-and-owned-stacks) for supported workspace flag combinations and explicit `--workspace` selection.

### Releases

Release commands include `list`, `view TAG`, `create TAG`, `edit TAG` and `delete TAG` with `--repo OWNER/NAME`.
Exact release and tag lookups require complete collections within the collection scan bounds above; incomplete lookups refuse.
Slash-containing release tags and branch refs are supported without weakening API path separator protections.
List supports `--exclude-drafts` and `--exclude-pre-releases`; list and dashboard release rows contain `id`, `tag_name`, `name`, `draft`, `prerelease` and `published_at`.
View shows up to 1500 note characters; `--full` expands this to 80000 within the output ceiling.
Create and edit accept `--title`, `--notes` (or `--body`), `--notes-file` (or `--body-file`), `--draft` and `--prerelease`, preserving explicit false values.
File inputs share the protected body-file contract; stdin uses `-`.
Create accepts `--target`, `--verify-tag` and `--notes-from-tag` for an existing annotated tag's message.
The grants are `repoCreateRelease`, `repoEditRelease` and `repoDeleteRelease`.
Deletion verifies release absence, preservation of other releases and the independently observed tag state; it does not delete a tag.
`--latest`, discussion settings and asset positionals refuse before creation.
An existing or uncertain release cannot trigger an automatic duplicate create.

### Attachments

`issue upload NUMBER`, `pr upload NUMBER` and `release upload TAG` accept repeatable `--file FILE` and optional `--content-type` (default `application/octet-stream`).
Create and edit also accept repeatable `--attach FILE`; all uploads share the write policy below.
The attachment grants are `issueCreateIssueAttachment`, `issueCreateIssueCommentAttachment` and `repoCreateReleaseAttachment`.
Uploads bind exact bytes, MIME type and basename to confirmation, then verify new attachment identities, names and sizes through metadata reads.
Each file is limited to 10000000 bytes; symlinks, unsafe portable basenames and duplicate names are refused.

`issue download NUMBER`, `pr download NUMBER` and `release download TAG` select attachments with repeatable `--pattern` globs (`*` and `?`, default `*`) or exact `--asset-id`.
Use an existing `--dir`, or `--output FILE` for exactly one attachment.
These commands and `run download` are labelled `local-write` because they write files on the local disk.
They change nothing at Gitea, so `GITEA_AXI_READ_ONLY` and the write settings do not block them.
Artium should treat `local-write` as a local file change that changes nothing at Gitea, so the administrator's read or write choice does not gate it, while Artium's own rules for local paths still apply.
`--sha256 DIGEST` verifies an independently known digest for one selected file; `--content-type TYPE` requires that MIME type.
Downloads verify metadata identity again before requesting `/attachments/UUID` on the selected origin, independently bound to 10000000 bytes per response.
This binary route is [source-derived](evidence/binary-transfer-contract.md); private-token compatibility, direct object storage and live commissioning remain pending.
Metadata URLs are never used as transport authority, and every redirect is refused.
Files are written privately and published only after complete size and optional digest verification.
Existing files require explicit `--clobber`; traversal, symlinks and duplicate basenames refuse.
No matches is an explicit error; partial transfers identify completed attachment IDs and retain only completed files.

### Secrets and variables

`secret list|set|delete` and `variable list|set|delete` select a repository with `--repo OWNER/NAME` or an organization with `--org NAME`.
Set and delete take one name, normalized to uppercase for repository and organization operations; environment scopes are unsupported.
`secret set NAME --input -` reads the exact value from protected stdin; `--input FILE` uses an owned mode 0600 file, bounded to 1000000 bytes.
Secret values are write-only: previews omit them, mutation response bodies are discarded, and verification reads name metadata only.
Secret listing returns names without invented timestamps; a successful set confirms name existence, not independently commissioned value consumption.
Variable listing returns names and stored values, including empty strings.
`variable set NAME --body VALUE` or `--input FILE|-` creates absent variables and updates existing ones, preserving empty strings and verifying the exact value and unrelated variables.
Use `updateRepoSecret`, `deleteRepoSecret`, `updateOrgSecret` or `deleteOrgSecret` for secret grants.
Variable grants are `createRepoVariable`, `updateRepoVariable`, `deleteRepoVariable` and their organization counterparts `createOrgVariable`, `updateOrgVariable`, `deleteOrgVariable`.

`release create --generate-notes` computes notes locally from exact commit ancestry and declares a `local-composite` result with `from`, `to` and commit identities.
`--notes-start-tag` excludes that tag and all its ancestors, requires it to be an ancestor of the target, and otherwise defaults to the most recent nondraft release's tag.
With no previous release, notes include the complete target ancestry.
The traversal includes merged branches, is bounded to 1000 commits per ancestry, and refuses incomplete ranges.
For a new tag, the generated target is pinned to its resolved SHA in the write payload.
`--fail-on-no-commits` refuses an empty generated range; supplied notes precede generated notes.
These notes do not claim Gitea's native release-note generation or GitHub formatting parity.

## Safety

Named write commands are disabled unless `--allow-write` names every exact vendor operation needed by the command.
`--allow-write` is the caller's own statement of intent, so it stays required even when the profile allows every write.
A profile without a `writes` object allows every write, named or raw, and Gitea's own permissions decide what the account may do.
A profile's optional `writes` object restricts named and raw writes alike.
`"writes": { "allowWrites": false }` refuses every write, and `"allowWrites": true` without `operations` allows every write.
A hosted run refuses `"allowWrites": true` without `operations`, so a hosted profile names its operations.
An `operations` array allows only the exact Gitea operation IDs it names, and an empty array refuses every write.
A hosted operation allow-list in `GITEA_AXI_HOST_WRITE_OPERATIONS` also takes precedence over command-line grants for named writes, and applies to raw writes.
`GITEA_AXI_READ_ONLY` is an explicit opt-in: set to `true`, `1`, `yes` or `on` in any case, it refuses every write, named or raw, standalone or hosted.
When it is unset or has any other value, it refuses nothing.
Preview and confirm the same arguments:

```sh
gitea-axi issue create --repo OWNER/NAME --title 'Fix login' --body 'Reproduction steps' --allow-write issueCreateIssue --preview
gitea-axi issue create --repo OWNER/NAME --title 'Fix login' --body 'Reproduction steps' --allow-write issueCreateIssue --confirm CONFIRMATION_ID
gitea-axi issue close 42 --repo OWNER/NAME --comment 'Resolved' --allow-write issueEditIssue,issueCreateComment --preview
gitea-axi label create --repo OWNER/NAME --name bug --color ff0000 --allow-write issueCreateLabel --preview
```

The preview identifies the exact operations and payload without sending a mutation.
To fit the rendered output ceiling, named write previews, results and reconciliation output may summarize `preconditions`, then `observations`, then `results`, stopping as soon as the output fits.
Summarized output sets `truncated: true` and lists affected fields in `truncated_fields`.
Summaries report `summary: true` with `total_items`, `total_fields` or `total_chars`; object summaries retain numeric `id` and `number` when present.
Summarized observations retain paths, and observations and results retain at most ten entries with their original counts in `observations_total` and `results_total`.
Preview steps and requested payloads remain complete subject to credential redaction; output that still exceeds the ceiling fails with `OUTPUT_LIMIT`.
Confirmation binds the credential revision, origin, target, operations, canonical payload and preconditions.
Display summaries do not weaken confirmation binding or readback verification, which use the complete data.
Changing any binding requires a fresh preview.
Organization casing must match the preview exactly.
For issues that remain present, successful named writes verify identity and the expected final title, body, assignees, labels, milestone and state through fresh reads.
Pin changes verify the complete expected pin membership; deletion verifies absence of the selected identity and preservation of all remaining records.
A mismatched or failed verification reports an unknown outcome.
Integer route parameters on named writes require canonical decimal spelling, so an issue index such as `01` is refused.

### Raw API writes

Use `api METHOD <relative-path>` or `api -X METHOD <relative-path>` with `POST`, `PUT`, `PATCH` or `DELETE`.
The CLI sends routes classified as writes directly to Gitea, subject to `GITEA_AXI_READ_ONLY`.
When `GITEA_AXI_HOST_WRITE_OPERATIONS` is set, a raw write is sent only if the list names the route's Gitea operation ID, such as `issueCreateComment`.
A profile `writes` object restricts raw writes as it restricts named writes, and a refused raw write sends nothing.
Raw writes need no receipt or journal entry.
Using `--allow-write`, `--preview` or `--confirm` with `api` exits with code 2 before any request.
Administrative routes are sent like any other write, and Gitea's site-admin check decides.
Gitea's permissions decide routes that set or delete a credential without returning one, like any other write.
These are user passwords and other admin user changes, SSH keys added for another user, migrations, user Actions secrets and deleting an OAuth2 application.
Send their secrets only in protected `--input`, never as `--field` values.
The signing keys and the GPG verification token, which is challenge text, are reads.
Hosted runs refuse all of these routes, and every administrative route except the secret routes below, as earlier releases did.
Routes for the account's own access tokens stay refused.
Routes that return or set another party's secret, which are hooks, runner registration tokens, push mirrors and creating or updating an OAuth2 application, are refused unless the profile sets `"showSecrets": true`, or `GITEA_AXI_SHOW_SECRETS=true` for an environment profile.
OAuth2 application reads are open and hide the client secret unless `showSecrets` is on.
API paths are normalized before any route rule, which merges repeated slashes and drops a trailing slash as Gitea does.
A hosted run does not normalize them, so a path with a repeated or trailing slash is refused there.
A secret that the caller sends in protected `--input` stays hidden when Gitea echoes it, also with `showSecrets` on.
Unclassified routes, traversal, encoded route separators and secret query fields are also refused.
For a JSON body, use repeatable `--field key=value` for typed numbers, booleans and null, or `--raw-field key=value` for strings.
Use protected JSON `--input FILE` or `--input -` as an alternative to argv fields.
Both input forms are bounded to 1000000 bytes.
Send raw secret values through protected JSON `--input`.
Raw secret routes refuse argv fields before dispatch without echoing the value.
Use named upload commands for attachments.
The result contains the vendor's JSON response under `data`.
An empty response or a discarded secret response yields `data: null`.
Raw writes have no automatic readback or reconciliation command.
Use reads to check a raw write's outcome before retrying, including after `WRITE_OUTCOME_UNKNOWN` or `OUTPUT_LIMIT`.
A raw write that fails before it is handed to the network returns `WRITE_NOT_SENT` and changed nothing.
An HTTP 401 or 403 to a raw write returns `AUTH_REQUIRED` or `PERMISSION_DENIED` with Gitea's reason, also when it is plain text, and says that nothing changed.

### Named write recovery

The named write journal defaults to `$XDG_STATE_HOME/gitea-axi/writes.log`, otherwise `~/.local/state/gitea-axi/writes.log` on Linux.
`GITEA_AXI_WRITE_LOG` selects another absolute path; private confirmation receipts live beside it in `write-receipts`.
The journal records hashes, operation identities and step states, without credentials or request bodies.
Each attempt is persisted before dispatch.
API timeouts, interrupted requests and partial failures return `WRITE_OUTCOME_UNKNOWN`, completed/pending step information and an exact `gitea-axi write reconcile CONFIRMATION_ID` command.
A step that fails before it is handed to the network is recorded as `not-sent` in the receipt and the journal.
A definite HTTP 401 or 403 to a step is recorded as `refused` with Gitea's reason.
When that happens on the first step, the error says that nothing changed and the attempt is released, so a new preview can follow.
When an earlier step already changed something, the error is `WRITE_INCOMPLETE` with the step states and the reconciliation command.
A hosted run keeps the attempt also after a refused first step, so the same write stays refused until its outcome is investigated.
A hosted run with no `showSecrets` setting names only the HTTP status in these errors, never Gitea's reason.
Dispatched local Git failures retain their specific error code and include reconciliation information; stack recovery follows the [metadata and recovery contract](docs/local-stack-contract.md).
Reconciliation performs complete metadata reads for inspection and never repeats a mutation.
If its display is summarized as described above, use targeted reads to inspect the exact identity and requested fields before authorizing another attempt.
An unresolved dispatched attempt cannot be replayed by reusing its confirmation or obtaining another preview for the same effect.
Replay guards also treat repository owner, repository name and organization name case variants as the same identity for named writes.
Unresolved organization attempts from older versions conservatively block all named writes to the same organization at the same origin, including different names or payloads, and return the original attempt's reconciliation command.
Keep its private receipts until the outcome has been investigated.
Named writes are refused on Windows because their private receipts and journal require native file protection.
Live write commissioning remains unverified.

## Configuration

See the [catalogue contract](docs/catalogue-contract.md#generation-and-verification) for discovery generation and freshness commands.
`evidence/README.md` records retained source paths, provenance and hashes.
Credentialed reads use the shipped `axi-credential.schema.json` contract.
The config file is `$XDG_CONFIG_HOME/gitea-axi/config.json`, otherwise `~/.config/gitea-axi/config.json` on Linux, and `%APPDATA%\gitea-axi\config.json` on Windows.
`--config` takes precedence over `GITEA_AXI_CONFIG`, and `--profile` takes precedence over `GITEA_AXI_PROFILE`.
`--config` requires an absolute path.
The config object contains `version: 1`, a `profiles` object keyed by profile name, and an optional `defaultProfile` name.
Without `--profile` or `GITEA_AXI_PROFILE`, setting any environment-profile field selects the environment profile instead of the config file; incomplete profiles are refused.
Incomplete environment profiles report missing variables; profile schema errors identify the invalid or missing field and its correction, including during hostname selection.
`--hostname` takes precedence over `GH_HOST` and requires the selected profile's origin to match its host and port before secret resolution.
For file profiles, an explicit profile must match; otherwise exactly one matching profile is required, ignoring `defaultProfile`.
Without a host selector, file selection uses the explicit profile, otherwise the file's `defaultProfile` or its sole profile; multiple profiles without a selection or default are refused.
A host selector cannot construct an anonymous origin, bypass tokenOrigin binding or enable HTTP.
Search commands support `--hostname` and `GH_HOST` with the same profile selection and credential binding checks.
Hosted invocations refuse credential/configuration overrides and ignore ambient `GH_HOST` for the injected Artium profile.
`GITEA_AXI_HOSTED=1` also marks a hosted run, so local workspace effects and hook installation stay refused there.
On Linux, the config file must be owned by the invoking account and must not be group- or world-writable.
Config files and file SecretRefs must be regular files; symlinks are refused.
See [the credential schema](axi-credential.schema.json) for profile fields and env/file SecretRef shapes.
`origin` and `tokenOrigin` must identify the same canonical origin.
Inline tokens and secret arguments are refused.
Resolved credentials are redacted from response and error string values before TOON or JSON serialization, including their JSON-escaped, slash-escaped and URL-encoded forms, also in strict RFC 3986 form.
Text that is cut, such as long bodies and refusal reasons, is redacted before it is cut, and a cut never splits a `[REDACTED]` mark.
Credentials of 8 or more characters are also redacted as base64 or base64url text at any byte alignment.
Redaction also masks credential fields such as `access_token`, `refresh_token`, `authorization`, `authorization_header` and `private_key`, secret query values, URL credentials, JWTs, private keys and account keys.
Outside hosted runs a password in `ssh://` and `git://` URLs is hidden too.
Every secret and pattern is found in the original text and overlapping matches are replaced as one, so hiding one part never uncovers another.
A hosted run with no `showSecrets` setting also applies the rules of release 0.1.5 and hides what either set finds.
These scans run in time proportional to the text length.
Vendor secret fields named `token`, `password`, `secret` or `client_secret`, such as hook secrets, runner registration tokens and OAuth2 client secrets, are hidden as `[REDACTED]` by default.
A hosted run without the setting hides `token`, `password` and `secret` only, as earlier releases did.
When a real value is hidden in the printed output, the output adds `secrets: { hidden: true, help }` naming the setting that shows them.
The profile field `"showSecrets": true`, or `GITEA_AXI_SHOW_SECRETS=true` for an environment profile, shows them in ordinary output and results of executed writes.
It is never a command line flag.
A write preview always hides them, because it holds the caller's own request and the current state.
The stored token, the credential fields above, PEM private keys and JWTs stay hidden with `showSecrets` on.
Hosted runs with no `showSecrets` setting keep vendor secrets hidden and print no notice.
A value that is exactly `[REDACTED]`, empty, or the caller's own input raises no notice. Any other value raises it, also a vendor mask such as `********`.
Generated confirmation IDs and fixed confirmation/reconciliation instructions remain intact when they overlap a protected value; payloads and upstream response text remain subject to redaction.
The complete environment profile uses `GITEA_AXI_ORIGIN`, `GITEA_AXI_TOKEN_ORIGIN` and a JSON SecretRef in `GITEA_AXI_TOKEN`.
Set `GITEA_AXI_ALLOW_INSECURE_HTTP=true` to permit HTTP for that environment profile; only the exact values `true` and `false` are accepted.
HTTP requires `allowInsecureHttp: true` on that exact profile; a runtime origin override cannot reuse the token for another origin.
Keep file references owned by the invoking account with mode 0600 on Linux.
Windows file protection is PENDING; file SecretRefs are refused until native ACL verification is available.
Use env SecretRefs on Windows.
`auth status` resolves the selected credentials locally; its `authenticated` field reports token availability without checking the server.
`doctor` checks the current identity through Gitea's `/api/v1/user` endpoint and displays only the selected origin, account ID and login.


## Local Git workflows and owned stacks

Local workflows require an explicit absolute `--workspace` and use native Git argument arrays.
Select the native repository root, or an existing parent directory for cloning.
`repo clone OWNER/NAME` clones into a new child directory of the selected parent and checks out the previewed default commit.
`repo create --source /absolute/repo --push --remote NAME` publishes the current source branch with its complete history.
Workspace repository creation requires both `--source` and `--push` and refuses `--clone`.
`repo fork --clone` clones the verified fork; `--remote NAME` selects the clone's origin name.
Workspace forks require `--clone` and refuse `--source` and `--push`.
Existing remotes are never overwritten.
Use a repository-local Git user name and email for workflows that create commits.
Git credential helpers, hooks, transport rewrites and redirects are disabled or refused.
Pushes publish only the explicit branch refspecs, with tag following and submodule recursion disabled regardless of repository configuration.
Tokens travel through an origin-scoped environment configuration and never enter Git arguments or remote URLs.

`pr checkout NUMBER` fetches the PR's actual head repository and branch and checks out its exact previewed SHA with HEAD detached.
Dirty workspaces refuse before checkout.
`pr revert NUMBER` first prepares a local revert of a two-parent merge.
Repeat its preview/confirmation cycle to publish the recorded generated commit and create the revert PR.
Conflicts stop and retain native Git's recovery state.

Each local write uses the existing `--preview` and `--confirm ID` policy with an explicit local grant such as `--allow-write gitea.local.checkout`.
API composites also require their vendor operation grants, for example `createCurrentUserRepo,gitea.local.composite` or `gitea.local.revert,repoCreatePullRequest`.
Preview creates only policy state; it changes no worktree, refs, stack metadata or upstream business state.

One owned stack is recorded per native Git common directory, shared by its worktrees.
Initialize ordered existing branches with `stack init one two three --base main`, then navigate with checkout/up/down/top/bottom/trunk.
All commands require `--workspace`; stack commands reject `--repo`, `-R` and `GH_REPO`.
Check out a named branch before stack mutations; recorded rebase recovery remains available during a native conflict with HEAD detached.
Use `stack link` with existing branches, PR numbers or same-repository PR URLs to reconcile PR bases without creating duplicates.
`stack push --remote NAME` uses atomic updates and leases bound to the previewed remote tips.
`stack merge STACK --merge-method merge` checks heads, merges dependencies in order, retargets descendants to trunk and stops on failure.
`--merge`, `--squash` and `--rebase` select the other captured method spellings; reviewed confirmation supplies the workflow's noninteractive yes semantics.
`stack sync --prune` preserves trunk, checked-out and unrelated branches and requires verified merged history before deleting owned branches.
`stack view` exposes pending checkpoints for inspection after interruptions.
`stack unstack --local` removes only local relationships; without `--local`, linked PR bases are restored to trunk first.

Rebase supports selected branches, `--downstack`, `--upstack`, `--no-trunk`, `--committer-date-is-author-date`, and recorded `--continue`/`--abort` recovery.
See the [metadata and recovery contract](docs/local-stack-contract.md) for stack-add staging rules and recovery prerequisites.

`stack submit` reports an explicit compatibility gap before effects because its required automatic merge scheduling is not yet verified.
`stack rebase --preserve-dates` remains pending until upstream date semantics are evidenced.
Submit/link `--open` refuse before effects because browser launch is prohibited outside authentication.
Artium admission refuses every stack command and all local checkout/composite options.
Run `node scripts/verify.ts --task S6.1` and `node scripts/verify.ts --task S6.2` for the installed-package fake Git/Gitea journeys.
Artium checks remain opt-in through the frozen fixture selectors in [Development](#development); native Windows and live commissioning remain pending.

## Limitations

Linux live testing against Gitea 1.23.4 motivated the read fixes covered by `test/fixtures/live-reads.json`.
Those fixtures retain minimal recorded response shapes with synthetic identities and content; automated verification replays them offline and does not establish broader live commissioning.
Route classification covers all captured methods; this does not claim completion of every business workflow.
Stock Artium support is not claimed.
Full profile management and native Windows permission verification remain pending.
On Windows, raw writes can use env SecretRefs with argv fields or JSON on stdin, subject to the raw secret input rules above.
Protected file inputs are refused on Windows until native ACL verification is available.
`gitea-axi capabilities` reports every command's outcome, including explicit gaps; see the [catalogue contract](docs/catalogue-contract.md) for investigated versions and pending checks.

## Development

Use Node 24.14.0 and npm 11.9.0 by default (`.nvmrc` and `packageManager`).
Any Node from 24.11.0 up to the next major and any npm from 11.9.0 up to the next major are supported, as declared in `engines`.
Dependencies are exact in `package.json` and transitive versions are locked in `package-lock.json`.
To build from source:

```sh
npm run setup
npm run build
node dist/cli.js repo view --help
npm run test:full
```

The offline tarball install needs npm cache entries for runtime dependencies, including registry metadata that `npm ci` can skip.
If it reports `ENOTCACHED`, run `npm install --ignore-scripts --no-save --package-lock=false @toon-format/toon@2.3.1 ajv@8.20.0` in an empty temporary directory using the same npm cache, then retry.

Run `npm run test:full` after setup for complete validation, even on a clean checkout or a docs-only change.
It runs `npm run typecheck`, `npm run lint` (including generated-file freshness), the selective planner tests and `npm test`, which builds the package.
Use `npm run test:selective` for local feedback only.
It skips empty diffs and checks only the retired-gate guard for docs-only changes.
`npm run check` runs just S1.1.

The verification driver builds and packs the CLI, installs that tarball into an empty temporary prefix and invokes its installed bin from outside the source tree.
Dependency installation can access npm; Gitea requests use only local fakes.
Only the local HTTP fake replaces the vendor boundary.
The S1.1 driver checks AC-001, AC-002 and AC-004, package contents, registry freshness, type checking, linting and refusal cases.
Its report contains exact process invocations, assertions, runtime pins and the package SHA-256.
The S1, S2, S3, S4 and S6 drivers print their report paths.
Set `GITEA_AXI_REPORT` to retain their reports at a chosen path.
Their default reports go to unique files in the OS temporary directory; temporary installation files are removed.
For S5, set `GITEA_AXI_REPORT_DIR` to an existing directory to retain `S5.1.json` or `S5.2.json`; otherwise only a console summary is emitted.

`npm test` first runs the package-contract check in `scripts/verify-package.ts`, then the runtime range checks in `scripts/verify-runtime.ts`, the retired-gate guard in `scripts/verify-gate.ts`, the native Git workspace checks in `scripts/verify-git.ts` and the offline live-read regressions in `scripts/verify-live-reads.ts`.
It then runs the installed-package checks with local Gitea fakes for S1.1, S2.1 through S2.4, S3.1 through S3.5, S4.1 through S4.3, S5.1, S5.2 and S6.1 through S6.4 under an inherited outbound network guard.
The package-contract check builds, packs and installs offline, validates the tarball file list and bin entry, smoke-tests the installed `--help` and `--version`, parses the consumed JSON artifacts and imports the modules Artium consumes from the installed package.
Run it independently with `node --import ./scripts/deny-network.ts scripts/verify-package.ts`.
Each S2 task also has an independent entrypoint, for example `node scripts/verify.ts --task S2.3`.
Run each S3 journey independently with `node scripts/verify.ts --task S3.1`, `S3.2`, `S3.3`, `S3.4` or `S3.5`.
Run the release journey with `node scripts/verify.ts --task S4.1`.
Run attachments with `node scripts/verify.ts --task S4.2` and protected values with `node scripts/verify.ts --task S4.3`.
Run the S5 journeys independently with `node scripts/verify.ts --task S5.1` and `node scripts/verify.ts --task S5.2`.
The S2 fixtures contain synthetic non-empty records authored against the retained schemas, with independent expected projections for supported selected PR fields and explicit capability refusals for the remaining fields.
Run Artium hosted proof once per release or in one nightly batch; individual slices merge on this repository's gate, including the package-contract check and outbound network deny.
Set `GITEA_AXI_ARTIUM_ROOT` to a built admission fixture containing this package's read inventory to repeat business reads through a real local Artium server, client, credential writer and runner.
Set `GITEA_AXI_ARTIUM_MANIFEST` to that fixture's frozen manifest; the S2 proof records its revision and manifest digest alongside the tested source head and package digest.
The S2 and S5 drivers report whether Artium was selected, with an explicit skip reason when absent; a standalone pass does not establish hosted admission.
Hosted CLI behavior scenarios must execute and match the expected exit code and standalone result; expected admission refusals are checked separately for their exact error code and recorded in `hostedRefusals`.
The fixture must admit item positionals, raw GET paths and the declared read flags while continuing to block credential and endpoint overrides.
The S3 and S4 drivers use the same fixture selectors for opt-in hosted write journeys through the real local client, server, credential writer and runner.
They report an explicit skip reason when the fixture is absent.
The S4.2 and S4.3 journeys additionally require admission for managed uploads, protected inputs and dedicated authenticated artifact transfers.
The hosted S4.3 raw secret case sends the write directly and requires the Artium boundary change that separates raw API policy from `GITEA_AXI_READ_ONLY` injection.
Ordinary hosted download calls and arbitrary host file paths remain refused.
See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution rules.

### Publishing releases

Merging the release-please pull request tags the release, and the release workflow publishes it to npm only after the merge gate check passes on that exact commit.
Its `verify` job fills the runtime dependency metadata cache and runs `npm run test:full` with no publishing identity, and its `publish` job runs only if `verify` succeeds.
If `verify` fails, nothing is published, although the tag and GitHub release already exist.
Fix the cause on `main` in a commit that release-please releases, such as `fix:`, then merge the next release-please pull request to release again.
Use "Re-run failed jobs" on the release run only for a failure that did not come from the tagged code, because a re-run checks out the same commit.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
