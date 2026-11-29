import { expect, test } from 'claude-code/testing'
import type { ModelCompleteResult, On, PromptSubmitInput } from 'claude-code'

const BAND = {
  plugin: 'prompt-master',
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
const USAGE = {
  input_tokens: 10,
  output_tokens: 10,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
}
// The line Claude is told to put over its proposal.
const PROPOSAL = /Промпт мастер предлагает/

// Stands for the engine beneath the mod: a prompt box, a model, a session.
const engine = (
  on: On,
  {
    answer = draft => ({
      isAnswered: true,
      text: `STRONG(${draft})`,
      usage: USAGE,
    }),
    takesFill = true,
  }: {
    answer?: (draft: string) => ModelCompleteResult
    takesFill?: boolean
  } = {},
) => {
  const world = {
    box: '',
    sent: [] as PromptSubmitInput[],
    asked: [] as string[],
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'test-model' }))
  on('session.messages', () => ({ value: [] }))
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.read', () => ({
    value: { text: world.box, cursor: world.box.length },
  }))
  on('prompt.fill', (_, e) => {
    if (!takesFill) {
      return { isFilled: false, refusal: 'no_composer' }
    }

    world.box = e.text

    return { isFilled: true }
  })
  on('prompt.submit', (_, e) => {
    world.sent.push(e)

    return { text: e.text, context: e.context }
  })
  on('model.complete', (_, e) => {
    const draft = /<draft>\n([\s\S]*)\n<\/draft>/.exec(e.prompt)?.[1] ?? ''
    world.asked.push(draft)

    return { value: answer(draft) }
  })

  return world
}

const typed = (text: string): PromptSubmitInput => ({
  text,
  wait: false,
  origin: { kind: 'composer' },
})

const note = (e: PromptSubmitInput | undefined): string =>
  e?.context?.join('\n') ?? ''

test('a draft the box shows is rewritten in place and can be taken back', async ($, on) => {
  const world = engine(on)

  for (const surface of SURFACES) {
    const draft = `сделай сайт (${surface})`
    world.box = draft
    const ui = await $.ui.mount({ ...BAND, surface })

    await ui.press({ key: 'master' })
    expect(world.box).toBe(`STRONG(${draft})`)

    await ui.press({ key: 'undo' })
    expect(world.box).toBe(draft)
    expect(await ui.find({ key: 'undo' })).toBeUndefined()
    await ui.unmount()
  }

  // Nothing was sent: the person reviews the rewrite and sends it themselves.
  expect(world.sent).toEqual([])
})

test('a rewrite that fails leaves the draft in the box as it was', async ($, on) => {
  const world = engine(on, {
    answer: () => ({ isAnswered: false, reason: 'aborted', usage: USAGE }),
  })
  world.box = 'обнови зависимости'
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })

  expect(world.box).toBe('обнови зависимости')
  expect((await ui.find({ key: 'master' }))?.text).toBe('Промпт мастер')
  await ui.unmount()
})

test('a prompt sent with the mark is not carried out: Claude is asked to propose first', async ($, on) => {
  const world = engine(on)

  await $.prompt.submit(typed('пм сделай обложку для урока'))

  // The draft goes on without the mark and unrewritten...
  expect(world.sent[0]?.text).toBe('сделай обложку для урока')
  // ...beside the word to propose a rewrite and wait for the person's.
  expect(note(world.sent[0])).toMatch(PROPOSAL)
  expect(note(world.sent[0])).toMatch(/черновик не выполняй/)
  expect(note(world.sent[0])).toMatch(/Согласился — выполни/)
  expect(note(world.sent[0])).toMatch(/Попросил изменить или дополнить/)
  // The proposal is Claude's own turn: no side call to a model.
  expect(world.asked).toEqual([])
})

