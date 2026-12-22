# SEC-DEPS: dependency scanning

Evidence in the format of [area-security_evidence.pdf](../../sujet/area-security_evidence.pdf). Owner: Nicolas.

## Claim
A known vulnerability in a dependency of the server, the web client or the mobile client becomes visible on the
contribution that brings it, blocks that contribution when it is HIGH or CRITICAL, and reaches the team within a
day when it is disclosed after the merge.

## Attack scenario
- **Attacker**: anyone who knows a public vulnerability (CVE or GitHub advisory) in a package we use. They start
  from outside: no access to our code or servers.
- **Target**: the server and its database (tokens, accounts), the web client in the user's browser, the mobile
  client on the phone.
- **Action**: exploit the vulnerable package through the product, for example a prototype pollution reached
  through a request body, or a template injection.
- **Impact without the protection**: nobody on the team reads the advisories of about 770 packages (343 server, 339 web, 90 mobile). A vulnerable
  version is merged without anyone noticing, and stays in production until an incident reveals it.

## What is scanned

| Part | Lock file | Packages | Scanned by |
|---|---|---|---|
| Server | `apps/server/package-lock.json` | npm, development tools included | Trivy |
| Web | `apps/web/package-lock.json` | npm, development tools included | Trivy, and `npm audit` in the web job |
| Mobile | `apps/mobile/pubspec.lock` | Dart and Flutter (pub.dev) | Trivy |

Development tools are scanned too: they run on our machines and on the CI runner, with access to the repository.

## Reproduction

### A. The current report
Every run of the **Dependencies** workflow keeps the full report as the `dependency-report` artifact (90 days).
Locally, from the root of the repository, with Docker only:
```
docker run --rm -v "$PWD:/src" -w /src aquasec/trivy:0.77.0 fs --scanners vuln --include-dev-deps --skip-dirs poc --ignorefile .trivyignore.yaml --show-suppressed .
```

### B. Provoke the threshold live
On a throwaway branch, add a version of lodash with a known HIGH vulnerability (CVE-2021-23337, command injection
through `_.template`, fixed in 4.17.21):
```
git switch -c demo/vulnerable-dependency
cd apps/web && npm install --save-exact --package-lock-only lodash@4.17.20 && cd ../..
git commit -am "demo: vulnerable dependency" && git push -u origin demo/vulnerable-dependency
```
Expected: the **Dependencies** check of the branch fails on `CVE-2021-23337`, and so does `npm audit` in the web job.
Delete the branch afterwards.

## Observed evidence (22/12/2026)
Before the Trivy job existed, the same lock files were checked by hand:

| Part | Tool | Result |
|---|---|---|
| Server | `npm audit` | 4 moderate, one root cause: esbuild through drizzle-kit (accepted below) |
| Web | `npm audit` | 0 |
| Mobile | OSV database (`api.osv.dev`), 90 hosted packages of `pubspec.lock` | 0 |

To add after the first CI run of this workflow: the link of the run and the summary line of the report.

## Protection
- **Automatic scan on every contribution**: [`.github/workflows/deps.yml`](../../.github/workflows/deps.yml), on
  every push and pull request.
- **Threshold**: HIGH and CRITICAL fail the check (`--severity HIGH,CRITICAL --exit-code 1`). MEDIUM and LOW are
  in the report, without blocking: they are read when the report is reviewed.
- **Daily scan** at 06:00 UTC, without any push: a vulnerability disclosed after the merge fails the scheduled
  run. GitHub sends an email for a failed scheduled run to the person who last changed its `cron` line.
- **Accepted findings**: [`.trivyignore.yaml`](../../.trivyignore.yaml). Each entry has its reason, what limits
  the risk, and an expiry date after which it is reported again.
- **The scanner itself is pinned by digest** (`sha256:6c905f…`, version 0.77.0): a tag can be moved to another
  image, a digest cannot. The scanner runs with access to the repository, so it is a dependency like the others.

## Most severe open finding
**GHSA-67mh-4wv8-2f99, esbuild ≤ 0.24.2, moderate.** When esbuild runs its development server, any website open
in the developer's browser can send it requests and read the answers, for example the source code it serves.

- Where: pulled in by `drizzle-kit`, the tool that generates our database migrations. It is a development
  dependency, absent from the production image (`npm ci --omit=dev` in `apps/server/Dockerfile`).
- Why it is accepted: we never start esbuild's development server; drizzle-kit uses esbuild only to read our schema
  file. The only fix npm offers is a downgrade of drizzle-kit to 0.18.1, older than the migrations we already have.
- Compensating measure: the entry expires on 31/01/2027, and is reviewed at each drizzle-kit release.

## Verification
To fill with the run of part B: the failed check on the demo branch, the identifier reported, and the green check
on `main` once the branch is deleted.

## Limits
- **Known vulnerabilities only.** A malicious package without an advisory (typosquatting, hijacked maintainer
  account) passes. The lock files and `npm ci` at least prevent an unreviewed version from being installed.
- **Android native libraries are not scanned**: Gradle has no lock file in this project, so the Android and
  Kotlin libraries pulled by the Flutter plugins are not read.
- **Container images are not scanned**: the base images (`node:22-alpine`, `nginx:1.27-alpine`) have their own
  vulnerabilities, outside our lock files.
- **The daily scan depends on the self-hosted runner**: while it is off, the run waits in the queue, and GitHub
  cancels it after 24 hours. Enabling Dependabot alerts in the repository settings would add a second channel that
  does not depend on it.
- **One database per tool**: Trivy and `npm audit` can disagree for a few hours after a disclosure.
