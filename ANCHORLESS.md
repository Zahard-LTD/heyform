# HeyForm 3.0.8-r2, as served on forms.anchorless.io

This branch is the complete source of the modified HeyForm that runs on `forms.anchorless.io`, offered under the
AGPL-3.0 (section 13), like HeyForm itself. It is HeyForm v3.0.8 (`3a09d17f079c72f22677976ba0d46d3ebff778f6`),
modified on 22 December 2026:

- an ending's "Redirect on completion" works, with the answers in the address
  (`{{field:<id>}}`, `{{field:<id>.firstName}}`, `{{hidden:<name>}}`), and in a frame it asks the page around it to go
  there (`packages/form-renderer/src/utils/redirect.ts`);
- rules can read a country question (`packages/answer-utils/src/validate-condition.ts`);
- 25 more countries and territories (`packages/form-renderer/src/consts/country.ts`);
- newer versions of vulnerable dependencies (`pnpm-workspace.yaml`, `package.json`, `pnpm-lock.yaml`).

Build: `docker build -f Dockerfile.anchorless --target runner .`

Not affiliated with HeyForm. Original project: https://github.com/heyform/heyform
