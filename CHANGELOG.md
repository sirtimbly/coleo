# Changelog

## 1.2.1 (2026-12-22)

## What's Changed
* ci(release): retry failed runtime connections during packaging by @sirtimbly in https://github.com/sirtimbly/coleo/pull/143


**Full Changelog**: https://github.com/sirtimbly/coleo/compare/coleo-v1.2.0...coleo-v1.2.1

## 1.2.0 (2026-12-22)

## What's Changed
* feat(garden): add a hidden diving panda by @sirtimbly in https://github.com/sirtimbly/coleo/pull/145
* feat(server): ops and reef backup and restore features by @sirtimbly in https://github.com/sirtimbly/coleo/pull/146


**Full Changelog**: https://github.com/sirtimbly/coleo/compare/coleo-v1.1.1...coleo-v1.2.0

## 1.1.1 (2026-12-18)

## What's Changed
* fix(web): separate plan and config so slow checkouts cannot block settings by @sirtimbly in https://github.com/sirtimbly/coleo/pull/141


**Full Changelog**: https://github.com/sirtimbly/coleo/compare/coleo-v1.1.0...coleo-v1.1.1

## 1.1.0 (2026-12-18)

## What's Changed
* docs: lead with one-step installation and a two-agent quickstart by @sirtimbly in https://github.com/sirtimbly/coleo/pull/135
* feat: add design feedback and fix installer bootstrap by @sirtimbly in https://github.com/sirtimbly/coleo/pull/137
* docs: add architecture diagrams and update client-server documentation by @sirtimbly in https://github.com/sirtimbly/coleo/pull/139
* fix(cloudflare): install procps for control container startup by @sirtimbly in https://github.com/sirtimbly/coleo/pull/140


**Full Changelog**: https://github.com/sirtimbly/coleo/compare/coleo-v1.0.0...coleo-v1.1.0

## 1.0.0 (2026-12-15)

## What's Changed
* docs(workbench): plan portable resources and independent panels by @sirtimbly in https://github.com/sirtimbly/coleo/pull/115
* feat(brain): add swarm evaluation and prepared task handoff by @sirtimbly in https://github.com/sirtimbly/coleo/pull/116
* fix(release): generate notes from merged pull requests by @sirtimbly in https://github.com/sirtimbly/coleo/pull/119
* fix: enforce draft handoffs and retry failed editor links by @sirtimbly in https://github.com/sirtimbly/coleo/pull/118
* feat(workbench)!: ship multi-client workspaces and separate operator tools by @sirtimbly in https://github.com/sirtimbly/coleo/pull/123
* feat: add hosts, harnesses, and service management by @sirtimbly in https://github.com/sirtimbly/coleo/pull/124
* feat(ops): add local setup and multi-repository onboarding by @sirtimbly in https://github.com/sirtimbly/coleo/pull/125
* feat(inbox): add reviewed action-oriented catch-ups and operator workflow fixes by @sirtimbly in https://github.com/sirtimbly/coleo/pull/127
* feat(arms): show launch costs and median task efficiency by @sirtimbly in https://github.com/sirtimbly/coleo/pull/128
* feat: expand inbox decisions, brain model configuration, and task tooling by @sirtimbly in https://github.com/sirtimbly/coleo/pull/129
* feat: arms bulk create new tasks by @sirtimbly in https://github.com/sirtimbly/coleo/pull/130
* feat(web): advanced plan editing by @sirtimbly in https://github.com/sirtimbly/coleo/pull/131
* fix(brain): clarify generated task, bug, and email wording by @sirtimbly in https://github.com/sirtimbly/coleo/pull/132
* feat: garden 3d models and animations rewrite by @sirtimbly in https://github.com/sirtimbly/coleo/pull/133
* feat(arms)!: add a textual dashboard and guided arm spawning by @sirtimbly in https://github.com/sirtimbly/coleo/pull/134
* feat(ops): migrate local installations to self-hosted servers and reef by @sirtimbly in https://github.com/sirtimbly/coleo/pull/136


**Full Changelog**: https://github.com/sirtimbly/coleo/compare/coleo-v0.14.4...coleo-v1.0.0

## [0.14.4](https://github.com/sirtimbly/coleo/compare/coleo-v0.14.3...coleo-v0.14.4) (2026-09-18)


### Bug Fixes

