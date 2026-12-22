// @vitest-environment jsdom
import {
  ActionEnum,
  type AnswerValue,
  ComparisonEnum,
  FieldKindEnum,
  type FormField,
  type Logic
} from '@heyform-inc/shared-types-enums'
import { act, useReducer } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { applyLogicToFields } from '@heyform-inc/answer-utils'

import { MultipleChoice } from '../src/blocks/MultipleChoice'
import { Rating } from '../src/blocks/Rating'
import { ShortText } from '../src/blocks/ShortText'
import { YesNo } from '../src/blocks/YesNo'
import { initI18n } from '../src/i18n'
import { type IState, StoreContext, StoreReducer } from '../src/store'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  })
  Object.assign(window, { heyform: { device: { mobile: false, android: false, ios: false } } })
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const choices = [
  { id: 'a', label: 'A' },
  { id: 'b', label: 'B' }
]

function choice(id: string, properties: Record<string, any> = {}, required = true): FormField {
  return {
    id,
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: id,
    validations: { required },
    properties: { choices, ...properties }
  }
}

const text = (id: string): FormField => ({ id, kind: FieldKindEnum.SHORT_TEXT, title: id })
const ending = (id: string): FormField => ({ id, kind: FieldKindEnum.THANK_YOU, title: id })

async function mount(
  fields: FormField[],
  { logics = [], values = {} }: { logics?: Logic[]; values?: Record<string, AnswerValue> } = {}
) {
  const onSubmit = vi.fn(async () => undefined)
  const isEnding = (field: FormField) => field.kind === FieldKindEnum.THANK_YOU
  const initialState: IState = {
    instanceId: 'test',
    formId: 'pick-test',
    allFields: fields.filter(field => !isEnding(field)),
    thankYouFields: fields.filter(isEnding),
    hiddenFields: [],
    jumpFieldIds: logics.map(logic => logic.fieldId),
    logics,
    values,
    ...applyLogicToFields(fields, logics, [], values),
    scrollIndex: 0,
    isScrollNextDisabled: false,
    alwaysShowNextButton: true,
    query: {},
    locale: 'en',
    theme: {},
    questionCount: 0,
    percentage: 0,
    passedFieldIds: [],
    onSubmit
  }

  function Respondent() {
    const [state, dispatch] = useReducer(StoreReducer, initialState)
    const field = state.fields[state.scrollIndex!]
    const Question: any = {
      [FieldKindEnum.MULTIPLE_CHOICE]: MultipleChoice,
      [FieldKindEnum.YES_NO]: YesNo,
      [FieldKindEnum.RATING]: Rating,
      [FieldKindEnum.SHORT_TEXT]: ShortText
    }[field.kind as string]

    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <output
          data-question={state.isSubmitted ? `sent:${state.thankYouFieldId}` : field.id}
          data-values={JSON.stringify(state.values)}
        />
        {!state.isSubmitted && <Question key={field.id} field={field} />}
        <button type="button" data-back onClick={() => dispatch({ type: 'scrollPrevious' })} />
      </StoreContext.Provider>
    )
  }

  await act(async () => root.render(<Respondent />))
  return onSubmit
}

const current = () => container.querySelector('output')!.getAttribute('data-question')
const values = () => JSON.parse(container.querySelector('output')!.getAttribute('data-values')!)

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function pick(index: number, selector = '.heyform-radio') {
  await act(async () => {
    container.querySelectorAll<HTMLElement>(selector)[index].click()
  })
}

async function submit() {
  await act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await wait(0)
}

test('a single choice moves on by itself, half a second after the pick', async () => {
  await mount([choice('q1'), text('q2'), ending('end')])
  expect(container.querySelector('button[type="submit"]')?.textContent).toContain('Next')

  await pick(1)
  await wait(400)
  expect(current()).toBe('q1')

  await wait(200)
  expect(current()).toBe('q2')
  expect(values().q1).toEqual({ value: ['b'] })
})

test('a second pick before the move replaces the first', async () => {
  await mount([choice('q1'), text('q2'), ending('end')])

  await pick(0)
  await wait(300)
  await pick(1)
  await wait(300)
  expect(current()).toBe('q1')

  await wait(300)
  expect(current()).toBe('q2')
  expect(values().q1).toEqual({ value: ['b'] })
})

