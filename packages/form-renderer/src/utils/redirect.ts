import type { AnyMap } from '../typings'

// {{field:<id>}}, {{field:<id>.firstName}} (one part of a composed answer) and {{hidden:<name>}}
const TOKEN_REGEX = /\{\{\s*(field|hidden):([\w-]+)(?:\.(\w+))?\s*\}\}/g

// An ending's redirect address with this response's answers in it, each one URL-encoded: an answer
// can fill a parameter, never change where the address leads. An answer that wasn't given, or that
// isn't plain text, leaves its place empty. Only https addresses are followed.
export function fillRedirectUrl(
  template: string | undefined,
  values: AnyMap = {},
  query: AnyMap = {}
): URL | undefined {
  try {
    const url = new URL(
      (template || '').trim().replace(TOKEN_REGEX, (_, source, id, part) => {
        const answer = (source === 'hidden' ? query : values)[id]
        const value = part ? answer?.[part] : answer

        return typeof value === 'string' || typeof value === 'number'
          ? encodeURIComponent(value)
          : ''
      })
    )

    return url.protocol === 'https:' ? url : undefined
  } catch {
    return undefined
  }
}

// Opened by itself, the form goes there. In a frame it asks the page around it to, since moving
// the frame alone would show that address inside the page. The address can carry answers, so the
// browser hands it only to a page of the very origin it leads to: anyone else framing the form
// gets nothing, and the ending stays on screen.
export function followRedirect(url: URL) {
  if (window.parent === window) {
    window.location.assign(url.href)
    return
  }

  window.parent.postMessage(
    { source: 'HEYFORM', eventName: 'FORM_REDIRECT', url: url.href },
    url.origin
  )
}
