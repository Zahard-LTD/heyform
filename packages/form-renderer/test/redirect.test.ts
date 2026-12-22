// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'

import { fillRedirectUrl, followRedirect } from '../src/utils'

const template =
  'https://app.example.com/lead?first={{field:name.firstName}}&email={{field:email}}&phone={{field:phone}}' +
  '&next=https%3A%2F%2Fapp.example.com%2Fbook%3Fuser%3D{{hidden:user_id}}'

afterEach(() => vi.restoreAllMocks())

test('puts the answers in the address, encoded, and leaves the missing ones empty', () => {
  const url = fillRedirectUrl(
    template,
    { name: { firstName: 'Zoé & Co', lastName: 'X' }, email: 'a+b@example.com' },
    { user_id: 'u-1' }
  )

  expect(url?.searchParams.get('first')).toBe('Zoé & Co')
  expect(url?.searchParams.get('email')).toBe('a+b@example.com')
  expect(url?.searchParams.get('phone')).toBe('')
  expect(url?.searchParams.get('next')).toBe('https://app.example.com/book?user=u-1')
})

test('an answer never changes where the address leads', () => {
  const url = fillRedirectUrl(
    template,
    { name: { firstName: '@evil.example/#' }, email: '&next=https://evil.example', phone: ['x'] },
    { user_id: '&x=1#' }
  )

  expect(url?.origin).toBe('https://app.example.com')
  expect(url?.searchParams.getAll('next')).toEqual(['https://app.example.com/book?user=&x=1#'])
  expect(url?.searchParams.get('phone')).toBe('')
  expect(url?.hash).toBe('')
})

test('follows https addresses only', () => {
  for (const bad of [undefined, '', 'anchorless.io', 'http://a.example', 'javascript:alert(1)']) {
    expect(fillRedirectUrl(bad)).toBeUndefined()
  }
  expect(fillRedirectUrl('https://a.example/?q={{field:q}}', { q: '\ud800' })).toBeUndefined()
})

test('in a frame, tells only a page of the origin the address leads to', () => {
  const postMessage = vi.fn()
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as any)

  followRedirect(new URL('https://app.example.com/lead?email=a%40b.c'))

  expect(postMessage).toHaveBeenCalledTimes(1)
  expect(postMessage).toHaveBeenCalledWith(
    {
      source: 'HEYFORM',
      eventName: 'FORM_REDIRECT',
      url: 'https://app.example.com/lead?email=a%40b.c'
    },
    'https://app.example.com'
  )
})
