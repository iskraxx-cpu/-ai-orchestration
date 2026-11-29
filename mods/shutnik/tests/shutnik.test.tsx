import { expect, mock, test } from 'claude-code/testing'
import type { On, PromptSubmitInput } from 'claude-code'

const BAND = {
  plugin: 'shutnik',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
// How the note Claude reads beside a call begins.
const ROAST = /позвал «Шутника»/

// Stands for the engine beneath the mod: prompts that enter are recorded.
const engine = (on: On) => {
  const sent: PromptSubmitInput[] = []

  on('prompt.submit', (_, e) => {
    sent.push(e)

    return { text: e.text, context: e.context }
  })

  return sent
}

const typed = (text: string): PromptSubmitInput => ({
  text,
  wait: false,
  origin: { kind: 'composer' },
})

const note = (e: PromptSubmitInput | undefined): string =>
  e?.context?.join('\n') ?? ''

test('the word calls the comic: the prompt goes on as typed, with the role beside it', async ($, on) => {
  const sent = engine(on)
  const calls = [
    'шутник',
    'Шутник!',
    'шутник про README',
    'Шутник: коммиты',
    'шутник над тестами',
    'шутник <virtual-tutor>',
  ]

  for (const text of calls) {
    await $.prompt.submit(typed(text))
  }

  expect(sent.map(e => e.text)).toEqual(calls)
  expect(sent.every(e => ROAST.test(note(e)))).toBe(true)
  // The set is about real details, and changes nothing.
  expect(note(sent[0])).toMatch(/Ничего в проекте не меняй/)
  expect(note(sent[0])).toMatch(/Не выдумывай фактов/)
})

test('a sentence that only starts with the word is not a call', async ($, on) => {
  const sent = engine(on)
  const texts = [
    'Шутник не работает, почини',
    'шутника не видно на телефоне',
    'шутники у нас в отделе',
    'расскажи, что умеет шутник',
  ]

  for (const text of texts) {
    await $.prompt.submit(typed(text))
  }

  expect(sent.map(e => e.text)).toEqual(texts)
  expect(sent.every(e => e.context === undefined)).toBe(true)
})

test('the button calls the comic on every surface', async ($, on) => {
  const sent = engine(on)
  const session = mock.session(on)
  on('ui.toast', () => ({ value: undefined }))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })

    expect((await ui.find({ key: 'joke' }))?.text).toBe('ШУТНИК')
    await ui.press({ key: 'joke' })
    await ui.unmount()
  }

  // Each press: the role as a row the model reads, then the call itself,
  // sent as the person's own words.
  const rows = session.appended()
  expect(rows.length).toBe(SURFACES.length)
  expect(
    rows.every(
      row =>
        row.message.type === 'user' &&
        ROAST.test(JSON.stringify(row.message.content)),
    ),
  ).toBe(true)
  expect(sent.map(e => e.text)).toEqual(SURFACES.map(() => 'Шутник'))
  expect(
    sent.every(e => e.origin.kind === 'plugin' && e.origin.asUser === true),
  ).toBe(true)
})

test('only the person calls the comic', async ($, on) => {
  const sent = engine(on)

  await $.prompt.submit({
    ...typed('шутник'),
    origin: { kind: 'task-notification' },
  })
  await $.prompt.submit({
    ...typed('шутник'),
    origin: { kind: 'plugin', name: 'another-mod' },
  })
  await $.prompt.submit({
    ...typed('/shutnik'),
    command: { name: 'shutnik', args: '' },
  })

  expect(sent.length).toBe(3)
  expect(sent.every(e => e.context === undefined)).toBe(true)
})
