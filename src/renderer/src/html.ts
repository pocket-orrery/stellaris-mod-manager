// Safe rendering of Steam Workshop descriptions.
// Steam's HTML (or BBCode fallback) is parsed with DOMParser (which never runs scripts) and
// rebuilt from a small whitelist of tags and attributes before it is put into the page.

const ALLOWED = new Set([
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'p', 'div', 'span', 'a', 'img', 'ul', 'ol', 'li',
  'h1', 'h2', 'h3', 'h4', 'h5', 'blockquote', 'hr', 'code', 'pre', 'sub', 'sup', 'table', 'tr', 'td', 'th', 'tbody'
])
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'noscript', 'svg', 'math'])

/** Steam wraps external links in a "linkfilter" redirect; return the real target. */
export function unwrapSteamLink(href: string): string {
  try {
    const u = new URL(href)
    if (u.hostname.endsWith('steamcommunity.com') && u.pathname.startsWith('/linkfilter')) {
      return u.searchParams.get('u') ?? u.searchParams.get('url') ?? href
    }
  } catch {
    /* keep as is */
  }
  return href
}

function clean(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (DROP_WITH_CONTENT.has(tag)) return null
  const kids = () => [...el.childNodes].map((c) => clean(c, doc)).filter((c): c is Node => !!c)
  if (!ALLOWED.has(tag)) {
    const frag = doc.createDocumentFragment()
    kids().forEach((k) => frag.appendChild(k))
    return frag
  }
  const out = doc.createElement(tag)
  const cls = (el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter((c) => /^bb_[a-z_]+$/.test(c))
    .join(' ')
  if (cls) out.setAttribute('class', cls)
  if (tag === 'a') {
    const href = unwrapSteamLink(el.getAttribute('href') ?? '')
    if (/^https?:\/\//i.test(href)) out.setAttribute('href', href)
  }
  if (tag === 'img') {
    const src = el.getAttribute('src') ?? ''
    if (!/^https:\/\//i.test(src)) return null
    out.setAttribute('src', src)
    out.setAttribute('loading', 'lazy')
    out.setAttribute('alt', '')
  }
  kids().forEach((k) => out.appendChild(k))
  return out
}

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out = document.implementation.createHTMLDocument('')
  const root = out.createElement('div')
  ;[...doc.body.childNodes].forEach((c) => {
    const n = clean(c, out)
    if (n) root.appendChild(n)
  })
  return root.innerHTML
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

/** Minimal BBCode → HTML conversion for the API fallback description. */
export function bbcodeToHtml(bb: string): string {
  let h = escapeHtml(bb)
  const simple: [RegExp, string][] = [
    [/\[(\/?)(b|i|u|s|strike|code|h1|h2|h3|list|olist|quote|table|tr|td|th)\]/gi, '<$1$2>'],
    [/\[\*\]/g, '<li>'],
    [/\[hr\]\[\/hr\]|\[hr\]/gi, '<hr>'],
    [/\[url=([^\]]+)\]/gi, '<a href="$1">'],
    [/\[\/url\]/gi, '</a>'],
    [/\[img\]([^[]+)\[\/img\]/gi, '<img src="$1">'],
    [/\[spoiler\]|\[\/spoiler\]|\[noparse\]|\[\/noparse\]/gi, ''],
    [/\n/g, '<br>']
  ]
  for (const [re, rep] of simple) h = h.replace(re, rep)
  h = h
    .replace(/<(\/?)list>/gi, '<$1ul>')
    .replace(/<(\/?)olist>/gi, '<$1ol>')
    .replace(/<(\/?)quote>/gi, '<$1blockquote>')
  return sanitizeHtml(h)
}
