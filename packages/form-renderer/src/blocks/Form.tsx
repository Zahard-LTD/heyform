import type { FormField } from '@heyform-inc/shared-types-enums'
import { FieldKindEnum, NumberPrice } from '@heyform-inc/shared-types-enums'
import { IconChevronRight } from '@tabler/icons-react'
import Big from 'big.js'
import clsx from 'clsx'
import type { FormProps as RCFormProps } from 'rc-field-form'
import RCForm, { Field, useForm } from 'rc-field-form'
import { FC, ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import {
  getEndingRouteFields,
  sendMessageToParent,
  sliceFieldsByLogics,
  useEnterKey,
  useTranslation,
  validateLogicField
} from '../utils'
import { applyLogicToFields, resolveEnding, validateFields } from '@heyform-inc/answer-utils'
import { clone, helper } from '@heyform-inc/utils'

import { Submit } from '../components'
import { removeStorage, useStore } from '../store'

interface FormProps extends RCFormProps {
  field: FormField
  autoSubmit?: boolean
  isSubmitShow?: boolean
  hideSubmitIfErrorOccurred?: boolean
  getValues?: (values: any) => any
  children?: ReactNode
}

const NextIcon = <IconChevronRight />

// Questions answered by one pick: with alwaysShowNextButton, the pick moves on by itself and the
// Next button stays for an answer already there. Files and legal terms keep their click.
const ADVANCE_ON_PICK_KINDS = [
  FieldKindEnum.YES_NO,
  FieldKindEnum.MULTIPLE_CHOICE,
  FieldKindEnum.PICTURE_CHOICE,
  FieldKindEnum.COUNTRY,
  FieldKindEnum.RATING,
  FieldKindEnum.OPINION_SCALE
]
const ADVANCE_ON_PICK_DELAY = 500
const LATE_CLICK_DELAY = 800

// Someone used to "pick, then Next" may click just after the question moved on by itself. For a
// moment, a click where Next was does nothing, instead of answering the question now shown there.
function ignoreLateClick(button?: Element | null) {
  if (!button) {
    return
  }

  const { left, right, top, bottom } = button.getBoundingClientRect()

  function handleClick(event: globalThis.MouseEvent) {
    // A click from the keyboard or a script has no position
    if (
      event.detail > 0 &&
      event.clientX >= left - 8 &&
      event.clientX <= right + 8 &&
      event.clientY >= top - 8 &&
      event.clientY <= bottom + 8
    ) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  document.addEventListener('click', handleClick, true)
  setTimeout(() => document.removeEventListener('click', handleClick, true), LATE_CLICK_DELAY)
}

export const Form: FC<FormProps> = ({
  field,
  autoSubmit: rawAutoSubmit = false,
  isSubmitShow: rawSubmitShow = true,
  validateTrigger: trigger,
  hideSubmitIfErrorOccurred = false,
  getValues,
  onValuesChange,
  children,
  ...restProps
}) => {
  const [form] = useForm<any>()
  const { t } = useTranslation()
  const { state, dispatch } = useStore()
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState<string>()

  const autoSubmit = useMemo(
    () => (state.alwaysShowNextButton ? false : rawAutoSubmit),
    [rawAutoSubmit, state.alwaysShowNextButton]
  )

  const advanceOnPick =
    !!state.alwaysShowNextButton && rawAutoSubmit && ADVANCE_ON_PICK_KINDS.includes(field.kind)
  const advanceTimer = useRef<ReturnType<typeof setTimeout>>()
  const actionsRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const validateTrigger = trigger ? trigger : autoSubmit ? 'onChange' : 'onSubmit'
  const isLastBlock = useMemo(
    () => state.scrollIndex! >= state.fields.length - 1,
    [state.fields.length, state.scrollIndex]
  )

  const initialValues = getValues ? getValues(restProps.initialValues) : restProps.initialValues
  const isSubmitShow = useMemo(
    () => rawSubmitShow || state.alwaysShowNextButton,
    [rawSubmitShow, state.alwaysShowNextButton]
  )
  const submitVisible = useMemo(
    () =>
      hideSubmitIfErrorOccurred && !isSubmitShow
        ? false
        : helper.isValid(initialValues) || isSubmitShow,
    [initialValues, isSubmitShow, hideSubmitIfErrorOccurred]
  )

  const isSkippable = useMemo(() => {
    return !field.validations?.required && field.kind !== 'statement' && field.kind !== 'group'
  }, [])

  function cancelAdvance() {
    clearTimeout(advanceTimer.current)
    advanceTimer.current = undefined
  }

  // A pick only moves to another question: it never sends the form, and "Other" waits for its text.
  function canAdvance(value: any) {
    const current = stateRef.current

    if (
      !helper.isValid(value) ||
      !helper.isNil(value?.other) ||
      current.isScrollNextDisabled ||
      current.fields[current.scrollIndex!]?.id !== field.id
    ) {
      return false
    }

    const { fields } = applyLogicToFields(
      clone([...current.allFields, ...current.thankYouFields].filter(Boolean) as FormField[]),
      current.logics,
      current.parameters,
      { ...current.values, [field.id]: value }
    )
    const index = fields.findIndex(f => f.id === field.id)

    return index > -1 && index < fields.length - 1
  }

  function scheduleAdvance(formValue: any) {
    const value = getValues ? getValues(formValue) : formValue

    cancelAdvance()

    if (canAdvance(value)) {
      advanceTimer.current = setTimeout(() => {
        if (canAdvance(value)) {
          ignoreLateClick(actionsRef.current?.querySelector('button'))
          form.submit()
        }
      }, ADVANCE_ON_PICK_DELAY)
    }
  }

  async function handleFinish(formValue: any) {
    cancelAdvance()

    const value = getValues ? getValues(formValue) : formValue
    const values = { ...state.values, [field.id]: value }
    // Dispatch updates the store on the next render. Resolve the route from this
    // answer now so opening or closing a branch cannot use the previous route.
    const { fields: routeFields } = applyLogicToFields(
      clone([...state.allFields, ...state.thankYouFields].filter(Boolean) as FormField[]),
      state.logics,
      state.parameters,
      values
    )
    const routeIndex = routeFields.findIndex(f => f.id === field.id)
    const isLastField = routeIndex >= routeFields.length - 1

    if (helper.isValid(value) || Object.prototype.hasOwnProperty.call(state.values, field.id)) {
      dispatch({
        type: 'setValues',
        payload: {
          values: {
            [field.id]: value
          }
        }
      })
    }

    const isTouched = validateLogicField(routeFields[routeIndex], state.jumpFieldIds, values)
    const isPartialSubmission = state.isScrollNextDisabled && !isTouched

    if (isLastField || isPartialSubmission) {
      if (loading) {
        return
      }

      if (isLastField) {
        dispatch({
          type: 'setIsSubmitTouched',
          payload: {
            isSubmitTouched: true
          }
        })
      }

      setSubmitError(undefined)

      const fields = isPartialSubmission
        ? sliceFieldsByLogics(routeFields, state.jumpFieldIds)
        : routeFields

      try {
        validateFields(fields, values)
        setLoading(true)

        if (state.stripe) {
          const paymentField = routeFields.find(f => f.kind === FieldKindEnum.PAYMENT)

          if (paymentField) {
            const value = values[paymentField.id]

            if (helper.isValid(value)) {
              const price = paymentField.properties?.price as NumberPrice
              const currency = paymentField.properties?.currency

              if (!helper.isValid(price?.value) || price.value <= 0 || !helper.isValid(currency)) {
                values[paymentField.id] = undefined
              } else {
                values[paymentField.id] = {
                  amount: Big(price.value).times(100).toNumber(),
                  currency,
                  billingDetails: {
                    name: value.name
                  }
                }
              }
            }
          }
        }

        const ending = resolveEnding(
          getEndingRouteFields(state.allFields, state.thankYouFields),
          state.logics,
          state.parameters,
          values,
          !!isPartialSubmission
        )

        // An ending that keeps its responses out of the form still has something to tell the
        // respondent, so it neither submits nor closes the embed
        let pseudonymId: string | undefined

        if (!ending?.properties?.discardSubmission) {
          const submitResult = await state.onSubmit?.(values, isPartialSubmission, state.stripe)
          pseudonymId = submitResult ? submitResult.pseudonymId : undefined

          // Keep the embed open while it shows a response ID, so the respondent can note it down
          if (helper.isTrue(state.query.hideAfterSubmit) && !pseudonymId) {
            sendMessageToParent('HIDE_EMBED_MODAL')
          }
        }

        setLoading(false)

        dispatch({
          type: 'setIsSubmitted',
          payload: {
            isSubmitted: true,
            thankYouFieldId: ending?.id,
            pseudonymId
          }
        })

        // Clear storage cache
        removeStorage(state.formId)
      } catch (err: any) {
        console.error(err, err?.response)
        setLoading(false)

        if (helper.isValid(err?.response?.id)) {
          dispatch({
            type: 'scrollToField',
            payload: {
              fieldId: err?.response?.id,
              errorFieldId: err?.response?.id
            }
          })
        } else {
          setSubmitError(err?.message)
        }
      }

      return
    }

    if (state.isSubmitTouched) {
      try {
        validateFields(routeFields, values)
      } catch (err: any) {
        console.error(err, err?.response)
        dispatch({
          type: 'scrollToField',
          payload: {
            fieldId: err.response?.id,
            errorFieldId: err?.response?.id
          }
        })

        return
      }
    }

    // Navigate to next form field
    dispatch({ type: 'scrollNext' })
  }

  function handleValuesChange(changes: any, values: any) {
    onValuesChange?.(changes, values)

    if (advanceOnPick) {
      scheduleAdvance(values)
    } else if (onValuesChange) {
      return
    }

    if (autoSubmit) {
      if (isLastBlock) {
        const value = getValues ? getValues(changes) : changes

        if (helper.isValid(value)) {
          dispatch({
            type: 'setValues',
            payload: {
              values: {
                [field.id]: value
              }
            }
          })
        }
      } else {
        setTimeout(() => form.submit(), 500)
      }

      return
    }

    // Rc-field-form doesn't provide any way to clear errors,
    // so it can only be done in the following disgraceful way.
    // see https://github.com/ant-design/ant-design/issues/24599#issuecomment-653292811
    Object.keys(values).forEach(name => {
      const error = form.getFieldError(name)

      if (error.length > 0) {
        form.setFields([
          {
            name,
            errors: []
          }
        ])
      }
    })
  }

  function handleSkip() {
    cancelAdvance()
    dispatch({ type: 'scrollNext' })
  }

  useEnterKey(`heyform-${state.instanceId}-${field.id}`, (event: KeyboardEvent) => {
    if (window.heyform.device.mobile) {
      return event.preventDefault()
    }

    form.submit()
  })

  useEffect(() => cancelAdvance, [])

  useEffect(() => {
    if (field.id === state.errorFieldId) {
      form.validateFields()
    }
  }, [state.errorFieldId])

  return (
    <RCForm
      className={clsx('heyform-form', {
        'heyform-form-last': isLastBlock
      })}
      autoComplete="off"
      form={form}
      validateTrigger={validateTrigger}
      onValuesChange={handleValuesChange}
      onFinish={handleFinish}
      {...restProps}
    >
      {children}

      {/* Submit */}
      {isLastBlock || state.isScrollNextDisabled ? (
        <>
          {submitError && (
            <div className="heyform-validation-wrapper">
              <div className="heyform-validation-error">{submitError}</div>
            </div>
          )}
          <Field shouldUpdate={true}>
            <Submit text={t('Submit')} loading={loading} />
          </Field>
        </>
      ) : (
        <div ref={actionsRef} className="mt-8 flex items-center gap-2">
          {submitVisible && (
            <Field shouldUpdate={true}>
              {state.alwaysShowNextButton ? (
                <Submit
                  className="!mt-0"
                  text={field.properties?.buttonText || t('Next')}
                  icon={NextIcon}
                />
              ) : (
                (_, __, { getFieldsError }) => {
                  return (
                    !getFieldsError().some(({ errors }) => errors.length) && (
                      <Submit
                        className="!mt-0"
                        text={field.properties?.buttonText || t('Next')}
                        icon={NextIcon}
                      />
                    )
                  )
                }
              )}
            </Field>
          )}
          {isSkippable && (
            <button className="heyform-skip-button" onClick={handleSkip}>
              {t('Skip')}
            </button>
          )}
        </div>
      )}
    </RCForm>
  )
}
