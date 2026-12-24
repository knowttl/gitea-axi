# Changelog

## [0.2.2](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.2.1...gitea-axi-v0.2.2) (2026-12-24)


### Bug Fixes

* keep raw writes with many secret fields fast ([#96](https://github.com/knowttl/gitea-axi/issues/96)) ([de94da1](https://github.com/knowttl/gitea-axi/commit/de94da1d69c76c20487bb5e61a6c37c0160ed48f))

## [0.2.1](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.2.0...gitea-axi-v0.2.1) (2026-12-24)


### Bug Fixes

* hide everything 0.1 hid in hosted runs ([#94](https://github.com/knowttl/gitea-axi/issues/94)) ([5f23a09](https://github.com/knowttl/gitea-axi/commit/5f23a09b5263aefd3d88971e25d84dc23aaec169))

## [0.2.0](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.5...gitea-axi-v0.2.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* The profile writes object now also decides raw api writes. "writes": { "allowWrites": false } refuses every named and raw write. "writes": { "allowWrites": true, "operations": [...] } refuses every named and raw write whose operation is not in the list, and an empty list refuses all of them. "writes": { "allowWrites": true } without operations refuses nothing standalone and refuses every write in a hosted run. No writes object refuses nothing. GITEA_AXI_READ_ONLY=true refuses every write, and in a hosted run GITEA_AXI_HOST_WRITE_OPERATIONS refuses every operation it does not name. A hosted runner without one of the existing markers must set GITEA_AXI_HOSTED=1 to keep hosted behaviour. To keep raw writes open as before, remove the writes object or set "writes": { "allowWrites": true }. A definite 401 or 403 to the first step of a named write is now a refusal (AUTH_REQUIRED or PERMISSION_DENIED) that releases the attempt instead of WRITE_OUTCOME_UNKNOWN. Only a refused first step releases the attempt. A refusal after an earlier step is WRITE_INCOMPLETE. Vendor secrets stay hidden and secret routes stay refused unless showSecrets: true or GITEA_AXI_SHOW_SECRETS=true is set. Outside hosted runs these routes are newly open under the normal writes setting or as reads: POST and PATCH admin/users, POST admin/users/{username}/keys, POST repos/migrate, PUT and DELETE user/actions/secrets/{name}, GET signing-key.gpg and repos/{owner}/{repo}/signing-key.gpg, GET user/gpg_key_token and GET user/applications/oauth2 and its {id} form, while POST and PATCH OAuth2 applications open with showSecrets: true.

### Features

* add test:selective command with full-suite fallback ([#79](https://github.com/knowttl/gitea-axi/issues/79)) ([ced5d8c](https://github.com/knowttl/gitea-axi/commit/ced5d8cb4dde3752e5ba288c982282ae29286565))
* apply the write setting to raw writes and add one switch for vendor secrets ([#91](https://github.com/knowttl/gitea-axi/issues/91)) ([c27aab8](https://github.com/knowttl/gitea-axi/commit/c27aab8ef2f18fd44146f48f5cb9f7542197d8bc))
* install agent session hooks through the shared SDK ([#86](https://github.com/knowttl/gitea-axi/issues/86)) ([94cf44d](https://github.com/knowttl/gitea-axi/commit/94cf44d74d0e876452f4d69ce757c189392c5d01))


### Bug Fixes

* accept the supported Node and npm range in the offline check ([#75](https://github.com/knowttl/gitea-axi/issues/75)) ([1b2eaba](https://github.com/knowttl/gitea-axi/commit/1b2eaba1f7692204fa4d84848b31c97fd8a79499)), closes [#74](https://github.com/knowttl/gitea-axi/issues/74)
* label raw api calls by method and pass on Gitea's admin and download answers ([#89](https://github.com/knowttl/gitea-axi/issues/89)) ([56c0716](https://github.com/knowttl/gitea-axi/commit/56c0716961b6212c57768b4dc06fb68d01ce2ae0))
* leave Codex config.toml untouched when installing hooks ([#90](https://github.com/knowttl/gitea-axi/issues/90)) ([8cbcf84](https://github.com/knowttl/gitea-axi/commit/8cbcf84496fe333cee160a98292aecedd1ef18a4))
* refuse to install hooks from /dev/shm ([#93](https://github.com/knowttl/gitea-axi/issues/93)) ([19ad315](https://github.com/knowttl/gitea-axi/commit/19ad315557c6e0860019d53b789b818b647d0ea4))
* remove fixed per-spawn timeouts from the offline verification scripts ([#78](https://github.com/knowttl/gitea-axi/issues/78)) ([20c2bb6](https://github.com/knowttl/gitea-axi/commit/20c2bb681ef82f218d159998135b1016ded52d7f))
* retired-gate guard also catches the dotted gate name ([#83](https://github.com/knowttl/gitea-axi/issues/83)) ([f2d9988](https://github.com/knowttl/gitea-axi/commit/f2d99884887d9a25d028e4992c0f44a0542575b7))

## [0.1.5](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.4...gitea-axi-v0.1.5) (2026-12-01)


### Features

* send classified raw API writes directly ([#71](https://github.com/knowttl/gitea-axi/issues/71)) ([9cc26f8](https://github.com/knowttl/gitea-axi/commit/9cc26f805e02f84f2d2ea3b91df8f084aa1f06e4))

## [0.1.4](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.3...gitea-axi-v0.1.4) (2026-11-03)


### Features

* add optional JSON output ([#64](https://github.com/knowttl/gitea-axi/issues/64)) ([fd33e63](https://github.com/knowttl/gitea-axi/commit/fd33e63bb2da3ada3e2bea78237fb5c2c116cfeb))


### Bug Fixes

* remove static capabilities artifact ([#66](https://github.com/knowttl/gitea-axi/issues/66)) ([6fd4b0f](https://github.com/knowttl/gitea-axi/commit/6fd4b0f726284642fb36fae442fa1d57299fbaf0))
* restrict workspace composites to publication and fork cloning ([#67](https://github.com/knowttl/gitea-axi/issues/67)) ([a431be5](https://github.com/knowttl/gitea-axi/commit/a431be5d4c34877c1ea416b4f2276401263de690))

## [0.1.3](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.2...gitea-axi-v0.1.3) (2026-11-02)


### Bug Fixes

* align release list help and remove constant-only assertion ([#63](https://github.com/knowttl/gitea-axi/issues/63)) ([f37ec38](https://github.com/knowttl/gitea-axi/commit/f37ec38f3ef00cbf98c906db183c6ea58bdd623d)), closes [#20](https://github.com/knowttl/gitea-axi/issues/20) [#28](https://github.com/knowttl/gitea-axi/issues/28)
* bound diff and write output and honor check-watch deadlines ([#60](https://github.com/knowttl/gitea-axi/issues/60)) ([b714ad7](https://github.com/knowttl/gitea-axi/commit/b714ad72dd149603f04ad5ef601c58b6415ed7ba))
* cancel in-flight PR checks and include team review requests ([#62](https://github.com/knowttl/gitea-axi/issues/62)) ([8d90707](https://github.com/knowttl/gitea-axi/commit/8d907075364459f95788e35418129199aec497b3))
* correct repository selection and search behavior ([#61](https://github.com/knowttl/gitea-axi/issues/61)) ([8eab096](https://github.com/knowttl/gitea-axi/commit/8eab096e7593055bd79807eeee1428c27f79894c))
* recover interrupted stack pruning and accept linked worktrees ([#58](https://github.com/knowttl/gitea-axi/issues/58)) ([6a513eb](https://github.com/knowttl/gitea-axi/commit/6a513ebdaa9e51037327c54b05824c917ec57bd4))
* resolve slash-containing PR branches and bound ancestry verification ([#56](https://github.com/knowttl/gitea-axi/issues/56)) ([77e0ee5](https://github.com/knowttl/gitea-axi/commit/77e0ee534c40faf3ec5b055b52b6dd9298c4f5d8))
* verify and reconcile raw repository and wiki renames ([#59](https://github.com/knowttl/gitea-axi/issues/59)) ([4b28653](https://github.com/knowttl/gitea-axi/commit/4b28653fc29fcdcfe01e9125a18dba094360e1de))

## [0.1.2](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.1...gitea-axi-v0.1.2) (2026-11-02)


### Bug Fixes

* license the package under MIT ([#55](https://github.com/knowttl/gitea-axi/issues/55)) ([89f975d](https://github.com/knowttl/gitea-axi/commit/89f975d4c2e3139890b9cfe115134934bb7e76ab))
* preserve write confirmations and organization replay protection ([#51](https://github.com/knowttl/gitea-axi/issues/51)) ([607a4f4](https://github.com/knowttl/gitea-axi/commit/607a4f48d345393c3e23dd9f74db5ede245e1070))
* respect Gitea collection pagination capabilities ([#53](https://github.com/knowttl/gitea-axi/issues/53)) ([8a8141e](https://github.com/knowttl/gitea-axi/commit/8a8141edaca0ba8ac196f26e58e26f119bcfa4b1))
* support raw contents responses and nested read paths ([#54](https://github.com/knowttl/gitea-axi/issues/54)) ([c0efd84](https://github.com/knowttl/gitea-axi/commit/c0efd8451be008d409868d678a0ebfb84512e5c3))

## [0.1.1](https://github.com/knowttl/gitea-axi/compare/gitea-axi-v0.1.0...gitea-axi-v0.1.1) (2026-11-01)


### Features

* add attachment transfers and secret and variable management ([#33](https://github.com/knowttl/gitea-axi/issues/33)) ([9c25abc](https://github.com/knowttl/gitea-axi/commit/9c25abcad35c4c4367962683ecf414a3714c64ef))
* add bounded search and filtered Actions task summaries ([#16](https://github.com/knowttl/gitea-axi/issues/16)) ([ee1b950](https://github.com/knowttl/gitea-axi/commit/ee1b950d682d1d3769573ed8da2e0aa3f845926e))
* add guarded issue, label, and raw API writes ([#21](https://github.com/knowttl/gitea-axi/issues/21)) ([f21668b](https://github.com/knowttl/gitea-axi/commit/f21668b523675633928dc7acae76c2dcb62a809c))
* add guarded pull request mutation workflows ([#26](https://github.com/knowttl/gitea-axi/issues/26)) ([6094931](https://github.com/knowttl/gitea-axi/commit/60949311e18597d7202900f8eddab623519cb8df))
* add repository and release workflows ([#29](https://github.com/knowttl/gitea-axi/issues/29)) ([7784687](https://github.com/knowttl/gitea-axi/commit/7784687b13f0475d3b5352a53cbf1c06eb5b3b24))
* add standalone Git workflows and owned branch stacks ([#37](https://github.com/knowttl/gitea-axi/issues/37)) ([e40b74e](https://github.com/knowttl/gitea-axi/commit/e40b74ed521b45d2c041b21965484cf5fe7ff892))
* complete catalogue accounting and generated discovery ([#42](https://github.com/knowttl/gitea-axi/issues/42)) ([118c165](https://github.com/knowttl/gitea-axi/commit/118c16552cd39d525fad2865870b8672c4ad2754))


### Bug Fixes

* correct Gitea reads and improve CLI diagnostics ([#46](https://github.com/knowttl/gitea-axi/issues/46)) ([d71843e](https://github.com/knowttl/gitea-axi/commit/d71843e5fea5dd42aaac98c34eebdaf6dd036441))
