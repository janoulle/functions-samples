# Firebase first-generation function samples

This historical personal fork started as the public Node 8 sample snapshot.
The security refresh uses the maintained first-generation implementations from
Firebase upstream commit `0b79cb3ea689504a2b00c71032f01312b3390d6d`.
Git ancestry confirmed no owner-specific commits. Existing sample paths stay
at the repository root where a maintained counterpart exists. Retired examples
remain recoverable from the original `6db4e8f4c63f69f42e14879cee44c6106924b521`
revision and Git history. No cloud function or stored record has been deleted.
The historical default-branch name is not the runtime version.

## Setup and validation

Use Node 22.24.0 and pnpm 10.34.6. The root is one workspace. Use a clean,
frozen install with lifecycle and pnpmfile hooks disabled:

```sh
pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
pnpm run compile:samples
pnpm run test:samples
```

The security sweep runs these commands only on disposable hosted runners.
Compilation and reviewed offline tests run as an unprivileged process with
kernel networking disabled and no provider credential environment. The online
database test is not selected. Separate OSV and RetireJS checks cover supported
lock formats and copied browser libraries. Whole public databases are downloaded
before the read-only, network-disabled scan. No source or unknown dependency
names are submitted to an online scanner.

The two image examples use Node's standard promisified execFile API with the
shell disabled. They no longer require the obsolete child-process-promise /
cross-spawn chain. Image inputs use fresh private temporary directories and fixed local basenames.
Cloud object keys are kept literal; parent segments are not normalized into a
different storage prefix. Cleanup runs on success and failure. Child output is
not included in error messages. EXIF contents are not written to logs. Resend 6.50.0 replaces
its older bundled rendering graph; transitive override floors require real
consumer tests and a clean audit. Provider use and external binaries still need
separate verification before deployment.

## Scope and deployment limits

This refresh contains first-generation examples only. It does not add the
upstream's unrelated new AI, second-generation, Dart or Python demonstrations.
No imported issue-closing or dependency-writing schedule is enabled. The owner's
existing weekly sweep handles recurring repository review.

Examples are not production-ready applications. Before deploying an individual
example, review its current provider setup, authentication, credentials, data
handling, limits, costs, external program versions and recovery procedure.
Repository tests do not establish a deployed runtime patch or prove that an
existing function has been upgraded. Do not deploy the whole tree or create
cloud resources to validate a source change. No deployment, billing-plan change,
credential creation or live API use is part of this security work.

## Maintained first-generation examples


This folder contains examples for 1st gen functions. Note that 2nd gen functions are available and the recommended platform for Cloud Functions for Firebase.

See each retained example’s README for its provider-specific setup.
The existing 72-hour package maturity guard remains enabled. The newer email
SDK release was too recent for that guard; the selected 6.50.0 release was
published on 18 December 2026. Its real text-payload API is checked with mocked
transport and synthetic addresses. No email is sent by this check.


The authenticated API and image-maker pages serve pinned local jQuery 3.8.0
copies. Hosted checks compare their bytes and license with the locked public
package. Synthetic desktop and mobile browser checks exercise actual message,
image and profile code. Remote Firebase, Okta, image and style services are
excluded or mocked. These checks do not establish live sign-in, provider UI
layout or cloud image generation. Message and profile fields are inserted as
text. The image UI constructs DOM nodes and accepts only its own image routes.
Other external web dependencies require separate review; the lockfile and
copied-file scans alone do not cover them.

The hosted browser tests run as a non-root process in an official, digest-pinned
[Playwright container](https://playwright.dev/docs/docker). Kernel networking is
disabled, the source is read-only, and only synthetic screenshots can be written.
No sandbox-disable option or provider credential is passed. The CDN check also
downloads the four remaining explicitly named public browser scripts as data and scans
those snapshots offline. Rolling URLs and unidentified bundled components remain
a coverage limit; a scan result is not a provider sign-in or deployment test.


The historical Material Design Lite 1.1.3 CDN address returned HTTP 404. The
11 affected sample pages now use local copies of the last published 1.3.0
release and their existing color themes. The source package integrity, copied
bytes and Apache license are checked. This is an archived UI toolkit, not a
claim of active upstream support. Browser checks exercise its real button and
form behavior in the two jQuery examples. Other sample flows and provider-hosted
sign-in widgets remain outside that rendered coverage.


The Okta example references widget 7.55.0 with browser integrity checks, replacing
the 4.1.1 bundle that contained affected jQuery, Handlebars and Underscore copies.
The consumer uses the current callback/token shape and `showSignIn` API. It keeps
PKCE enabled, keeps the sample's Classic Engine explicit, and does not change an
Okta tenant. Token exchange rejects redirects and requires HTTPS outside a local
emulator. Provider policies, registered redirect URLs, authorization-code support,
MFA and live Firebase token exchange need a separate deployment review. The
synthetic test constructs the real widget, checks its current API, and stubs its
provider-facing sign-in method; it is not a live authentication test.

Upgrade references: [Okta widget upgrade guide](https://developer.okta.com/docs/guides/okta-sign-in-widget-upgrade/)
and [supported Classic Engine API](https://github.com/okta/okta-signin-widget/blob/master/docs/classic.md).


Additional static findings are being addressed in this candidate. Demo auth
encodes its fixed-host path input and rejects redirects, validates body types,
and logs status instead of credentials or tokens. OAuth error responses use
generic plain text. Sheets/presence diagnostics avoid raw provider or database
content. These changes do not create production authentication, rate limits,
provider accounts or a deployment; the sample-retirement decision remains open.

The image example rejects malformed JSON and excessive work before native
canvas allocation. Ray requests allow 1 to 8 tracers with integer depths from
1 to 27. Spark requests allow 1 to 4,096 finite values with bounded magnitude;
zero and signed series keep finite drawing coordinates. The page shows the
same limits and supports recovery after invalid input. These per-request
limits do not provide aggregate rate limiting or a provider spending cap.

The EXIF page inserts file names and metadata as text, rejects unsafe download
URLs, and uses the documented
[Storage getDownloadURL method](https://firebase.google.com/docs/reference/js/v8/firebase.storage.Reference#getdownloadurl).
It disables upload selection while a request is pending and allows retry after
failure. Synthetic desktop/mobile stories exercise the actual page with mocked
Storage and Database responses. They do not upload a real photo, authenticate
with Firebase, or establish deployed access rules.

The blocking-auth example compares the complete email domain, not a substring.
The EXIF serializer uses standard JSON string encoding for metadata fields.
Offline regression tests cover deceptive email domains, repeated quotes and
backslashes. The optional online Firebase test now compares parsed URL origins;
it remains excluded from hosted validation and has not accessed a live database.