test('the mark is read the ways it gets typed', async ($, on) => {
  const world = engine(on)
  const cases = [
    ['пм. сделай лендинг для курса', 'сделай лендинг для курса'],
    ['PM: add dark mode', 'add dark mode'],
    ['Пм, перепиши вступление', 'перепиши вступление'],
    // The draft in brackets, as a placeholder is written.
    ['Пм< создай смешную шутку про вайбкодера>', 'создай смешную шутку про вайбкодера'],
    ['пм <ваш черновик>', 'ваш черновик'],
    ['пм «сократи текст вдвое»', 'сократи текст вдвое'],
    // The two letters swapped.
    ['Мп<нужна острая шутка про вайбкодера>', 'нужна острая шутка про вайбкодера'],
    // Markup after the mark is the draft itself, not brackets around it.
    ['пм <b>жирный</b> не работает, почини', '<b>жирный</b> не работает, почини'],
  ] as const

  for (const [text] of cases) {
    await $.prompt.submit(typed(text))
  }

  expect(world.sent.map(e => e.text)).toEqual(cases.map(([, draft]) => draft))
  expect(world.sent.every(e => PROPOSAL.test(note(e)))).toBe(true)
})

test('text that only looks like the mark goes as written', async ($, on) => {
  const world = engine(on)
  const texts = [
    'пмы сказали, что сроки сдвинулись',
    'мпа хватит на такой снимок?',
    'pm2 restart all',
    'pm.example.com не отвечает',
    'pm-2 упал после деплоя',
    'пм.',
    'пм',
    'пм <>',
  ]

  for (const text of texts) {
    await $.prompt.submit(typed(text))
  }

  expect(world.sent.map(e => e.text)).toEqual(texts)
  expect(world.sent.every(e => e.context === undefined)).toBe(true)
})

test('the person’s answer to a proposal goes on untouched', async ($, on) => {
  const world = engine(on)

  await $.prompt.submit(typed('пм почини баг в форме'))
  await $.prompt.submit(typed('да, но добавь, что тесты трогать нельзя'))

  expect(world.sent[1]?.text).toBe('да, но добавь, что тесты трогать нельзя')
  expect(world.sent[1]?.context).toBeUndefined()
})

test('with no draft to read, a press arms one send for a proposal', async ($, on) => {
  const world = engine(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })
  expect((await ui.find({ key: 'master' }))?.text).toMatch(/включён/)

  await $.prompt.submit(typed('почини баг в форме'))
  expect(world.sent[0]?.text).toBe('почини баг в форме')
  expect(note(world.sent[0])).toMatch(PROPOSAL)

  // One press, one prompt: the next one goes as written.
  await $.prompt.submit(typed('спасибо, теперь тесты'))
  expect(world.sent[1]?.context).toBeUndefined()
  expect((await ui.find({ key: 'master' }))?.text).toBe('Промпт мастер')
  await ui.unmount()
})

test('a second press takes the arming back', async ($, on) => {
  const world = engine(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })

  await ui.press({ key: 'master' })
  await ui.press({ key: 'master' })
  await $.prompt.submit(typed('оставь как есть'))

  expect(world.sent[0]?.text).toBe('оставь как есть')
  expect(world.sent[0]?.context).toBeUndefined()
  await ui.unmount()
})

test('prompts go untouched while the mod was not asked', async ($, on) => {
  const world = engine(on)

  await $.prompt.submit(typed('просто вопрос'))

  expect(world.sent[0]?.text).toBe('просто вопрос')
  expect(world.sent[0]?.context).toBeUndefined()
  expect(world.asked).toEqual([])
})

test('only the person’s own prompt is put up for a rewrite', async ($, on) => {
  const world = engine(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await ui.press({ key: 'master' })
  await $.prompt.submit({
    ...typed('пм фоновая задача завершилась'),
    origin: { kind: 'task-notification' },
  })
  await $.prompt.submit({
    ...typed('/compact'),
    command: { name: 'compact', args: '' },
  })

  expect(world.sent.map(e => e.text)).toEqual([
    'пм фоновая задача завершилась',
    '/compact',
  ])
  expect(world.sent.every(e => e.context === undefined)).toBe(true)

  // Still armed for the person's next prompt.
  await $.prompt.submit(typed('добавь экспорт в pdf'))
  expect(note(world.sent[2])).toMatch(PROPOSAL)
  await ui.unmount()
})

test('a draft the box would not take is put up for a proposal on send', async ($, on) => {
  const world = engine(on, { takesFill: false })
  world.box = 'напиши отчёт'
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })
  expect(world.box).toBe('напиши отчёт')

  await $.prompt.submit(typed('напиши отчёт'))
  expect(world.sent[0]?.text).toBe('напиши отчёт')
  expect(note(world.sent[0])).toMatch(PROPOSAL)
  await ui.unmount()
})
