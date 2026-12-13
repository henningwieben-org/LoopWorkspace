# Photo carb draft for Loop

Implementation prepared for `henningwieben-org/LoopWorkspace` main at its pinned
Loop commit `c30b5c89b1dc4151628f33f1384dd4796eaeeec2`.

This is an experimental, unvalidated feature. It has not been built with Xcode,
tested on an iPhone, or validated for estimating carbs in real meals. Do not treat
the bundle as a ready-to-use medical release. Complete the simulator/device checks
below before considering use with a live pump, and review its suitability with
your diabetes care team.

## What it changes

In the standard **Add Carb Entry** screen, choose **Estimate carbs from photo**.
Take a picture or select one, add portion/weight/ingredient information, and
explicitly allow upload. The app displays an editable carb estimate, a possible
range (not a calibrated confidence interval), and assumptions. You must check the
amount and confirm that you reviewed it before copying it into the meal draft.

Then review Loop's amount, meal time and absorption time and tap **Continue** to
open the existing bolus confirmation screen. The photo feature does not save a
carb entry, compute insulin, deliver a bolus or communicate with your Omnipod DASH.
Existing Loop logic handles those actions after your usual confirmation. **Saving
carbs can affect automated insulin delivery even if you choose not to bolus.**

The feature is available for new entries in the standard carb-entry flow. Editing
existing meals, watch entry, and the optional Simple Meal Calculator are unchanged.
Photo results never choose an absorption time. A previous favorite selection is
cleared so it cannot bypass the usual large-meal warning; the meal draft's
absorption settings are preserved.

## Put it in your GitHub repository

The bundle contains `PhotoCarbs/` and three files under `.github/workflows/`.
Upload those paths preserving their directories to a new branch of your
LoopWorkspace fork. Review the diff before merging. The two build workflows have
one added step: `bash PhotoCarbs/apply.sh` after checkout and before customization.
The third workflow runs server tests and checks patch applicability without
secrets. No API credentials belong in the repository or GitHub Actions.

Alternatively, the supplied `LoopWorkspace-photo-carbs.patch` applies the whole
change in a clean checkout: run `git switch -c feature/photo-carb-review`, then
`git apply --check --whitespace=nowarn /path/to/LoopWorkspace-photo-carbs.patch`
and `git apply --whitespace=nowarn /path/to/LoopWorkspace-photo-carbs.patch`.
The whitespace flag preserves the literal context lines of the nested Loop patch.
Review, commit and push that branch through your normal GitHub workflow.

The existing GitHub build will apply `PhotoCarbs/loop.patch` inside the Loop
submodule before building. For a Mac/Xcode build, initialize submodules and run
`bash PhotoCarbs/apply.sh` once before opening LoopWorkspace.xcworkspace.
The script deliberately fails if the pinned Loop commit changes or the patch
does not apply. An upstream update needs a fresh review and rebase of this patch;
do not remove the check to force a build. Applying it twice also fails safely.

No changes to `.gitmodules` or submodule commit references are required. No
changes are made to OmnipodKit or Loop's insulin calculations or delivery limits.

## Set up the private estimation server

You need:

