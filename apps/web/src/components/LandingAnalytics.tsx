import { Analytics, type BeforeSendEvent } from '@vercel/analytics/react'

function publicPageView(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url, window.location.origin)
  if (event.type !== 'pageview' || url.origin !== window.location.origin || url.pathname !== '/') {
    return null
  }

  // Count the public page without retaining language or arbitrary URL parameters.
  return { ...event, url: url.origin + '/' }
}

export function LandingAnalytics() {
  if (!import.meta.env.PROD || import.meta.env.VITE_FINDEAT_VERCEL_ANALYTICS_ENABLED !== 'true') {
    return null
  }

  return <Analytics beforeSend={publicPageView} />
}