test('a click on Next right after the pick moves by one question only', async () => {
  await mount([choice('q1'), choice('q2', {}, false), text('q3'), ending('end')])

  await pick(0)
  await submit()
  expect(current()).toBe('q2')

  await wait(2000)
  expect(current()).toBe('q2')
})

test('the pick follows its own branch', async () => {
  const logic: Logic = {
    fieldId: 'q1',
    payloads: [
      {
        id: 'x',
        condition: { comparison: ComparisonEnum.IS, expected: 'b' },
        action: { kind: ActionEnum.NAVIGATE, fieldId: 'q3' }
      }
    ]
  } as Logic
  await mount([choice('q1'), text('q2'), text('q3'), ending('end')], { logics: [logic] })

  await pick(1)
  await wait(600)
  expect(current()).toBe('q3')
})

test('a pick never sends the form: last question, or a branch to an ending', async () => {
  const last = await mount([choice('q1'), ending('end')])
  await pick(0)
  await wait(2000)
  expect(last).not.toHaveBeenCalled()
  expect(current()).toBe('q1')
  await submit()
  expect(last).toHaveBeenCalledOnce()
  await act(async () => root.unmount())
  root = createRoot(container)

  const logic: Logic = {
    fieldId: 'q1',
    payloads: [
      {
        id: 'x',
        condition: { comparison: ComparisonEnum.IS, expected: 'b' },
        action: { kind: ActionEnum.NAVIGATE, fieldId: 'refused' }
      }
    ]
  } as Logic
  const branch = await mount([choice('q1'), text('q2'), ending('end'), ending('refused')], {
    logics: [logic]
  })
  await pick(1)
  await wait(2000)
  expect(branch).not.toHaveBeenCalled()
  expect(current()).toBe('q1')
  await submit()
  expect(current()).toBe('sent:refused')
})

test('"Other" and several choices wait for Next', async () => {
  await mount([choice('q1', { allowOther: true }), text('q2'), ending('end')])
  await pick(0, '.heyform-radio-other')
  await wait(2000)
  expect(current()).toBe('q1')
  const input = container.querySelector<HTMLInputElement>('.heyform-radio-other input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Mine')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await wait(2000)
  expect(current()).toBe('q1')
  await submit()
  expect(current()).toBe('q2')
  expect(values().q1.other).toBe('Mine')
  await act(async () => root.unmount())
  root = createRoot(container)

  await mount([choice('q1', { allowMultiple: true }), text('q2'), ending('end')])
  await pick(0)
  await wait(2000)
  expect(current()).toBe('q1')
})

test('going back keeps the answer, waits, and the same pick moves on again', async () => {
  await mount([choice('q1'), text('q2'), ending('end')])
  await pick(0)
  await wait(600)
  await act(async () => container.querySelector<HTMLElement>('[data-back]')!.click())
  await wait(2000)
  expect(current()).toBe('q1')

  await pick(0)
  await wait(600)
  expect(current()).toBe('q2')
})

test('yes/no and rating move on too', async () => {
  await mount([
    {
      id: 'q1',
      kind: FieldKindEnum.YES_NO,
      title: 'q1',
      properties: {
        choices: [
          { id: 'yes', label: 'Yes' },
          { id: 'no', label: 'No' }
        ]
      }
    },
    { id: 'q2', kind: FieldKindEnum.RATING, title: 'q2', properties: { total: 5 } },
    text('q3'),
    ending('end')
  ])
  await pick(1)
  await wait(600)
  expect(current()).toBe('q2')
  await pick(3, '.rate-item')
  await wait(600)
  expect(current()).toBe('q3')
  expect(values()).toEqual({ q1: 'no', q2: 4 })
})

test('a late click where Next was does not answer the next question', async () => {
  await mount([choice('q1'), choice('q2'), text('q3'), ending('end')])
  const rect = { left: 10, right: 90, top: 300, bottom: 340 } as DOMRect
  vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  const clickAt = (y: number) =>
    act(async () => {
      container
        .querySelectorAll('.heyform-radio')[0]
        .dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
            clientX: 50,
            clientY: y
          })
        )
    })

  await pick(0)
  await wait(600)
  expect(current()).toBe('q2')
  await clickAt(320)
  await wait(700)
  expect(current()).toBe('q2')
  expect(container.querySelector('.heyform-radio-selected')).toBeNull()

  // The pause is short, and only there.
  await clickAt(320)
  await wait(600)
  expect(current()).toBe('q3')
  vi.restoreAllMocks()
})
