import clsx from 'clsx'
import type { FC } from 'react'
import { useEffect } from 'react'

import { fillRedirectUrl, followRedirect, useTranslation } from '../utils'

import { useStore } from '../store'
import { WelcomeBranding } from '../views/Branding'
import type { BlockProps } from './Block'
import { Block } from './Block'

export const ThankYou: FC<BlockProps> = ({ field, className, children, ...restProps }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  useEffect(() => {
    if (!state.customUrlRedirects || !field.properties?.redirectOnCompletion) {
      return
    }

    const url = fillRedirectUrl(field.properties.redirectUrl, state.values, state.query)

    if (!url) {
      return
    }

    const timeoutId = window.setTimeout(
      () => followRedirect(url),
      (field.properties.redirectDelay || 0) * 1_000
    )

    return () => window.clearTimeout(timeoutId)
  }, [])

  return (
    <>
      <Block
        className={clsx('heyform-empty-state heyform-thank-you', className)}
        field={field}
        isScrollable={false}
        {...restProps}
      >
        {state.pseudonymId && (
          <div className="heyform-pseudonym-id">
            <span>{t('Response ID')}:</span>
            <strong>{state.pseudonymId}</strong>
          </div>
        )}
        {children}
      </Block>
      <WelcomeBranding />
    </>
  )
}
