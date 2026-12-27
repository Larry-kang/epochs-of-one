# AI biography (Issue #56, Phase 2)

The optional death-record card is dark-launched. No external script, request,
or UI is used by default. Enabling the client requires both
`VITE_AI_BIOGRAPHY=true` and `VITE_TURNSTILE_SITE_KEY=<public site key>`;
the production gateway must separately authorize the canonical
`https://play.larrykang.com` origin, with its own PLAY feature flag.
Never put the private Turnstile secret or gateway credentials here. Preview/CI
uses a mock-only public value and intercepts all third-party requests.

The card sends only the generated fictional character name, seed, country
(unsupported ISO maps to OTHER), sex, birth year, death age, completed
education, relative final wealth quintile (birth-household quintile for
children without an adult rank), and up to eight grounded game event types.
Only events present in the simulation are mapped, except longevity derived
from age >= 85. Graduate is master's; the simulation does not distinguish
doctorate. Unsupported birth year or death age is not clamped into a false
historical fact. It never reads journal, epitaph, personal account data,
or indexes other local storage. The normalized payload is hashed into a
separate v1 localStorage cache key, without the one-use verification token.
Storage failures are nonfatal; the current response still displays.

The UI language is localized in all five supported languages; the gateway
biography is Traditional Chinese, as indicated before generation. Generated
text is inserted only via textContent. The card does not change game save,
RNG, ending or sharing. Verification/network errors and rate limits retain
the existing death record. The client does not retry or call a status
endpoint automatically. CSP explicitly allows only the gateway connect
origin and the Turnstile script/connect/frame origin.

## Verification

Default build:
```sh
pnpm build
pnpm exec playwright test tests/e2e/ai-biography.spec.ts
```

Opt-in mock build (shell syntax shown for CI/Linux):
```sh
VITE_AI_BIOGRAPHY=true VITE_TURNSTILE_SITE_KEY=mock-only-site-key pnpm build
E2E_AI_BIOGRAPHY=1 pnpm exec playwright test tests/e2e/ai-biography.spec.ts
```

The dedicated CI job never calls the real gateway or verification provider.
After Larry approves Phase 0 deployment, independently validate the real
canonical origin, hostname restriction, enabled gateway, one-use token,
and CSP with an explicit test request. Do not enable the production flag
before that authorization.