* **brain:** stop managed process before reporting shutdown ([e2ad7f8](https://github.com/sirtimbly/coleo/commit/e2ad7f89854f4c9ea77c67989fcbe2d2adc79efe))
* improve workbench resilience and plan preparation ([89f1c05](https://github.com/sirtimbly/coleo/commit/89f1c058246bdc74555ba86fd6a699494c12a2d5))
* **planning:** recover evaluation failures and clarify task preparation ([95f1dfe](https://github.com/sirtimbly/coleo/commit/95f1dfef769d2d9549fed83794f252d2295ce71b))
* **web:** isolate inbox records and tab rendering failures ([f17f3d3](https://github.com/sirtimbly/coleo/commit/f17f3d3baea09b3a06847ad92e5bed05f4baa352))


### Miscellaneous Chores

* merge master and preserve reconnect and session fixes ([f41350e](https://github.com/sirtimbly/coleo/commit/f41350e9e537f2645c4f8b19546a5a3bbd52fd45))

## [0.14.3](https://github.com/sirtimbly/coleo/compare/coleo-v0.14.2...coleo-v0.14.3) (2026-09-18)


### Bug Fixes

* **harness:** bound OpenCode startup and reap failed processes ([ce6cf83](https://github.com/sirtimbly/coleo/commit/ce6cf83a8ac909f0ac32ed18bf41e1eb33412764), [3d06220](https://github.com/sirtimbly/coleo/commit/3d0622047cdf39b34fafc819254fd81719717057))

## [0.14.2](https://github.com/sirtimbly/coleo/compare/coleo-v0.14.1...coleo-v0.14.2) (2026-09-18)


### Bug Fixes

* preserve repository files until replacement is confirmed ([394bf9a](https://github.com/sirtimbly/coleo/commit/394bf9a74efaebc0a53646ffcab7a47baa47ad20), [cc5bfaf](https://github.com/sirtimbly/coleo/commit/cc5bfaf67f933502e8ab75ba7cb6ac3f66f038fb))

## [0.14.1](https://github.com/sirtimbly/coleo/compare/coleo-v0.14.0...coleo-v0.14.1) (2026-09-17)


### Bug Fixes

* **web:** keep hosted sessions alive while users work ([cf2786d](https://github.com/sirtimbly/coleo/commit/cf2786db8d9f047ec586ecca25339f720adb1fae), [21bb9bf](https://github.com/sirtimbly/coleo/commit/21bb9bf49fab176d425be82e70fb635c8a418900))


### Tests

* wait for Tabulator row drag readiness ([8e3a790](https://github.com/sirtimbly/coleo/commit/8e3a79024f96954cdf84cba896177dc5c3de8c9d))

## [0.14.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.13.1...coleo-v0.14.0) (2026-09-17)


### Features

* **web:** guide users through workspace startup and reconnects ([5ba37a0](https://github.com/sirtimbly/coleo/commit/5ba37a00ed03b7ce48c21c0cb784d84f641ce669), [06b29e0](https://github.com/sirtimbly/coleo/commit/06b29e0183d61994352cb35969a9c6ee6a9428a2))


### Bug Fixes

* **web:** replace stalled sockets on manual reconnect ([0433731](https://github.com/sirtimbly/coleo/commit/043373112861c9c3d4eb2047fb1bcdc46bb28fe3))

## [0.13.1](https://github.com/sirtimbly/coleo/compare/coleo-v0.13.0...coleo-v0.13.1) (2026-09-17)


### Bug Fixes

* **db:** migrate legacy arm context defaults on upgrade ([71f83e2](https://github.com/sirtimbly/coleo/commit/71f83e2ba8638b52d5255daa0924dacd72053bfc), [3822bf6](https://github.com/sirtimbly/coleo/commit/3822bf6272b3bf384e06b1f52f3b7fc3e3ff8bf6))

## [0.13.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.12.1...coleo-v0.13.0) (2026-09-16)


### Features

* add database schema and version compatibility migrations ([bb416b1](https://github.com/sirtimbly/coleo/commit/bb416b159825fec643c599345d26e74bd22ad932))
* add infrastructure versioning and refine workbench design ([d47f908](https://github.com/sirtimbly/coleo/commit/d47f908973db141df0a93583ef2354cb7720ad8e))
* **web:** unify dashboard hierarchy and shared control styling ([ae18c0b](https://github.com/sirtimbly/coleo/commit/ae18c0bbe8dfa93a95040ca04e98976779c0e21c))


### Bug Fixes

* **db:** validate schema definitions before baselining ([6973c34](https://github.com/sirtimbly/coleo/commit/6973c34e1c418a257d6f927e104b4142f65eb5d4))
* **web:** show workspace directory with solid folder icon ([e6efeff](https://github.com/sirtimbly/coleo/commit/e6efeff11b94a2a1e30070f970d25a1128f80aa5), [f855c5e](https://github.com/sirtimbly/coleo/commit/f855c5eea76d615fda2a23860738e1d0de69a91a))

## [0.12.1](https://github.com/sirtimbly/coleo/compare/coleo-v0.12.0...coleo-v0.12.1) (2026-09-03)


### Bug Fixes

* **api:** preserve commas in bug tag filters ([2f8f8f8](https://github.com/sirtimbly/coleo/commit/2f8f8f85d087bd4406660f14c51e72080bfcc6f4))
* **api:** scope hidden bug matches to view filters ([e5a08c4](https://github.com/sirtimbly/coleo/commit/e5a08c4b1d3243725a8e9f6d54cc226d4fa423b3))
* **tags:** require ASCII alphanumeric values ([872d78f](https://github.com/sirtimbly/coleo/commit/872d78ff4bab5befab962c5fb12b1a1b3b2befd1))
* **web:** complete resource search safeguards ([9adb253](https://github.com/sirtimbly/coleo/commit/9adb2535a0147a700de2ef6125749eb6c9281a3c))
* **web:** search all task and bug records ([eed483d](https://github.com/sirtimbly/coleo/commit/eed483d2d03e633c63ac4897562c7aa1366f5bf0), [a81e4ca](https://github.com/sirtimbly/coleo/commit/a81e4ca56d9e8e1fb870134d21d88930c86faeb2))


### Documentation

* readme and home ([dcd8c52](https://github.com/sirtimbly/coleo/commit/dcd8c52300a3a3bd7aa3dfb3fc10d3658906b947), [d178808](https://github.com/sirtimbly/coleo/commit/d178808c0656f1333dfe5b27d9695b37a9443c4e))


### Miscellaneous Chores

* **deps-dev:** bump playwright from 1.61.1 to 1.62.1 ([a622024](https://github.com/sirtimbly/coleo/commit/a622024ad8dcf0d9b3f8865e1730c1d1aca7d3a0), [9405014](https://github.com/sirtimbly/coleo/commit/94050149f692f3d49613a80ef1a38dccb4964d1b))
* **deps:** bump @opencode-ai/sdk from 1.17.17 to 1.18.25 ([7622953](https://github.com/sirtimbly/coleo/commit/7622953da029f1d7e0df13370ebf6be04308cdb7), [b5e312b](https://github.com/sirtimbly/coleo/commit/b5e312b7224b197aa132bd6933ea443c0c7425b5))

## [0.12.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.11.0...coleo-v0.12.0) (2026-08-20)


### Features

* **hosting:** bundle qdrant with control runtime ([fe56b54](https://github.com/sirtimbly/coleo/commit/fe56b5477e3907324d104f167b9e7a1daee88688))


### Code Refactoring

* **docs:** banners and home page ([9fc121f](https://github.com/sirtimbly/coleo/commit/9fc121f8fc60e586a97554edecf9aaaefa3a510e), [f549a06](https://github.com/sirtimbly/coleo/commit/f549a064d1e87c5201da2b5ddf1dcfc44a73bbce))

## [0.11.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.10.0...coleo-v0.11.0) (2026-08-17)


### Features

* **api:** persist card attention and actions ([d6e779d](https://github.com/sirtimbly/coleo/commit/d6e779d76340383e348686786acc91d3446e3189))
* **api:** persist cards and unify workbench inbox ([2e448bc](https://github.com/sirtimbly/coleo/commit/2e448bc35e34ebcb7b88be700d6b784ba12dbd4b))
* **api:** support versioned task card edits ([720d9b1](https://github.com/sirtimbly/coleo/commit/720d9b13570c638d3c8f25bce26c7aafc80bf5f3))
* **tasks:** add draft workflow and details action ([26a2e40](https://github.com/sirtimbly/coleo/commit/26a2e407a5d6736dd5b4af816aba26f5228cacba))
* **web:** add adaptive card identities and view modes ([01979a4](https://github.com/sirtimbly/coleo/commit/01979a43cc8611b3c5e20294c9defbc81aecb52f))
* **web:** add expandable inbox card table ([8c645cc](https://github.com/sirtimbly/coleo/commit/8c645cca2e1016536f292a859aefa5335be9709b))
* **web:** add manual sheet row ordering ([a79874b](https://github.com/sirtimbly/coleo/commit/a79874bf5645f24f18e0fa69f16cf35a989b855b))
* **web:** add structured adaptive card templates ([5c8464f](https://github.com/sirtimbly/coleo/commit/5c8464f683a4852a7efb63f0db98dd1c4c119e82))
* **web:** add tabulator tasks migration spike ([a43c44e](https://github.com/sirtimbly/coleo/commit/a43c44e2c334273a5d800b569c493cb603fe9afb))
* **web:** add uniform workbench UI ([dff3761](https://github.com/sirtimbly/coleo/commit/dff37611c5e3c5ebe140e7ebe5173702a21dc101))
* **web:** converge project streams in unified inbox ([f2d62e9](https://github.com/sirtimbly/coleo/commit/f2d62e95b884afdf83ea234a4114621299c89d63))
* **web:** create tags from multiselect search ([998bf18](https://github.com/sirtimbly/coleo/commit/998bf1865c01f2ec05b2053cfedcda4957e1941d))
* **web:** enhance workbench views and toolbar customization ([3f5df51](https://github.com/sirtimbly/coleo/commit/3f5df51a829aa9a24a5e4e6539fa8074e54ecaf2), [a99f01c](https://github.com/sirtimbly/coleo/commit/a99f01cfa63da019022e980143e635494d990ea8))
* **web:** establish workbench design system ([48b9609](https://github.com/sirtimbly/coleo/commit/48b96090f41903954d9ca06bb46ecc28d1a2a88f))
* **web:** migrate brain activity card stream ([1cee0dc](https://github.com/sirtimbly/coleo/commit/1cee0dc6782cd771f379d8adcee22ede1b99ac60))
* **web:** migrate resource sheets to tabulator ([c60e294](https://github.com/sirtimbly/coleo/commit/c60e2941e18168d78ea57cca0b8a03d7902d41e7))
* **web:** project brain status and operational history ([f92854f](https://github.com/sirtimbly/coleo/commit/f92854f955ad25ffc2654732bf4f064aebbfba0e))
* **web:** project workbench activity as adaptive cards ([784c4f6](https://github.com/sirtimbly/coleo/commit/784c4f6a6934749816df18b22832da9a6189f8b1))
* **web:** render adaptive cards in workspace panels ([1664234](https://github.com/sirtimbly/coleo/commit/166423415bd95af593d6b5b3da8e5962823e56b3))
* **web:** restore and preview trusted card instances ([aa559d0](https://github.com/sirtimbly/coleo/commit/aa559d00fce57106f8ff8985eab16464525f2dc2))
* **web:** restore sheet tags and row formatting ([f0eb292](https://github.com/sirtimbly/coleo/commit/f0eb2924fd1b5443b66a37ff75e802de69796402))
* **web:** route brain activity through inbox ([c208b81](https://github.com/sirtimbly/coleo/commit/c208b81d46a5bae58fc42f2154a2c704f5d9ffd9))
* **web:** route dashboard events through inbox ([3682d00](https://github.com/sirtimbly/coleo/commit/3682d0032aefb9a6d988e2b32ebe1043d3ba3209))
* **web:** standardize specialized workbench shells ([b180ecf](https://github.com/sirtimbly/coleo/commit/b180ecf45c9f7141ec38c1418a573b9e594984dd))
* **web:** standardize task and bug detail projections ([35d59bf](https://github.com/sirtimbly/coleo/commit/35d59bf1ad0530fa00f36108f1c6d7fb671b9337))
* **web:** unify arm fleet and viewer projections ([0ab8132](https://github.com/sirtimbly/coleo/commit/0ab8132505c06f5848f4c658dff09973a876053b))
* **web:** unify dashboard presentation surfaces ([ed6568f](https://github.com/sirtimbly/coleo/commit/ed6568f0a899b0ed83657ef20ec9bfc02b2fffd9))
* **web:** unify inbox filters and headers ([867c081](https://github.com/sirtimbly/coleo/commit/867c081ddb45011fb8222e42e616aa647c7a9fe5))
* **web:** unify task and bug sheet workspaces ([3c036c1](https://github.com/sirtimbly/coleo/commit/3c036c1258947ccaf8f0a64fa93c0c14ca13cd63))
* **web:** use multiselect cells for resource tags ([506ec5d](https://github.com/sirtimbly/coleo/commit/506ec5da230354d304e1f8fae17d6ae9f7a385e7))
* **workbench:** define adaptive card contracts ([dab9a31](https://github.com/sirtimbly/coleo/commit/dab9a319a54321cb66406d76438bab8e6d26954a))


### Bug Fixes

* invalidate stale brain model access status ([a491e0b](https://github.com/sirtimbly/coleo/commit/a491e0b993e83d622b9a11576cc8f4e368b4ee54))
* surface brain model access issues ([eb3d367](https://github.com/sirtimbly/coleo/commit/eb3d367d98e653d493ab97dd82759f289fc1af02))
* **web:** align sheet status colors with burndown ([f08ca28](https://github.com/sirtimbly/coleo/commit/f08ca28c97c88a345e2b2e90130a9ecc5720ad42))
* **web:** allow inline editing in resource sheets ([0fe8e50](https://github.com/sirtimbly/coleo/commit/0fe8e50756b328a97500faf31be42c89400afb6a))
* **web:** default mail threads to full card details ([dc4b93a](https://github.com/sirtimbly/coleo/commit/dc4b93a9f6a0676689581c72df6dcd50e48e5ce6))
* **web:** default sheet subjects to normal weight ([3ead275](https://github.com/sirtimbly/coleo/commit/3ead2754d15e2b7d43b0d9b2c1489b84309d22ab))
* **web:** flatten inbox card panels ([270108f](https://github.com/sirtimbly/coleo/commit/270108f8bfe4241ae0195ac41644272e2c0de013))
* **web:** flatten task card panels ([5eed6cf](https://github.com/sirtimbly/coleo/commit/5eed6cf364667d483881c7c7bafb8d10750ffe3d))
* **web:** guard missing brain model access in dashboard status ([6e44503](https://github.com/sirtimbly/coleo/commit/6e4450304342738d3ce46572773132377a560223))
* **web:** harden adaptive card rendering ([6b6b483](https://github.com/sirtimbly/coleo/commit/6b6b4837ec3adf4ae4869234869903e1c2566e6e))
* **web:** hide standalone arm viewer launch ([9e9972a](https://github.com/sirtimbly/coleo/commit/9e9972a46ba77a468cbe86b33f4530a5939c7276))
* **web:** match inbox expander chevrons ([6786df0](https://github.com/sirtimbly/coleo/commit/6786df02421dded305b7935732f539e53e2ad07e))
* **web:** preserve sheet undo and redo history ([8f676c0](https://github.com/sirtimbly/coleo/commit/8f676c05477c30159222ef2e13f68f8d3e81358b))
* **web:** preserve workspace routing and sheet order ([d4b2386](https://github.com/sirtimbly/coleo/commit/d4b2386eda3d6067ebc21c9c3554118a04fb7a01))
* **web:** simplify task sheet layout and colors ([e8dede8](https://github.com/sirtimbly/coleo/commit/e8dede8452eff6fbe6d48717f515da1662bd8f16))
* **web:** stabilize handsontable selection and scrolling ([11dab44](https://github.com/sirtimbly/coleo/commit/11dab44d67b1b2c42f56d998d0b57f3e6f2b1a1c))
* **web:** streamline task and card panels ([bf4a2f1](https://github.com/sirtimbly/coleo/commit/bf4a2f123574280c4aeaa48df1427130249b5adb))
* **web:** theme spreadsheet cell editors ([f189ac7](https://github.com/sirtimbly/coleo/commit/f189ac794873a380a6902e69b72696b97dd491d0))
* **web:** use active arm for card identity ([cd6100c](https://github.com/sirtimbly/coleo/commit/cd6100c227618a92c6e7aafdb30010d30c08ef49))
* **workbench:** finalize staged integration fixes ([80a9cd6](https://github.com/sirtimbly/coleo/commit/80a9cd6f0b95d2b4229a94086c4ce44623c7711e))


### Code Refactoring

* simplify implementation and remove obsolete code ([f091b22](https://github.com/sirtimbly/coleo/commit/f091b220b461ad1d66b762a3b9007ad2cb1d5de2))
* **web:** name golden-layout location selector ids ([86b0e6d](https://github.com/sirtimbly/coleo/commit/86b0e6d50afe8415202d01d0add9bc0ba9153d74))


### Continuous Integration

* add integration and playwright e2e jobs to pull request checks ([a131a0a](https://github.com/sirtimbly/coleo/commit/a131a0ad71a56fdeccb50238e8c072ccc49ebd4a))
* debug integration job opencode spawn failure ([641916a](https://github.com/sirtimbly/coleo/commit/641916ae94ee0ef395c2e56fb9617ffa03815069))
* remove opencode smoke step from integration job ([fc78146](https://github.com/sirtimbly/coleo/commit/fc78146def3e173007fbb84c1c6f95252811301e))
* retrigger workflows ([51b6a70](https://github.com/sirtimbly/coleo/commit/51b6a70b5df1b407c6b96afc48de210b1ad01df7))
* retrigger workflows after github outage ([a911dc7](https://github.com/sirtimbly/coleo/commit/a911dc7711c79b96dc31db7888c729a83203e574))
* scope integration job to server api smoke scenario ([9480dd8](https://github.com/sirtimbly/coleo/commit/9480dd8d50b401d158aa514def70c04c29ea354c))


### Documentation

* **web:** document tabulator migration ([8f0e83c](https://github.com/sirtimbly/coleo/commit/8f0e83c8fe3b4addf4a56a30704e829a858113df))
* **workbench:** document adaptive card element policy ([d1dbe4d](https://github.com/sirtimbly/coleo/commit/d1dbe4de260be8e041fc7dbf65d82da5c2c67e02))
* **workbench:** document expandable inbox cards ([7372834](https://github.com/sirtimbly/coleo/commit/7372834d3f3c6cecb92d725b834312ac0c77e45e))
* **workbench:** document inbox filter controls ([a5b16a5](https://github.com/sirtimbly/coleo/commit/a5b16a56e209f20a17d854bec738c11c60bf5688))
* **workbench:** document mail thread card defaults ([e1d8be3](https://github.com/sirtimbly/coleo/commit/e1d8be3d260b59549959c66072f789e14011efcd))


### Tests

* keep arm metrics fixtures within retention window ([44ffbb8](https://github.com/sirtimbly/coleo/commit/44ffbb85a53ee858922ee089cd0fa07a8a459877))
* **web:** cover card identities and view modes ([9cd40e1](https://github.com/sirtimbly/coleo/commit/9cd40e10b852f0c5892e599c0af28265ae510586))
* **web:** cover expandable inbox cards ([a9b5630](https://github.com/sirtimbly/coleo/commit/a9b563067551a44066251d00036ad44870e0657a))
* **web:** cover flattened task cards ([e92d008](https://github.com/sirtimbly/coleo/commit/e92d0083434d2e129b0bd7dcef9ae4d508905a86))
* **web:** cover inbox expander icon states ([dae2477](https://github.com/sirtimbly/coleo/commit/dae2477a71ebb90ec1ca17235bd41c2c7656e93b))
* **web:** cover inbox filter menus ([afc941b](https://github.com/sirtimbly/coleo/commit/afc941be16352c211ca4150410bd7156a7913eee))
* **web:** cover mail thread card defaults ([6d8645e](https://github.com/sirtimbly/coleo/commit/6d8645ed84c5e8631ddd0f93d1236c9826187dc2))
* **web:** cover tabulator resource sheet parity ([22ffb43](https://github.com/sirtimbly/coleo/commit/22ffb439803188279ab0cc1f460c9530e58cb6cb))


### Miscellaneous Chores

* **deps-dev:** bump @types/node from 24.13.3 to 26.1.2 ([4328bf0](https://github.com/sirtimbly/coleo/commit/4328bf01dbd0b61b7b9190fae1096cd3ba95b13c))
* **deps:** bump @hono/node-server from 1.19.14 to 2.0.12 ([e5eb92b](https://github.com/sirtimbly/coleo/commit/e5eb92b4cfe07cc04c4c25d0185aa3f9e7a5c1c9))
* **master:** release coleo 0.10.0 ([d2ed258](https://github.com/sirtimbly/coleo/commit/d2ed258c51f9c652677cd7d22680e05b9941a014), [d5a3a50](https://github.com/sirtimbly/coleo/commit/d5a3a503ad161f5ce257bdd5bf521ad64040baef))
* merge credits error handling ([547a82e](https://github.com/sirtimbly/coleo/commit/547a82e44cf48a04bb0c0784273a64b8b9aca3e0))

## [0.10.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.9.0...coleo-v0.10.0) (2026-08-07)


### Features

* **api:** persist card attention and actions ([d6e779d](https://github.com/sirtimbly/coleo/commit/d6e779d76340383e348686786acc91d3446e3189))
* **api:** persist cards and unify workbench inbox ([2e448bc](https://github.com/sirtimbly/coleo/commit/2e448bc35e34ebcb7b88be700d6b784ba12dbd4b))
* **api:** support versioned task card edits ([720d9b1](https://github.com/sirtimbly/coleo/commit/720d9b13570c638d3c8f25bce26c7aafc80bf5f3))
* **brain:** fail closed on invalid project plans ([95524ac](https://github.com/sirtimbly/coleo/commit/95524ac484bb25d9bc0ec1d282fb5852c2e1ace3), [74e99ba](https://github.com/sirtimbly/coleo/commit/74e99ba0fdaa6d15205e8eac5e026efe77ff9109))
* **runtime:** isolate project network endpoints ([2321dfb](https://github.com/sirtimbly/coleo/commit/2321dfbb2f7d2eed7b85888c28be6820d7c91793))
* **runtime:** isolate project-local services and vector data ([3f6c0a9](https://github.com/sirtimbly/coleo/commit/3f6c0a90ed8d8d389ffa9067509d30a740395e70))
* **search:** isolate vector data by project ([b2413f1](https://github.com/sirtimbly/coleo/commit/b2413f1fa0c53dc9172291656d49b52e4d492aa4))
* **tasks:** add draft workflow and details action ([26a2e40](https://github.com/sirtimbly/coleo/commit/26a2e407a5d6736dd5b4af816aba26f5228cacba))
* **web:** add adaptive card identities and view modes ([01979a4](https://github.com/sirtimbly/coleo/commit/01979a43cc8611b3c5e20294c9defbc81aecb52f))
* **web:** add expandable inbox card table ([8c645cc](https://github.com/sirtimbly/coleo/commit/8c645cca2e1016536f292a859aefa5335be9709b))
* **web:** add manual sheet row ordering ([a79874b](https://github.com/sirtimbly/coleo/commit/a79874bf5645f24f18e0fa69f16cf35a989b855b))
* **web:** add structured adaptive card templates ([5c8464f](https://github.com/sirtimbly/coleo/commit/5c8464f683a4852a7efb63f0db98dd1c4c119e82))
* **web:** add tabulator tasks migration spike ([a43c44e](https://github.com/sirtimbly/coleo/commit/a43c44e2c334273a5d800b569c493cb603fe9afb))
* **web:** add uniform workbench UI ([dff3761](https://github.com/sirtimbly/coleo/commit/dff37611c5e3c5ebe140e7ebe5173702a21dc101))
* **web:** converge project streams in unified inbox ([f2d62e9](https://github.com/sirtimbly/coleo/commit/f2d62e95b884afdf83ea234a4114621299c89d63))
* **web:** create tags from multiselect search ([998bf18](https://github.com/sirtimbly/coleo/commit/998bf1865c01f2ec05b2053cfedcda4957e1941d))
* **web:** establish workbench design system ([48b9609](https://github.com/sirtimbly/coleo/commit/48b96090f41903954d9ca06bb46ecc28d1a2a88f))
* **web:** migrate brain activity card stream ([1cee0dc](https://github.com/sirtimbly/coleo/commit/1cee0dc6782cd771f379d8adcee22ede1b99ac60))
* **web:** migrate resource sheets to tabulator ([c60e294](https://github.com/sirtimbly/coleo/commit/c60e2941e18168d78ea57cca0b8a03d7902d41e7))
* **web:** project brain status and operational history ([f92854f](https://github.com/sirtimbly/coleo/commit/f92854f955ad25ffc2654732bf4f064aebbfba0e))
* **web:** project workbench activity as adaptive cards ([784c4f6](https://github.com/sirtimbly/coleo/commit/784c4f6a6934749816df18b22832da9a6189f8b1))
* **web:** render adaptive cards in workspace panels ([1664234](https://github.com/sirtimbly/coleo/commit/166423415bd95af593d6b5b3da8e5962823e56b3))
* **web:** restore and preview trusted card instances ([aa559d0](https://github.com/sirtimbly/coleo/commit/aa559d00fce57106f8ff8985eab16464525f2dc2))
* **web:** restore sheet tags and row formatting ([f0eb292](https://github.com/sirtimbly/coleo/commit/f0eb2924fd1b5443b66a37ff75e802de69796402))
* **web:** route brain activity through inbox ([c208b81](https://github.com/sirtimbly/coleo/commit/c208b81d46a5bae58fc42f2154a2c704f5d9ffd9))
* **web:** route dashboard events through inbox ([3682d00](https://github.com/sirtimbly/coleo/commit/3682d0032aefb9a6d988e2b32ebe1043d3ba3209))
* **web:** standardize specialized workbench shells ([b180ecf](https://github.com/sirtimbly/coleo/commit/b180ecf45c9f7141ec38c1418a573b9e594984dd))
* **web:** standardize task and bug detail projections ([35d59bf](https://github.com/sirtimbly/coleo/commit/35d59bf1ad0530fa00f36108f1c6d7fb671b9337))
* **web:** unify arm fleet and viewer projections ([0ab8132](https://github.com/sirtimbly/coleo/commit/0ab8132505c06f5848f4c658dff09973a876053b))
* **web:** unify dashboard presentation surfaces ([ed6568f](https://github.com/sirtimbly/coleo/commit/ed6568f0a899b0ed83657ef20ec9bfc02b2fffd9))
* **web:** unify inbox filters and headers ([867c081](https://github.com/sirtimbly/coleo/commit/867c081ddb45011fb8222e42e616aa647c7a9fe5))
* **web:** unify task and bug sheet workspaces ([3c036c1](https://github.com/sirtimbly/coleo/commit/3c036c1258947ccaf8f0a64fa93c0c14ca13cd63))
* **web:** use multiselect cells for resource tags ([506ec5d](https://github.com/sirtimbly/coleo/commit/506ec5da230354d304e1f8fae17d6ae9f7a385e7))
* **workbench:** define adaptive card contracts ([dab9a31](https://github.com/sirtimbly/coleo/commit/dab9a319a54321cb66406d76438bab8e6d26954a))


### Bug Fixes

* **brain:** enforce planning gate for active arms ([be6d941](https://github.com/sirtimbly/coleo/commit/be6d9414f1cbafb95e4acf168be47351cacd5028))
* **brain:** persist database instance identity ([f8c36d5](https://github.com/sirtimbly/coleo/commit/f8c36d5e7866359511ea914963f5a3052ef304b5))
* invalidate stale brain model access status ([a491e0b](https://github.com/sirtimbly/coleo/commit/a491e0b993e83d622b9a11576cc8f4e368b4ee54))
* surface brain model access issues ([eb3d367](https://github.com/sirtimbly/coleo/commit/eb3d367d98e653d493ab97dd82759f289fc1af02))
* **web:** align sheet status colors with burndown ([f08ca28](https://github.com/sirtimbly/coleo/commit/f08ca28c97c88a345e2b2e90130a9ecc5720ad42))
* **web:** allow inline editing in resource sheets ([0fe8e50](https://github.com/sirtimbly/coleo/commit/0fe8e50756b328a97500faf31be42c89400afb6a))
* **web:** default mail threads to full card details ([dc4b93a](https://github.com/sirtimbly/coleo/commit/dc4b93a9f6a0676689581c72df6dcd50e48e5ce6))
* **web:** default sheet subjects to normal weight ([3ead275](https://github.com/sirtimbly/coleo/commit/3ead2754d15e2b7d43b0d9b2c1489b84309d22ab))
* **web:** flatten inbox card panels ([270108f](https://github.com/sirtimbly/coleo/commit/270108f8bfe4241ae0195ac41644272e2c0de013))
* **web:** flatten task card panels ([5eed6cf](https://github.com/sirtimbly/coleo/commit/5eed6cf364667d483881c7c7bafb8d10750ffe3d))
* **web:** guard missing brain model access in dashboard status ([6e44503](https://github.com/sirtimbly/coleo/commit/6e4450304342738d3ce46572773132377a560223))
* **web:** harden adaptive card rendering ([6b6b483](https://github.com/sirtimbly/coleo/commit/6b6b4837ec3adf4ae4869234869903e1c2566e6e))
* **web:** hide standalone arm viewer launch ([9e9972a](https://github.com/sirtimbly/coleo/commit/9e9972a46ba77a468cbe86b33f4530a5939c7276))
* **web:** match inbox expander chevrons ([6786df0](https://github.com/sirtimbly/coleo/commit/6786df02421dded305b7935732f539e53e2ad07e))
* **web:** preserve sheet undo and redo history ([8f676c0](https://github.com/sirtimbly/coleo/commit/8f676c05477c30159222ef2e13f68f8d3e81358b))
* **web:** preserve workspace routing and sheet order ([d4b2386](https://github.com/sirtimbly/coleo/commit/d4b2386eda3d6067ebc21c9c3554118a04fb7a01))
* **web:** simplify task sheet layout and colors ([e8dede8](https://github.com/sirtimbly/coleo/commit/e8dede8452eff6fbe6d48717f515da1662bd8f16))
* **web:** stabilize handsontable selection and scrolling ([11dab44](https://github.com/sirtimbly/coleo/commit/11dab44d67b1b2c42f56d998d0b57f3e6f2b1a1c))
* **web:** streamline task and card panels ([bf4a2f1](https://github.com/sirtimbly/coleo/commit/bf4a2f123574280c4aeaa48df1427130249b5adb))
* **web:** theme spreadsheet cell editors ([f189ac7](https://github.com/sirtimbly/coleo/commit/f189ac794873a380a6902e69b72696b97dd491d0))
* **web:** use active arm for card identity ([cd6100c](https://github.com/sirtimbly/coleo/commit/cd6100c227618a92c6e7aafdb30010d30c08ef49))
* **workbench:** finalize staged integration fixes ([80a9cd6](https://github.com/sirtimbly/coleo/commit/80a9cd6f0b95d2b4229a94086c4ce44623c7711e))


### Code Refactoring

* simplify implementation and remove obsolete code ([f091b22](https://github.com/sirtimbly/coleo/commit/f091b220b461ad1d66b762a3b9007ad2cb1d5de2))
* **web:** name golden-layout location selector ids ([86b0e6d](https://github.com/sirtimbly/coleo/commit/86b0e6d50afe8415202d01d0add9bc0ba9153d74))


### Continuous Integration

* add integration and playwright e2e jobs to pull request checks ([a131a0a](https://github.com/sirtimbly/coleo/commit/a131a0ad71a56fdeccb50238e8c072ccc49ebd4a))
* debug integration job opencode spawn failure ([641916a](https://github.com/sirtimbly/coleo/commit/641916ae94ee0ef395c2e56fb9617ffa03815069))
* remove opencode smoke step from integration job ([fc78146](https://github.com/sirtimbly/coleo/commit/fc78146def3e173007fbb84c1c6f95252811301e))
* retrigger workflows ([51b6a70](https://github.com/sirtimbly/coleo/commit/51b6a70b5df1b407c6b96afc48de210b1ad01df7))
* retrigger workflows after github outage ([a911dc7](https://github.com/sirtimbly/coleo/commit/a911dc7711c79b96dc31db7888c729a83203e574))
* scope integration job to server api smoke scenario ([9480dd8](https://github.com/sirtimbly/coleo/commit/9480dd8d50b401d158aa514def70c04c29ea354c))


### Documentation

* **web:** document tabulator migration ([8f0e83c](https://github.com/sirtimbly/coleo/commit/8f0e83c8fe3b4addf4a56a30704e829a858113df))
* **workbench:** document adaptive card element policy ([d1dbe4d](https://github.com/sirtimbly/coleo/commit/d1dbe4de260be8e041fc7dbf65d82da5c2c67e02))
* **workbench:** document expandable inbox cards ([7372834](https://github.com/sirtimbly/coleo/commit/7372834d3f3c6cecb92d725b834312ac0c77e45e))
* **workbench:** document inbox filter controls ([a5b16a5](https://github.com/sirtimbly/coleo/commit/a5b16a56e209f20a17d854bec738c11c60bf5688))
* **workbench:** document mail thread card defaults ([e1d8be3](https://github.com/sirtimbly/coleo/commit/e1d8be3d260b59549959c66072f789e14011efcd))


### Tests

* keep arm metrics fixtures within retention window ([44ffbb8](https://github.com/sirtimbly/coleo/commit/44ffbb85a53ee858922ee089cd0fa07a8a459877))
* **web:** cover card identities and view modes ([9cd40e1](https://github.com/sirtimbly/coleo/commit/9cd40e10b852f0c5892e599c0af28265ae510586))
* **web:** cover expandable inbox cards ([a9b5630](https://github.com/sirtimbly/coleo/commit/a9b563067551a44066251d00036ad44870e0657a))
* **web:** cover flattened task cards ([e92d008](https://github.com/sirtimbly/coleo/commit/e92d0083434d2e129b0bd7dcef9ae4d508905a86))
* **web:** cover inbox expander icon states ([dae2477](https://github.com/sirtimbly/coleo/commit/dae2477a71ebb90ec1ca17235bd41c2c7656e93b))
* **web:** cover inbox filter menus ([afc941b](https://github.com/sirtimbly/coleo/commit/afc941be16352c211ca4150410bd7156a7913eee))
* **web:** cover mail thread card defaults ([6d8645e](https://github.com/sirtimbly/coleo/commit/6d8645ed84c5e8631ddd0f93d1236c9826187dc2))
* **web:** cover tabulator resource sheet parity ([22ffb43](https://github.com/sirtimbly/coleo/commit/22ffb439803188279ab0cc1f460c9530e58cb6cb))


### Styles

* **web:** deemphasize task regeneration action ([4a24286](https://github.com/sirtimbly/coleo/commit/4a242864fc9f31bb0bde4d6446aca0aee3373ea9))


### Miscellaneous Chores

* **dev:** isolate local NATS ports ([1f725e1](https://github.com/sirtimbly/coleo/commit/1f725e10dd7d3b61f0188bd4a39470414937f5af))
* **master:** release coleo 0.10.0 ([7244c1c](https://github.com/sirtimbly/coleo/commit/7244c1cbffac565361a7aaca46cead3c43362d2c), [40a7118](https://github.com/sirtimbly/coleo/commit/40a711874f12319a91d0a782eea44c2a2a963e9f))
* merge credits error handling ([547a82e](https://github.com/sirtimbly/coleo/commit/547a82e44cf48a04bb0c0784273a64b8b9aca3e0))

## [0.9.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.8.0...coleo-v0.9.0) (2026-07-30)


### Features

* **web:** add brain activity dashboard ([1dfed58](https://github.com/sirtimbly/coleo/commit/1dfed580add7a729907e0f321102718d0ad6f2ad), [f8f2daf](https://github.com/sirtimbly/coleo/commit/f8f2dafb8735a556e31fa2e400de5009ae9e6124))

## [0.8.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.7.1...coleo-v0.8.0) (2026-07-29)


### Features

* add customization to arm viewer logs list ([db71718](https://github.com/sirtimbly/coleo/commit/db7171879c01beb06907efd90bd0715c44d3170e))
* **arms:** improve context and activity viewer ([a6b1eab](https://github.com/sirtimbly/coleo/commit/a6b1eabdfd8c17453eda6931f2f9ebcff34bc55b))


### Bug Fixes

* **arms:** address viewer review feedback ([21edc4b](https://github.com/sirtimbly/coleo/commit/21edc4bc266adba1fda9479a668ca95fde901571))
* **nats:** bound distributed message logs ([cdb2505](https://github.com/sirtimbly/coleo/commit/cdb25052574df548559f1403d075f6e5441c908d))
* tui and dashboard ([2d1b0f1](https://github.com/sirtimbly/coleo/commit/2d1b0f1249a1821ca7f298bff85e80fc2dd61e74))
* **tui:** resolve deps for crash ([9ba8810](https://github.com/sirtimbly/coleo/commit/9ba88106ec797b101532c4578fde126287f58a6a))
* **web:** reflect live fleet context budget ([f83f035](https://github.com/sirtimbly/coleo/commit/f83f0357e5906b98e1f12e1ffd389b93d98a4c20))


### Code Refactoring

* config ([57950cf](https://github.com/sirtimbly/coleo/commit/57950cf71e26e2050029215db0d12576095f9e26))
* use bun in root deps only ([38444e3](https://github.com/sirtimbly/coleo/commit/38444e3e977e040ee0d0aff301d25d7cfa026d9b), [1d69abe](https://github.com/sirtimbly/coleo/commit/1d69abedbaf10f1ebc97524d8a2ee492c499816b))


### Continuous Integration

* Configure Dependabot for npm with monthly updates ([b3068c4](https://github.com/sirtimbly/coleo/commit/b3068c4d2646a76ca23440650bac8fe8e3b5186a), [16f5899](https://github.com/sirtimbly/coleo/commit/16f589991dc23da5602d511b79d01e22277f02d3))


### Tests

* **imap:** allow for loaded fixture startup ([73cf72c](https://github.com/sirtimbly/coleo/commit/73cf72cbb9a9c29b40420ea5b4b5bf6a0efecda3))


### Miscellaneous Chores

* **deps-dev:** bump vite from 7.3.6 to 8.1.5 ([957d01d](https://github.com/sirtimbly/coleo/commit/957d01d6cb02d5106862ef02499a7acfc0d3a49b), [eb7ef18](https://github.com/sirtimbly/coleo/commit/eb7ef1829ad3c4ad75bdda00e6846a80a240b997))
* **deps:** bump @heroui/react from 3.0.0-beta.5 to 3.2.2 ([81ab962](https://github.com/sirtimbly/coleo/commit/81ab962f0d1d99ad34c13df34be1fb786ef5b1d0), [e63d706](https://github.com/sirtimbly/coleo/commit/e63d70678a52ac06586725603a61e8cfa82ef9ac))
* **deps:** bump react-router-dom from 7.18.1 to 7.18.2 ([5a6c073](https://github.com/sirtimbly/coleo/commit/5a6c0731c37c87d01fe8c07acc95c0bbb384fb73), [d85c9ec](https://github.com/sirtimbly/coleo/commit/d85c9ecaa40328c61f7c8acfb71c2b666a20bb0d))
* **deps:** bump three from 0.181.2 to 0.185.1 ([38ff385](https://github.com/sirtimbly/coleo/commit/38ff385987708819d75eb2511c312964838f70d3), [fe258f0](https://github.com/sirtimbly/coleo/commit/fe258f09f4ebf44384d1bf3e7c88285391d7adf7))

## [0.7.1](https://github.com/sirtimbly/coleo/compare/coleo-v0.7.0...coleo-v0.7.1) (2026-07-29)


### Bug Fixes

* unflake the test ([0e40e3d](https://github.com/sirtimbly/coleo/commit/0e40e3d6c17985f368f2463ad2ff768a84be52dc), [de1f9b0](https://github.com/sirtimbly/coleo/commit/de1f9b03b34a95b0f2d0ba082b119acc2dcc8a9a))


### Tests

* clean up slow flaky runs ([c12a538](https://github.com/sirtimbly/coleo/commit/c12a53826b3e2e9d12ec562de411c262360711bf), [0d2171f](https://github.com/sirtimbly/coleo/commit/0d2171f033e97421504e71a83c14a2b718f10f8f))

## [0.7.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.6.0...coleo-v0.7.0) (2026-07-29)


### Features

* design for dense pages ([4a51b25](https://github.com/sirtimbly/coleo/commit/4a51b2588a7421a282d494413633b4c9da83c9b6))
* redesign tasks and other pages for accordion layout ([6929585](https://github.com/sirtimbly/coleo/commit/6929585155e8a4880da2a1e64229442ed7e76530))
* **setup:** expand project editor workflow ([0b384fc](https://github.com/sirtimbly/coleo/commit/0b384fc00a82fd9ec18c18b70bf27fb16b0fe97b))
* **web:** streamline task planning and section summaries ([94a6813](https://github.com/sirtimbly/coleo/commit/94a681391245329dca9534def53d44472ece40fe))


### Bug Fixes

* preserve filtered pagination and status history ([edfd99b](https://github.com/sirtimbly/coleo/commit/edfd99bab5a562fc6b2dfb86625138deb62e2544))
* **web:** restore dashboard progress and telemetry data ([9f52b89](https://github.com/sirtimbly/coleo/commit/9f52b893a55a9cd28c85f52419b579de66b64d36))


### Performance Improvements

* **web:** optimize task list rendering and updates ([3265c3c](https://github.com/sirtimbly/coleo/commit/3265c3c24e991bf002d05b42ab498656fb0e95e8))

## [0.6.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.5.0...coleo-v0.6.0) (2026-07-28)


### Features

* arm usage stats and history ([2cdb05a](https://github.com/sirtimbly/coleo/commit/2cdb05a65f5210adb7889a02a159372a6d4010ae))
* **arms:** surface open-code model and message cost metadata ([864ad53](https://github.com/sirtimbly/coleo/commit/864ad539f9adceb0b8c592b11bf8646db5bba619), [f6bcfe5](https://github.com/sirtimbly/coleo/commit/f6bcfe5d416ceb6285feb0e80099dd8b71293744))
* fetch simple data ([6fdc9da](https://github.com/sirtimbly/coleo/commit/6fdc9dad57058ffec9d913fb495f09529b039d14))
* manually complete tasks ([2d8ab57](https://github.com/sirtimbly/coleo/commit/2d8ab5765c5a7ad56ea38634aa4a5da169b0c2d3))
* pick stats on arms by datetime ([4914ba7](https://github.com/sirtimbly/coleo/commit/4914ba73bffbd425f025750aaa7ad117b5b7e4f6))
* **tasks:** add task preparation agent from discussions ([8123e0f](https://github.com/sirtimbly/coleo/commit/8123e0fdcabc14cdcaee12a9b67ae7a924bec56a))
* **tasks:** show live checklist progress ([cd18c58](https://github.com/sirtimbly/coleo/commit/cd18c5881708293b981dccc6cb5662f5a88398f7))
* **web:** add arm activity and efficiency visualization ([81e1d68](https://github.com/sirtimbly/coleo/commit/81e1d680553c18d07dd8fd607693860b154657a8))
* **web:** add context usage visualization with 80% threshold ([46101ac](https://github.com/sirtimbly/coleo/commit/46101ac9daf07239d3e81940c4af0c68e727d9fd))
* **web:** add cost visualization with $/hr rate and budget threshold ([487973c](https://github.com/sirtimbly/coleo/commit/487973ce62a804218e92e6173fe51b0df28515b5))
* **web:** add high-performance multi-tabbed grid view with virtualization ([3fbaaae](https://github.com/sirtimbly/coleo/commit/3fbaaaeaa9ed323327641cf2f60af40292516693))
* **web:** add statistics and cost graphs ([7fc1b3b](https://github.com/sirtimbly/coleo/commit/7fc1b3bf8a12262ca566018908f9eb3966be2627))
* **web:** pin context chart to dashboard arm activity section ([987e38f](https://github.com/sirtimbly/coleo/commit/987e38fcb09aa136ac815e80853686ee9378aa47))


### Bug Fixes

* **web:** align setup API client contracts ([c75840e](https://github.com/sirtimbly/coleo/commit/c75840e64acabf2b00001a2192182ea5f1379cb0))


### Code Refactoring

* **web:** deduplicate arm cost samples by message id and compute cumulative on the fly ([a6f01e2](https://github.com/sirtimbly/coleo/commit/a6f01e29f30cb6f8d17f5486d9b73989fc56a44d))
* **web:** sharpen cost helpers' types ([059fe3f](https://github.com/sirtimbly/coleo/commit/059fe3f3b3eeab66270e9bd0b770091426460e26))


### Continuous Integration

* upgrade actions and release notes ([528914a](https://github.com/sirtimbly/coleo/commit/528914a36312b8f645a88667540c7b6ab23aea4d))


### Documentation

* link hosted Coleo preview ([11ac7a8](https://github.com/sirtimbly/coleo/commit/11ac7a8445e64d8f4ca69bbf929f41aaa4333377), [8238612](https://github.com/sirtimbly/coleo/commit/82386120176c501d2e6cea81b7bae35ab226f939))


### Tests

* **web:** cover arm activity chart classifier ([a3818ac](https://github.com/sirtimbly/coleo/commit/a3818ac2ab1681f87f855530e4d37c23a29e2267))
* **web:** cover mergeCostSamples deduplication behavior ([2ce5d91](https://github.com/sirtimbly/coleo/commit/2ce5d911e061dc0fc6312c8ec257c734ec7737b0), [88bf545](https://github.com/sirtimbly/coleo/commit/88bf545025fa60de6753f2613084f2f8c29d56ea))
* **web:** refine mergeCostSamples assertion style ([6d6c392](https://github.com/sirtimbly/coleo/commit/6d6c3925d84e8b6726d4bb679b1dc2b7e5e2cf50), [d73de1d](https://github.com/sirtimbly/coleo/commit/d73de1d25e27cf27e28ad124e111cecfeda20ca7))

## [0.5.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.4.1...coleo-v0.5.0) (2026-07-27)


### Features

* advanced grid ui tasks and bugs ([bc62679](https://github.com/sirtimbly/coleo/commit/bc62679b81e589ad7449a046f0e9d1af71f74836))
* manually complete tasks ([4af8d80](https://github.com/sirtimbly/coleo/commit/4af8d80805f2472986caa65947a69b73ffed9df1))


### Bug Fixes

* **web:** align setup API client contracts ([87ccad8](https://github.com/sirtimbly/coleo/commit/87ccad88ddd8a60cf592744face7f92eeee12438))


### Continuous Integration

* upgrade actions and release notes ([c350c7a](https://github.com/sirtimbly/coleo/commit/c350c7a0cf3b8dc8266d59071aee6aa49f56f5a6), [7d24d85](https://github.com/sirtimbly/coleo/commit/7d24d853ed37c659c3912225eca2f035a3c1c99d))

## [0.4.1](https://github.com/sirtimbly/coleo/compare/coleo-v0.4.0...coleo-v0.4.1) (2026-07-22)


### Bug Fixes

* **release:** align release tags and changelog sections ([6df281a](https://github.com/sirtimbly/coleo/commit/6df281a8a271172143ddccffc28a627315d733d2), [f56386e](https://github.com/sirtimbly/coleo/commit/f56386e91618e9bee3ff2fa3962e51c9f3322962))


### Code Refactoring

* **web:** mail ui selection and modals ([bfc4716](https://github.com/sirtimbly/coleo/commit/bfc4716c559aa30ef59136b549c04a529bb67c5a))

## [0.4.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.3.0...coleo-v0.4.0) (2026-07-22)


### Features

* add brain model configuration and task coordination updates ([#36](https://github.com/sirtimbly/coleo/issues/36)) ([6f0d342](https://github.com/sirtimbly/coleo/commit/6f0d3425878307c5e7d5097f608b806456244079))
* **api:** add arm status history endpoint ([c1c4bd7](https://github.com/sirtimbly/coleo/commit/c1c4bd7969fd5a7eb37f036d562cfa5c11c34767))
* arm interrupt ([343e2d6](https://github.com/sirtimbly/coleo/commit/343e2d682078e20e4d5455909b7683c49f04a7dd))
* **brain:** apply bug priority responses ([bcfbe4d](https://github.com/sirtimbly/coleo/commit/bcfbe4dc5afa430bbd541491436c36c0e31eb071))
* **nats:** consume status history events ([8b1d07c](https://github.com/sirtimbly/coleo/commit/8b1d07cf9ee553417ae1020384e52fe670484922))
* **tasks:** add blocked task review workflow ([bbe82a1](https://github.com/sirtimbly/coleo/commit/bbe82a168e2b621da64a5979b3ab07cd7ed979d3))
* **tasks:** regenerate queue from project plan ([439a793](https://github.com/sirtimbly/coleo/commit/439a793f5e3f0b83db498c657de3bddeb1351b50), [42497ae](https://github.com/sirtimbly/coleo/commit/42497aea9644610b6410775ed6c98e17a348e6f6))
* **vector:** backfill completed tasks ([a7d5c08](https://github.com/sirtimbly/coleo/commit/a7d5c089953796886286bf496ddd91548a4da89d))
* **vector:** embed complete status events ([aed0259](https://github.com/sirtimbly/coleo/commit/aed0259b96a8daf36d6db7b83371922aa8c8a571))
* **web:** add status history search page ([c8ac126](https://github.com/sirtimbly/coleo/commit/c8ac126d5cb6666f558422ad71cab0e35a577e9b))
* **web:** add task burndown analytics ([81fcd10](https://github.com/sirtimbly/coleo/commit/81fcd106c91ab1862d90a2300a58ceb61d7d7c7b))
* **web:** add task regeneration dialog ([3493049](https://github.com/sirtimbly/coleo/commit/3493049d1ef58261d96222604f0bb6b3681891f2))
* **web:** add task to arm in garden ([cda9de6](https://github.com/sirtimbly/coleo/commit/cda9de634bbbfdf9e74915e8a197827d2f3ac35f))
* **web:** expose task workflow controls ([0ce6345](https://github.com/sirtimbly/coleo/commit/0ce63457d5c098d49694d05d766d431d098ae296))
* **web:** link notable events to history search ([7cddf2d](https://github.com/sirtimbly/coleo/commit/7cddf2da1c6a03984c9932f1ba4015e786aecf93))


### Bug Fixes

* **brain:** advance past completing tasks ([3b89984](https://github.com/sirtimbly/coleo/commit/3b899848feccb28afa1fea15a7f6ffd0edacdce0))
* **brain:** default to gpt-5.6-luna ([31de47c](https://github.com/sirtimbly/coleo/commit/31de47cb81f18f1a65006ee3716876e1aa86395b))
* **brain:** route task approval mail correctly ([40b9d33](https://github.com/sirtimbly/coleo/commit/40b9d332c9ba964f865de9e95599df0cf6d0f435))
* exclude archived bugs from stats ([f7f8e6e](https://github.com/sirtimbly/coleo/commit/f7f8e6e3a1ef78ba47e9ce75e2ec3afc7e3c4f51))
* **release:** build package before publishing ([#30](https://github.com/sirtimbly/coleo/issues/30)) ([9067a8d](https://github.com/sirtimbly/coleo/commit/9067a8df550517893c2c2421bb50ec9f1d4654c8))
* **release:** match npm trusted repository ([#34](https://github.com/sirtimbly/coleo/issues/34)) ([a5deb3c](https://github.com/sirtimbly/coleo/commit/a5deb3cdfa551d274d9472e1b1f307426b686a46))
* **release:** normalize cli bin metadata ([#35](https://github.com/sirtimbly/coleo/issues/35)) ([778a2cf](https://github.com/sirtimbly/coleo/commit/778a2cfcc8243abe5bfa0256a94e9947ddba6b47))
* **release:** preserve executable cli bin ([#32](https://github.com/sirtimbly/coleo/issues/32)) ([4730f74](https://github.com/sirtimbly/coleo/commit/4730f7496b9c743104bb9c7db4c5c7d40d751b54))
* **release:** retain npm bin entry ([#33](https://github.com/sirtimbly/coleo/issues/33)) ([7ca9b12](https://github.com/sirtimbly/coleo/commit/7ca9b12b47a0f0c723cfacdc12e45f5d525d87d4))
* restore brain workflows and burndown timestamps ([002a9a1](https://github.com/sirtimbly/coleo/commit/002a9a1027003372124a3d8ea3d3caf8a755d3f2))
* **tasks:** preserve phase context in descriptions ([a633a8a](https://github.com/sirtimbly/coleo/commit/a633a8a6a7b00859c407d6e563bdcb1d21f04d65))
* **tasks:** preserve resumable and completed work ([38965c0](https://github.com/sirtimbly/coleo/commit/38965c02a8e34c4b0f9c3ad122a073e43a6a2738))
* **web:** preserve task editor theme on focus ([054eff7](https://github.com/sirtimbly/coleo/commit/054eff77355b623f1a4ee9efceb92f3de19c6d48))

## [0.3.0](https://github.com/sirtimbly/coleo/compare/coleo-v0.2.0...coleo-v0.3.0) (2026-07-17)


### Features

* Adapt messaging page style to Viewer and Tasks pages ([096b36d](https://github.com/sirtimbly/coleo/commit/096b36dbc7a4cc1694a476c3ed2eb22ce047538a))
* Add arm configuration templates and preset loading ([93006c0](https://github.com/sirtimbly/coleo/commit/93006c046d2ff0fd51b9a0dc0fb141d0a4d1c840))
* add bug archiving/filtering feature ([fc4e7f7](https://github.com/sirtimbly/coleo/commit/fc4e7f715be46a2cb91d851ca90546e57efd51bc))
* Add bug tracking system with priority escalation and resolution workflow ([476ee70](https://github.com/sirtimbly/coleo/commit/476ee70dc91d0edb096c0f925c779a79844ebfa8))
* Add comprehensive infrastructure health tracking and monitoring ([4f7cc6e](https://github.com/sirtimbly/coleo/commit/4f7cc6ee11f9e453855c627986be4677d8cc25d7))
* Add documentation sync and email-to-docs workflow ([8bc7d99](https://github.com/sirtimbly/coleo/commit/8bc7d9938757ac8642b06bad5dbae4b9475f2103))
* add embedding generation service with OpenAI and local model support ([8073569](https://github.com/sirtimbly/coleo/commit/8073569b1fd10a0f2458be9edd690491418da042))
* Add exploration-first workflow, discovery summarization, and debug CLI ([81ddee8](https://github.com/sirtimbly/coleo/commit/81ddee80b72b65e3f669b7df597abda562c03080))
* Add file watching system for arms ([7554583](https://github.com/sirtimbly/coleo/commit/75545834636fb7f5a02016e28c5766685f17975f))
* Add JetStream migration plan and prepare for event sourcing ([6176faf](https://github.com/sirtimbly/coleo/commit/6176faf3e2f6f7fe4751441108fd507fbce6c9af))
* add NATS JetStream status events consumer ([a566585](https://github.com/sirtimbly/coleo/commit/a566585908a775d9271d68d4b3a594ae4e2f0e65))
* add Qdrant integration for vector storage ([82b675f](https://github.com/sirtimbly/coleo/commit/82b675f76c312c57b8a053ad3d337a08d9b963dc))
* **api:** add status-reports routes and enhance mail tracking ([3f794fe](https://github.com/sirtimbly/coleo/commit/3f794fe9d72a19a3bba5006f2d71bd1a528b6a1a))
* **api:** notify brain when task is deleted and update confirmation dialog ([00443ea](https://github.com/sirtimbly/coleo/commit/00443ea886c9d31b24736e0ac4a3f361c76036b8))
* **api:** use config defaults for harness, provider, and model when creating/spawning arms ([5bcb963](https://github.com/sirtimbly/coleo/commit/5bcb9637672208e90890c189ca0586a21153dbe9))
* arm viewer shows messages ([9c22926](https://github.com/sirtimbly/coleo/commit/9c22926916fe678c6a874b05012a80008e31dc68))
* **brain:** add automations config with refactor large files deduplication ([5e627a2](https://github.com/sirtimbly/coleo/commit/5e627a2a3ff9df306102e0a8936a02996703d758))
* **brain:** add event-window based arm health monitoring ([96b9024](https://github.com/sirtimbly/coleo/commit/96b9024bdba87f1761ee3f6633e302b4f442a99f))
* **brain:** Add grace period for autonomous arms and document state machine ([3b4b60b](https://github.com/sirtimbly/coleo/commit/3b4b60b4cb259d95210de9ee9d2d2b36482304f2))
* **brain:** Add smart status report forwarding logic ([6c5cced](https://github.com/sirtimbly/coleo/commit/6c5cced2541129bac917a0736f701f074d0ba69f))
* **brain:** auto-create commit task when tasks are completed ([d1f9776](https://github.com/sirtimbly/coleo/commit/d1f9776bcdc1042551b2d8c14685cf29d7ed9b21))
* **brain:** create skeleton modules for brain.ts extraction ([#9](https://github.com/sirtimbly/coleo/issues/9)) ([1b81ddf](https://github.com/sirtimbly/coleo/commit/1b81ddfc6de596ad0f8a07bc2642aa36de453618))
* **brain:** detect and handle silent task completions ([b2a0eff](https://github.com/sirtimbly/coleo/commit/b2a0eff99a3853ac8cce1ceeb5dcdfb079a38580), [b127f61](https://github.com/sirtimbly/coleo/commit/b127f612cd19e305ed468aef0650dbd6496a181e))
* **brain:** detect and handle silent task completions ([#8](https://github.com/sirtimbly/coleo/issues/8)) ([92c540e](https://github.com/sirtimbly/coleo/commit/92c540ed236e435c62db590a5e6234da99930bf8))
* **brain:** implement stopping point detection and automated branch/PR workflow ([3f449c9](https://github.com/sirtimbly/coleo/commit/3f449c93e15750ba8ed21099d38e42e4aa2a6c8f))
* **brain:** integrate claims system to prevent file conflicts ([162c38c](https://github.com/sirtimbly/coleo/commit/162c38c6f16244d805d5923b9f30990562f72a51))
* **brain:** Subscribe to arm events for real-time activity tracking ([a5d277a](https://github.com/sirtimbly/coleo/commit/a5d277a16f2dfefc03b4ddbe60ff9f5e3ad7219f))
* **cli,brain:** arms dashboard enhancements and test improvements ([5574707](https://github.com/sirtimbly/coleo/commit/557470794568e681c4a7d089edde57ff38077285))
* **cli:** add arms dashboard help and focused controls ([40cbe78](https://github.com/sirtimbly/coleo/commit/40cbe78d1af249b498ea1dbfa589148b78e34488))
* **cli:** add arms dashboard TUI ([89a9de9](https://github.com/sirtimbly/coleo/commit/89a9de99eb95558356961c4865227256c3669b25))
* **cli:** add bugs CSV export/import commands and enhance arms dashboard ([fe9e837](https://github.com/sirtimbly/coleo/commit/fe9e8374533a5056106eaac7677efaae04275f3d))
* **cli:** improve arms dashboard sidebar UI layout ([b85c399](https://github.com/sirtimbly/coleo/commit/b85c3991f547291d9931eb048e1ffa7fdd39dc76))
* **db:** Add SQLite state migration - replaces JSON file storage ([f4b6d94](https://github.com/sirtimbly/coleo/commit/f4b6d949511a0322b0273380bf06b6c6ec13ad71))
* default arm templates with names ([6c7c6f4](https://github.com/sirtimbly/coleo/commit/6c7c6f4e63d77c394ebb431975b3b75afc0f1bbc))
* discovery grid ([567059e](https://github.com/sirtimbly/coleo/commit/567059e6dbfac23b7beef38be378c4e9f07f1a35))
* Enhanced messaging interface with real-time alerts, keyboard shortcuts, and bulk operations ([ebd8337](https://github.com/sirtimbly/coleo/commit/ebd83376a530faeef9e0c708d2c5cb52c3aa1341))
* escalation logic when bugs block tasks ([0cf4a9b](https://github.com/sirtimbly/coleo/commit/0cf4a9bdb902f8624702e11f62bf65db2480a4ca))
* extract MCP resources and add task progress visualization ([364b566](https://github.com/sirtimbly/coleo/commit/364b566a50be1667e36b930f874f27d0f9da70ee))
* **garden:** add 3d scene explorer ([b55e9ed](https://github.com/sirtimbly/coleo/commit/b55e9ed866ee4f07713af9cbe1b1c390a21e734f))
* **harness:** add model resolver with automatic fallback ([9307e5f](https://github.com/sirtimbly/coleo/commit/9307e5f870c59f302f794b2f7b94986f305f785c))
* **harness:** enhance arm-agent and OpenCode API integration ([dd35330](https://github.com/sirtimbly/coleo/commit/dd3533075f2cc2402bfb710b8dc4dcfb5b9c061c))
* **harness:** implement smart session recovery for TUI harness ([a42fbb3](https://github.com/sirtimbly/coleo/commit/a42fbb3bd8e4396071e8747025b2b9a088c38e84))
* Implement core JetStream event sourcing infrastructure ([5919ca2](https://github.com/sirtimbly/coleo/commit/5919ca2235b29d7bd9ffeb5e964fffe69b3cb3ad))
* Implement JetStream event publishing in harnesses ([be89d7e](https://github.com/sirtimbly/coleo/commit/be89d7eba59d502d7e22eefd08ebfa9829ceae33))
* implement Qdrant status history search for Phase 2.8 ([7abc54e](https://github.com/sirtimbly/coleo/commit/7abc54e45e97fdd9960856b2b9d618f9600f2a89))
* implement robust fractional indexing for task ordering ([26bf045](https://github.com/sirtimbly/coleo/commit/26bf04571ab81b4fe48e170367137925c9bfe048))
* implement Search API with hybrid query support ([7aa8dff](https://github.com/sirtimbly/coleo/commit/7aa8dffcb751c8a346af2adbfc732606765d8333))
* Implement state reconstruction functions for event sourcing ([62c92a9](https://github.com/sirtimbly/coleo/commit/62c92a9ed8b32b359a0840d76af0f85c383f35dc))
* implement task deletion handler for project plan cleanup ([57b7ae4](https://github.com/sirtimbly/coleo/commit/57b7ae484093acf6d760fee50212e59f336f3190))
* Interactive arm spawn with template selection ([ce959f4](https://github.com/sirtimbly/coleo/commit/ce959f4dfc9ba479de029957e55497331d224133))
* **mcp:** improve arm onboarding workflow and add debug logging ([1eabed6](https://github.com/sirtimbly/coleo/commit/1eabed6c176a3d9a2b14fda7543d599407087751))
* messages reload after sending ([1ab28d0](https://github.com/sirtimbly/coleo/commit/1ab28d03b1c3d881d5ab0a4c437e5d68a09ea202))
* **messaging:** Add reply support and fix messaging issues ([49e8fc1](https://github.com/sirtimbly/coleo/commit/49e8fc1e6137ad1d4b1e2e8751cbfb200b9a4edd))
* **messaging:** Add sent and archive message support ([2b07b34](https://github.com/sirtimbly/coleo/commit/2b07b3410c6bc0185c62f841d7481be2ed6d25df))
* new tasks grid ([907f9ea](https://github.com/sirtimbly/coleo/commit/907f9ea243c5602304c0433c11be7a6d98f81ffb))
* notify on blocking bugs ([a95a1df](https://github.com/sirtimbly/coleo/commit/a95a1dfc14a84d641540f21f833e0e09f614267d))
* **observatory:** Add Mail page and navigation for human-agent email communication ([6dbb07f](https://github.com/sirtimbly/coleo/commit/6dbb07fb2bd6fdbcabf7ce92012bd41026f50b20))
* Reduce API server verbosity ([07272d8](https://github.com/sirtimbly/coleo/commit/07272d856034b1dc68f3a96fe9f27a99e0076794))
* **regression:** add arm-recovery scenario ([34a2eba](https://github.com/sirtimbly/coleo/commit/34a2eba0d4d95f0f8820f2519651f20f6ece81d4))
* **regression:** improve test cleanup and add integration script ([0ea95ec](https://github.com/sirtimbly/coleo/commit/0ea95ec6255c844b4742a7657896238b297ebb93))
* **release:** automate npm publishing ([#29](https://github.com/sirtimbly/coleo/issues/29)) ([9d3e53a](https://github.com/sirtimbly/coleo/commit/9d3e53aff0c0b174c64f169e4b4ec4e3cc1e0b6e))
* screenshots ([c8dc5fd](https://github.com/sirtimbly/coleo/commit/c8dc5fdf27dafdd6bf1e4c9dfd581313608f1a03))
* task progress and blocking ([1763d1a](https://github.com/sirtimbly/coleo/commit/1763d1a86fdd69b93300cae06d6f09041f551dbd))
* **tools:** add custom OpenCode tools for dev server and test control ([9294902](https://github.com/sirtimbly/coleo/commit/9294902a79773fa3020669f6849cbfa13b0dda34))
* unified grid page ([6c479fe](https://github.com/sirtimbly/coleo/commit/6c479fe1b554b177e6e58e55f2008161f9a44e35))
* **web:** adapt mail and viewer for workspace panes ([1e5d868](https://github.com/sirtimbly/coleo/commit/1e5d86882b6876039aee276741d8267379f44032))
* **web:** add golden workspace shell ([6270e15](https://github.com/sirtimbly/coleo/commit/6270e15d6508f401cf9e80c3cf6aa8119726a916))
* **web:** add StatusReportsPage and refactor TasksPage ([cdfe1a3](https://github.com/sirtimbly/coleo/commit/cdfe1a3145046ff4565c51d1fc67efe190afb640))


### Bug Fixes

* activity tracking matches better ([90acf68](https://github.com/sirtimbly/coleo/commit/90acf687edb45357ca9f1794da9fb8a22f8dc423))
* add missing MessageType variants for task_acknowledge and task_validate ([7590a48](https://github.com/sirtimbly/coleo/commit/7590a4849b6c05de31d64d0907914755058e0d5c))
* Allow spawn endpoint to auto-create arm records ([bf6c8e0](https://github.com/sirtimbly/coleo/commit/bf6c8e04d12eb5f8ee9ee5a1495b99e1f7f09b75))
* **api:** update sort_order when reordering tasks ([01a1b08](https://github.com/sirtimbly/coleo/commit/01a1b08fd0636f8de36c38a839ffd4f95e251aae))
* arm status ([c95c1cc](https://github.com/sirtimbly/coleo/commit/c95c1ccb5d40fd183e8261b0e7d1a7f792981445))
* brain arm spawn model templates ([bde3f36](https://github.com/sirtimbly/coleo/commit/bde3f36817922befc2d05bbce5d1cb18c71c2daa))
* Brain status now reports accurate arm count from database ([42c1b5c](https://github.com/sirtimbly/coleo/commit/42c1b5c407f239fb73d54ec8b439759c9366d7f2))
* brain status tracking ([5076ff1](https://github.com/sirtimbly/coleo/commit/5076ff1a78cdd65faee149294eebce02aae5554e))
* **brain:** remove misleading 'unverified' error messages when /api/status times out ([a514a62](https://github.com/sirtimbly/coleo/commit/a514a6297900e3782bb25f6f377cd5a4d38cd866))
* **brain:** Respect state machine when determining arm idle/busy ([696133c](https://github.com/sirtimbly/coleo/commit/696133cf159397d71f67dac2f5887a82bc3ad2f5))
* change default dir add templates ([ff7ec4a](https://github.com/sirtimbly/coleo/commit/ff7ec4a50795ee0e36239a8947b1fb7c3f3d4124))
* **cli:** preserve arm detail buffers when switching views ([95037f7](https://github.com/sirtimbly/coleo/commit/95037f77523a652ed2b3aee0d2d30a7b8ec63ded))
* **db:** remove invalid indexes from FTS search migration ([2fbef17](https://github.com/sirtimbly/coleo/commit/2fbef179d5a65da96ca275e08eabdc09d16439e1))
* dupe db ([e2fce15](https://github.com/sirtimbly/coleo/commit/e2fce150eb65982e4f9338e1abe03969a9f8f9ae))
* email processor llm ([922b2e8](https://github.com/sirtimbly/coleo/commit/922b2e80e420b5a6f738576f39521908a460e547))
* Handle archive subdirectories when listing archived messages ([f259895](https://github.com/sirtimbly/coleo/commit/f259895ecf5f3ddb491f03085860b5c035901906))
* **harness:** enforce fresh isolated opencode sessions per arm ([cd99162](https://github.com/sirtimbly/coleo/commit/cd991628c09137a62eca7dd9a4c376600e265607))
* **harness:** prevent NATS payload exceeded errors in arm logs ([b4b16fa](https://github.com/sirtimbly/coleo/commit/b4b16faf43af27cfe8a4b7544f59e676abf5f938))
* **harness:** prune only stale sessions for the same arm ([b9c98e3](https://github.com/sirtimbly/coleo/commit/b9c98e34e5b81bfa3858db142edcdb82ec89fc16))
* **harness:** select session immediately after creation ([49c1ba8](https://github.com/sirtimbly/coleo/commit/49c1ba88f63d0ffa4eec66b4b850883a58d89ec8))
* Include port in arm API responses ([5975a42](https://github.com/sirtimbly/coleo/commit/5975a42e6a9cdbd2d0bcb8a9293d46847ab22d44))
* **mcp:** add heartbeat tool and fix TypeScript errors ([8b44e50](https://github.com/sirtimbly/coleo/commit/8b44e50641505809f862e536cd34df24c4a58a3d))
* **mcp:** notify brain when bug is resolved/closed ([9f9412a](https://github.com/sirtimbly/coleo/commit/9f9412a988630373945f48307b3bd937b9a1fd3d))
* migration tasks ([a6e7a6f](https://github.com/sirtimbly/coleo/commit/a6e7a6f85592fc85f7f29bea1bc84fdaa218ebd9))
* Prevent CLI commands from hanging ([5653710](https://github.com/sirtimbly/coleo/commit/5653710dee665087920d960c1dd9273c1e6b1146))
* prevent infinite validation task loops and modularize MCP tools ([77ff325](https://github.com/sirtimbly/coleo/commit/77ff32583c608110bbaf99bd4dbff6847788173b))
* Reload messages after archiving ([b2ee53d](https://github.com/sirtimbly/coleo/commit/b2ee53d5b2ca9aa998f4444d7cf283d17a7d6323))
* Resolve JetStream and event stream connection issues ([a3534a2](https://github.com/sirtimbly/coleo/commit/a3534a2f447242651eb948945ce45f64809f6eda))
* Resolve TypeScript compilation error in arms routes ([392404f](https://github.com/sirtimbly/coleo/commit/392404fbba3b956af326e7d2131121f949c720e1))
* Session isolation test and README documentation ([e37f6e3](https://github.com/sirtimbly/coleo/commit/e37f6e330c8eec186037558725ab9d233b8e33ba))
* task creation column mismatch ([62b5c2e](https://github.com/sirtimbly/coleo/commit/62b5c2ea0fc23656fb2b2b7316dd9a6ba4a556ef))
* task tests and initial prompts ([c66b71b](https://github.com/sirtimbly/coleo/commit/c66b71ba07927edb4e0c2fb42344e8fe40c4d24f))
* **tasks:** reorder using neighbor-based order keys ([36e7d3b](https://github.com/sirtimbly/coleo/commit/36e7d3b47ecdd732b6a3c95daa9e92d9ba91e363))
* template files ([f494e6c](https://github.com/sirtimbly/coleo/commit/f494e6cf6ef992b8a5e4cbcabf24375d2421e627))
* templates and init process fixed ([d73e8e3](https://github.com/sirtimbly/coleo/commit/d73e8e31b47033a67c3366ae3769ec0bac4b4f79))
* tests ([c9c3d85](https://github.com/sirtimbly/coleo/commit/c9c3d850f08a8b9111f02b0dffb1f1b64ac497e4))
* **tests:** Use non-dev API key in auth tests ([8e2c061](https://github.com/sirtimbly/coleo/commit/8e2c061d639b4d4ca41f5bc8d897d644cf40586b))
* typecheck warnings and errors ([5acabb5](https://github.com/sirtimbly/coleo/commit/5acabb51256291eb9848c61daaa4c0833d1cfbce))
* **web:** minor TasksPage improvements ([55c5968](https://github.com/sirtimbly/coleo/commit/55c5968afb03fb6323e74cc63427384713feba37))
* **web:** restore task and bug creation modals ([701f92c](https://github.com/sirtimbly/coleo/commit/701f92c9bcc81ae1e6d14ec7d1805edc4e276827))
* **web:** stabilize discussion markdown keys ([3a53cd7](https://github.com/sirtimbly/coleo/commit/3a53cd7c152da6767548ee2ad5e8b26d4277bef1))
* Wire up archive API and show archive count ([6ceccc1](https://github.com/sirtimbly/coleo/commit/6ceccc1048f02b020516673ee6c7af9809224fe4))

## License Change Dates

| Version | Change Date | Change License |
|---------|-------------|----------------|
