function httpsUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? '')
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

const env = import.meta.env

export const landingLinks = {
  appStore: httpsUrl(env.VITE_FINDEAT_APP_STORE_URL),
  testFlight: httpsUrl(env.VITE_FINDEAT_TESTFLIGHT_URL) ?? 'https://testflight.apple.com/join/6Qnxhtv2',
  testFlightApp: httpsUrl(env.VITE_FINDEAT_TESTFLIGHT_APP_URL) ?? 'https://apps.apple.com/app/testflight/id899247664',
  playStore: httpsUrl(env.VITE_FINDEAT_PLAY_STORE_URL),
  googleGroup: httpsUrl(env.VITE_FINDEAT_GOOGLE_GROUP_URL) ?? 'https://groups.google.com/g/findeat-testers',
  playListing: httpsUrl(env.VITE_FINDEAT_PLAY_LISTING_URL) ?? 'https://play.google.com/store/apps/details?id=com.itsyoni.findeat',
  review: httpsUrl(env.VITE_FINDEAT_REVIEW_URL),
  instagram: httpsUrl(env.VITE_FINDEAT_INSTAGRAM_URL),
  playBeta: httpsUrl(env.VITE_FINDEAT_PLAY_BETA_URL) ?? 'https://play.google.com/apps/testing/com.itsyoni.findeat',
}

let matomoStarted = false

export function trackLandingPage() {
  if (matomoStarted || env.VITE_FINDEAT_MATOMO_ENABLED !== 'true') return
  const siteId = env.VITE_FINDEAT_MATOMO_SITE_ID?.trim()
  const base = httpsUrl(env.VITE_FINDEAT_MATOMO_URL)
  if (!base || !siteId || !/^[1-9]\d*$/.test(siteId)) return
  matomoStarted = true

  const endpoint = new URL(base)
  endpoint.pathname = endpoint.pathname.replace(/\/?$/, '/')
  endpoint.search = ''
  endpoint.hash = ''
  const analyticsWindow = window as Window & { _paq?: string[][] }
  analyticsWindow._paq ??= []
  analyticsWindow._paq.push(
    ['disableCookies'],
    ['setTrackerUrl', new URL('matomo.php', endpoint).href],
    ['setSiteId', siteId],
    ['setCustomUrl', window.location.origin + '/'],
    ['trackPageView'],
  )
  const script = document.createElement('script')
  script.async = true
  script.src = new URL('matomo.js', endpoint).href
  document.head.append(script)
}
