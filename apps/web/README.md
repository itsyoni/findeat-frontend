# FindEat Business

Restaurant management dashboard for claimed restaurant owners and managers.

## Local development

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_API_URL` to the backend URL and add the Cloudinary cloud name and unsigned upload preset.
3. From the repository root, run `npm run web`.

Build with `npm run build:web`.

Official restaurant post creation intentionally remains in the mobile app.

## Public FindEat landing page

Run `npm --workspace apps/web run dev -- --host 127.0.0.1` from the monorepo root. The landing page
is at `/`, with shareable language URLs `/?lang=en` and `/?lang=he`.

The supplied TestFlight invitation and the confirmed Android Alpha links are
the defaults. Android testers join the Google Group, opt into closed testing,
then open the Play listing with the same Google account at every step. Set
`VITE_FINDEAT_PLAY_BETA_URL` to override the opt-in destination. Production
store URLs take precedence per platform. The optional public FindEat review and Instagram URLs
appear when configured.

Add real, localized portrait screenshots to `src/pages/landingCopy.ts` with
their intrinsic dimensions, alt text, and captions. Use a dish review as the
first screenshot for the hero and reserve subsequent images for the gallery.
Use native-resolution PNG or WebP for the discovery map and a saved collection.

Copy the relevant values from `.env.example` into `.env.local` for testing.
The landing page uses only Vercel Web Analytics. Enable Web Analytics in the
existing Vercel project and set `VITE_FINDEAT_VERCEL_ANALYTICS_ENABLED=true`
in its Production environment before the approved build. Leave it unset in
Preview and Development. Only the landing route sends page views. Referrers
and device breakdowns come from Vercel. The page does not send custom events
or load Matomo.