1. An OpenAI API project with billing and an API key. ChatGPT access alone does
   not configure this service. The [OpenAI Developers plugin](https://chatgpt.com/plugins)
   can help with API onboarding; alternatively use the [API quickstart](https://developers.openai.com/api/docs/quickstart).
2. A private Node.js 22+ server reachable from your phone at an HTTPS URL.
   `server/Dockerfile` is supplied for hosts that accept a Docker service.
3. A separate random service access token with at least 32 characters. Generate
   one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

Configure these as **server environment secrets**, not source-code values:

| Variable | Value |
| --- | --- |
| `OPENAI_API_KEY` | Your OpenAI project API key |
| `PHOTO_CARB_ACCESS_TOKEN` | Your random service token |
| `OPENAI_MODEL` | `gpt-6.3-astra` (configurable; verify availability in your API project) |
| `PORT` | `8080`, or the port required by your host |

From `PhotoCarbs/server`, run `npm start`. There are no npm dependencies to install.
For local development, copy `.env.example` to `.env`, fill it privately, and run
`node --env-file=.env server.mjs`. The service itself listens on HTTP; deploy it
behind your host's HTTPS termination. Do not expose its unencrypted HTTP port
publicly. The iPhone app accepts only HTTPS and refuses redirects.

Your host should forward `/estimate` to the Node process, allow JSON requests up
to 1.4 MB, use a 70-second proxy timeout, and disable request/response body logging,
caching and retrying POST requests. `/health` is a basic liveness endpoint; it
does not test OpenAI access. Use one service instance: the 30-attempt/hour limit
and one-active-request limit are in memory and reset on restart. Set an OpenAI
project spending limit/alert as appropriate; in-memory limits are not a billing
guarantee. Multi-user/multi-instance use requires proper per-user authentication
and persistent rate limits; this implementation is for one person's service.

In Loop's photo screen, enter:

- **Service URL:** `https://YOUR-HOST/estimate`
- **Service access token:** the value of `PHOTO_CARB_ACCESS_TOKEN`

The OpenAI API key stays on your server. Only the service token is stored in
the iPhone Keychain, accessible when unlocked, restricted to this device. The
service URL is saved locally. Use **Forget service settings** to remove both.
Do not paste either secret into chat or commit it to GitHub.

Each explicit Estimate request sends a resized JPEG and portion notes to your
server and OpenAI. Original photo metadata is not copied. No glucose, insulin,
therapy settings or pump identifiers are sent. The service does not save images
or notes or log upstream error bodies, and sets `store:false` on Responses API
requests. This is not a promise of zero retention by OpenAI or your hosting
provider; check [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)
and your hosting configuration before uploading. The camera/library may retain
the original according to iOS behavior; the feature does not delete library photos.

## Validation status and required checks

Automated service tests mock the AI provider and incur no API charges. Run
`node --test` in `PhotoCarbs/server`. Tests cover access control, image validation,
oversized requests, schema/range validation, upstream failures/refusals/incomplete
output and rate limiting. These tests establish transport behavior, not nutritional
accuracy. The patch has been checked against the pinned Loop source.

Before a live-pump build, use Xcode's simulator with simulated devices and verify:

- Compile the full LoopWorkspace scheme, run the existing Loop test suite and
  resolve all new diagnostics. Windows cannot run Xcode or SwiftUI tests.
- Enter a normal meal, open photo estimation and cancel. The original amount,
  time, description and absorption settings must remain unchanged, with no carb
  save or pump call. Repeat after accepting a draft but cancelling the meal.
- Test camera access on an iPhone, denied access, library selection and cancelling
  both pickers. Confirm photos/notes go only to the configured endpoint on Estimate.
- Test valid, empty, non-food, insufficient-portion and ambiguous-food photos;
  compare estimates with weighed portions/labels. There is no validated accuracy
  threshold or guarantee for this feature. A model can still produce a plausible
  but incorrect estimate despite its uncertainty prompts and range.
- Verify missing/wrong token, invalid URL, offline/timeout, redirects, refusal,
  malformed/over-limit output, cancellation during a request, and repeated taps.
  They must not fill a draft or send anything to a pump.
- Confirm changing the photo, notes or endpoint discards the old result. Editing
  reviewed grams must clear the review checkbox. Test locale decimal separators,
  zero, negative, nonfinite and greater-than-250-gram amounts.
- Accept a reviewed estimate and verify only the draft quantity changes. Repeat
  after selecting a favorite and changing absorption time, then wait for the next
  main-run-loop turn to ensure the favorite observer does not overwrite the amount.
- Verify Loop's existing large-meal warning still appears above its warning
  threshold. Continue must reach the existing bolus confirmation with the reviewed
  amount. No entry may be saved or bolus delivered from the photo screen.
- Test Omnipod DASH through the existing simulated pump path before any on-device
  validation. Nothing in this feature establishes live pump safety or meal accuracy.

## Disable or remove

You can keep entering meals manually without configuring the service. To remove
the customization from future builds, delete the **Apply photo carb draft feature**
step from both build workflows. A clean checkout will then build the original
Loop submodule. Do not reverse/apply patches inside a checkout with other edits.
