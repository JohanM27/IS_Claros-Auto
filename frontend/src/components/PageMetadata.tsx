import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

type PageMetadataProps = {
  title: string
  description: string
  indexable?: boolean
}

function setMeta(attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.append(element)
  }
  element.content = content
}

export function PageMetadata({ title, description, indexable = true }: PageMetadataProps) {
  const { pathname } = useLocation()
  useEffect(() => {
    const pageTitle = `${title} | Claros Auto`
    const canonicalPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '')
    const canonicalUrl = new URL(canonicalPath, window.location.origin).href
    document.title = pageTitle

    const robots = indexable ? 'index, follow' : 'noindex, nofollow'
    setMeta('name', 'description', description)
    setMeta('name', 'robots', robots)
    setMeta('property', 'og:type', 'website')
    setMeta('property', 'og:site_name', 'Claros Auto')
    setMeta('property', 'og:title', pageTitle)
    setMeta('property', 'og:description', description)
    if (indexable) {
      let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
      if (!canonical) {
        canonical = document.createElement('link')
        canonical.rel = 'canonical'
        document.head.append(canonical)
      }
      canonical.href = canonicalUrl
      setMeta('property', 'og:url', canonicalUrl)
      setMeta('property', 'og:image', new URL('/icons/claros-auto-512.png', window.location.origin).href)
    } else {
      document.head.querySelector('link[rel="canonical"]')?.remove()
      document.head.querySelector('meta[property="og:url"]')?.remove()
      document.head.querySelector('meta[property="og:image"]')?.remove()
    }
  }, [description, indexable, pathname, title])

  return null
}
