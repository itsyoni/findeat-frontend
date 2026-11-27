import { ArrowDownIcon, ArrowUpRightIcon, ListIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { LandingAnalytics } from '../components/LandingAnalytics'
import { landingLinks } from '../lib/landingConfig'
import { landingCopy, type LandingLanguage } from './landingCopy'
import './landing.css'

type Copy = (typeof landingCopy)[LandingLanguage]
const languageKey = 'findeat-landing-language'

function initialLanguage(): LandingLanguage {
  const requested = new URLSearchParams(window.location.search).get('lang')
  if (requested === 'en' || requested === 'he') return requested
  try {
    const saved = localStorage.getItem(languageKey)
    if (saved === 'en' || saved === 'he') return saved
  } catch { /* Browser storage is optional. */ }
  return navigator.language.toLowerCase().startsWith('he') ? 'he' : 'en'
}

function Screen({ file, alt, hero = false }: { file: string; alt: string; hero?: boolean }) {
  const src = `/screenshots/${file}`
  return <img className="landing-screen" alt={alt} width={1206} height={2622}
    src={`${src}.webp`} srcSet={`${src}-small.webp 804w, ${src}.webp 1206w`}
    sizes="(min-width: 760px) 280px, 208px" loading={hero ? 'eager' : 'lazy'}
    fetchPriority={hero ? 'high' : undefined} decoding="async" />
}

function Downloads({ copy }: { copy: Copy }) {
  const { appStore, testFlight, testFlightApp, playStore, googleGroup, playListing, playBeta } = landingLinks
  const android = /Android/i.test(navigator.userAgent)
  const iosPanel = (
    <details key="ios" open={!android}>
      <summary><bdi>iPhone</bdi></summary>
      {appStore ? <a href={appStore}>{copy.appStore}</a> : <>
        <p>{copy.iosBeta}</p>
        <ol>
          <li><a href={testFlightApp}>{copy.testFlightApp}</a></li>
          <li><a href={testFlight}>{copy.testFlight}</a></li>
        </ol>
      </>}
    </details>
  )
  const androidPanel = (
    <details key="android" open={android}>
      <summary><bdi>Android</bdi></summary>
      {playStore ? <a href={playStore}>{copy.playStore}</a> : <>
        <p>{copy.androidBeta}</p>
        <ol>
          <li><a href={googleGroup}>{copy.group}</a></li>
          <li><a href={playBeta}>{copy.optIn}</a></li>
          <li><a href={playListing}>{copy.playListing}</a></li>
        </ol>
      </>}
    </details>
  )

  return (
    <section className="landing-wrap landing-downloads" id="download" aria-labelledby="download-title">
      <h2 id="download-title">{copy.download}</h2>
      <div className="landing-platforms">
        {android ? [androidPanel, iosPanel] : [iosPanel, androidPanel]}
        {!appStore || !playStore ? <p className="landing-browser-tip">{copy.browser}</p> : null}
      </div>
    </section>
  )
}

export function LandingPage() {
  const [language, setLanguage] = useState(initialLanguage)
  const copy = landingCopy[language]
  const direction = language === 'he' ? 'rtl' : 'ltr'
  const menu = useRef<HTMLDetailsElement>(null)
  const onboarding = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const root = document.documentElement
    const previous = { title: document.title, lang: root.lang, dir: root.dir }
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = description?.content
    root.lang = language
    root.dir = direction
    document.title = `FindEat · ${copy.tagline}`
    if (description) description.content = copy.intro
    return () => {
      root.lang = previous.lang
      root.dir = previous.dir
      document.title = previous.title
      if (description && previousDescription !== undefined) description.content = previousDescription
    }
  }, [copy.intro, copy.tagline, direction, language])

  function switchLanguage() {
    const next = language === 'en' ? 'he' : 'en'
    const url = new URL(window.location.href)
    url.searchParams.set('lang', next)
    try {
      localStorage.setItem(languageKey, next)
      if (url.protocol !== 'file:') window.history.replaceState(window.history.state, '', url)
    } catch {
      // Switching language still works when browser storage is blocked.
    }
    setLanguage(next)
  }

  function openOnboarding() {
    if (onboarding.current) onboarding.current.open = true
  }

  return (
    <div className="landing" dir={direction} lang={language}>
      <link rel="canonical" href="https://findeat.space/" />
      <LandingAnalytics />
      <a className="landing-skip" href="#landing-content">{copy.skip}</a>
      <header className="landing-wrap landing-header">
        <a className="landing-brand" href="#landing-content">
          <img src="/findeat-favicon.svg" width="30" height="30" alt="" />
          <bdi lang="en">FindEat</bdi>
        </a>
        <div className="landing-controls">
          <button type="button" lang={language === 'en' ? 'he' : 'en'} onClick={switchLanguage}>{copy.language}</button>
          <details className="landing-menu" ref={menu} onKeyDown={(event) => {
            if (event.key === 'Escape' && menu.current?.open) {
              menu.current.open = false
              menu.current.querySelector('summary')?.focus()
            }
          }}>
            <summary aria-label={copy.menu}><ListIcon aria-hidden="true" size={22} /></summary>
            <nav aria-label={copy.menu} onClick={(event) => {
              if (event.target instanceof Element && event.target.closest('a') && menu.current) menu.current.open = false
            }}>
              <a href="#download">{copy.download}</a>
              {landingLinks.review && <a href={landingLinks.review}>{copy.review}</a>}
              <a href="#feedback">{copy.feedback}</a>
              <a href="#business">{copy.business}</a>
              <a href="#join" onClick={openOnboarding}>{copy.join}</a>
              <a href="/login">{copy.login}</a>
            </nav>
          </details>
        </div>
      </header>
      <main id="landing-content" tabIndex={-1}>
        <section className="landing-wrap landing-hero">
          <div className="landing-hero-copy">
            <p className="landing-tagline">{copy.tagline}</p>
            <h1>{copy.first} <em>{copy.second}</em></h1>
            <p className="landing-intro">{copy.intro}</p>
            <div className="landing-actions">
              <a className="landing-primary" href="#download">{copy.download}<ArrowDownIcon aria-hidden="true" /></a>
              {(!landingLinks.appStore || !landingLinks.playStore) && <small>{copy.beta}</small>}
            </div>
          </div>
          <figure className="landing-hero-photo">
            <img className="landing-table" src="/findeat-table.webp" width="1000" height="1500" alt="" fetchPriority="low" />
            <Screen file="01-explore" alt={copy.exploreAlt} hero />
          </figure>
        </section>
        <section className="landing-wrap landing-story">
          <h2>{copy.explore}</h2><p>{copy.story}</p>
        </section>
        <div className="landing-editorial">
          <div className="landing-wrap">
            <section className="landing-feature">
              <div className="landing-feature-copy"><h2>{copy.profile}</h2><p>{copy.profileBody}</p></div>
              <figure className="landing-feature-image landing-profile"><Screen file="02-profile" alt={copy.profileAlt} /></figure>
            </section>
            <section className="landing-feature landing-map">
              <div className="landing-feature-copy"><h2>{copy.map}</h2><p>{copy.mapBody}</p></div>
              <figure className="landing-feature-image"><Screen file="03-discovery-map" alt={copy.mapAlt} /></figure>
            </section>
          </div>
        </div>
        <Downloads copy={copy} />
        <div className="landing-utility">
          <div className="landing-wrap landing-utility-grid">
            <section id="feedback">
              <h2>{copy.feedback}</h2><p>{copy.feedbackIntro}</p>
              <ul>
                {landingLinks.review && <li><a href={landingLinks.review}>{copy.review}</a></li>}
                <li><a href="/known-issues">{copy.bug}</a></li>
                <li><a href="/upcoming">{copy.idea}</a></li>
                <li><a href="mailto:support@findeat.space">{copy.support}</a></li>
              </ul>
            </section>
            <section id="business">
              <h2>{copy.business}</h2><p>{copy.businessIntro}</p>
              <div className="landing-actions">
                <a href="#join" onClick={openOnboarding}>{copy.join}<ArrowUpRightIcon aria-hidden="true" /></a>
                <a href="/login">{copy.login}</a>
              </div>
              <details id="join" ref={onboarding}>
                <summary>{copy.join}</summary>
                <p>{copy.claim}</p><a href="/business-pro">{copy.business}</a>
              </details>
            </section>
          </div>
        </div>
      </main>
      <footer className="landing-wrap landing-footer">
        <bdi lang="en">© {new Date().getFullYear()} FindEat</bdi>
        <nav aria-label={copy.footer}>
          <a href="/privacy">{copy.privacy}</a>
          <a href="/terms">{copy.terms}</a>
          <a href="/account-deletion">{copy.deletion}</a>
          <a href="#feedback">{copy.feedback}</a>
          {landingLinks.review && <a href={landingLinks.review}>{copy.review}</a>}
          <a href="#join" onClick={openOnboarding}>{copy.join}</a>
          <a href="/login">{copy.login}</a>
          {landingLinks.instagram && <a href={landingLinks.instagram}>Instagram</a>}
        </nav>
      </footer>
    </div>
  )
}
