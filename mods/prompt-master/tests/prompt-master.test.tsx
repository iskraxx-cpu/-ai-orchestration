import { expect, test } from 'claude-code/testing'
import type {
  ModelCompleteResult,
  On,
  PromptSubmitInput,
  RenderSurface,
} from 'claude-code'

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
    surfaces = ['desktop'],
  }: {
    answer?: (draft: string) => ModelCompleteResult
    takesFill?: boolean
    surfaces?: readonly RenderSurface[]
  } = {},
) => {
  const world = {
    box: '',
    sent: [] as PromptSubmitInput[],
    asked: [] as string[],
    logged: [] as string[],
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'test-model' }))
  on('session.messages', () => ({ value: [] }))
  on('session.surfaces', () => ({ value: surfaces }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', (_, e) => {
    world.logged.push(e.text)

    return { value: undefined }
  })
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
  origin: { kind: 'sdk' },
})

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

test('with no draft to read, a press arms one send and that prompt is rewritten', async ($, on) => {
  const world = engine(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })
  expect((await ui.find({ key: 'master' }))?.text).toMatch(/включён/)

  await $.prompt.submit(typed('почини баг в форме'))
  expect(world.sent[0]?.text).toBe('STRONG(почини баг в форме)')
  // The model that reads the prompt also gets the person's own words.
  expect(world.sent[0]?.context?.join('\n')).toMatch(/почини баг в форме/)
  // And the person is shown what was actually sent.
  expect(world.logged.join('\n')).toMatch(/STRONG\(почини баг в форме\)/)

  // One press, one prompt: the next one goes as written.
  await $.prompt.submit(typed('спасибо, теперь тесты'))
  expect(world.sent[1]?.text).toBe('спасибо, теперь тесты')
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
  expect(world.asked).toEqual([])
  await ui.unmount()
})

test('prompts go untouched while the button was not pressed', async ($, on) => {
  const world = engine(on)

  await $.prompt.submit(typed('просто вопрос'))

  expect(world.sent[0]?.text).toBe('просто вопрос')
  expect(world.sent[0]?.context).toBeUndefined()
  expect(world.asked).toEqual([])
})

test('only the person’s own prompt is rewritten', async ($, on) => {
  const world = engine(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await ui.press({ key: 'master' })
  await $.prompt.submit({
    ...typed('фоновая задача завершилась'),
    origin: { kind: 'task-notification' },
  })
  await $.prompt.submit({
    ...typed('/compact'),
    command: { name: 'compact', args: '' },
  })

  expect(world.sent.map(e => e.text)).toEqual([
    'фоновая задача завершилась',
    '/compact',
  ])
  expect(world.asked).toEqual([])

  // Still armed for the person's next prompt.
  await $.prompt.submit(typed('добавь экспорт в pdf'))
  expect(world.sent[2]?.text).toBe('STRONG(добавь экспорт в pdf)')
  await ui.unmount()
})

test('a rewrite that fails sends the prompt as written', async ($, on) => {
  const world = engine(on, {
    answer: () => ({ isAnswered: false, reason: 'aborted', usage: USAGE }),
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })
  await $.prompt.submit(typed('обнови зависимости'))

  expect(world.sent[0]?.text).toBe('обнови зависимости')
  expect(world.sent[0]?.context).toBeUndefined()
  await ui.unmount()
})

test('a draft the box would not take is rewritten on send, once', async ($, on) => {
  const world = engine(on, { takesFill: false })
  world.box = 'напиши отчёт'
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'master' })
  expect(world.box).toBe('напиши отчёт')

  await $.prompt.submit(typed('напиши отчёт'))
  expect(world.sent[0]?.text).toBe('STRONG(напиши отчёт)')
  // The rewrite made at the press is the one sent: the model is asked once.
  expect(world.asked).toEqual(['напиши отчёт'])
  await ui.unmount()
})

test('a prompt that starts with the mark is rewritten with no button pressed', async ($, on) => {
  const world = engine(on)

  await $.prompt.submit(typed('пм. сделай лендинг для курса'))
  await $.prompt.submit(typed('PM: add dark mode'))
  // The way it is typed on a phone: the mark, a space, the draft.
  await $.prompt.submit(typed('пм сделай обложку для урока'))
  await $.prompt.submit(typed('Пм, перепиши вступление'))
  // And with the draft in brackets, as a placeholder is written.
  await $.prompt.submit(typed('Пм< создай смешную шутку про вайбкодера>'))
  await $.prompt.submit(typed('пм <ваш черновик>'))
  await $.prompt.submit(typed('пм «сократи текст вдвое»'))
  // Markup after the mark is the draft itself, not brackets around it.
  await $.prompt.submit(typed('пм <b>жирный</b> не работает, почини'))

  expect(world.sent.map(e => e.text)).toEqual([
    'STRONG(сделай лендинг для курса)',
    'STRONG(add dark mode)',
    'STRONG(сделай обложку для урока)',
    'STRONG(перепиши вступление)',
    'STRONG(создай смешную шутку про вайбкодера)',
    'STRONG(ваш черновик)',
    'STRONG(сократи текст вдвое)',
    'STRONG(<b>жирный</b> не работает, почини)',
  ])
  // The model that reads the prompt also gets it as the person typed it.
  expect(world.sent[0]?.context?.join('\n')).toMatch(
    /пм\. сделай лендинг для курса/,
  )
})

test('text that only looks like the mark goes as written', async ($, on) => {
  const world = engine(on)
  const texts = [
    'пмы сказали, что сроки сдвинулись',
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
  expect(world.asked).toEqual([])
})

test('a marked prompt whose rewrite fails goes as typed', async ($, on) => {
  const world = engine(on, {
    answer: () => ({ isAnswered: false, reason: 'aborted', usage: USAGE }),
  })

  await $.prompt.submit(typed('пм: почини сборку'))

  expect(world.sent[0]?.text).toBe('пм: почини сборку')
  expect(world.sent[0]?.context).toBeUndefined()
})

test('with no surface attached, the reply is asked to show what the mod did', async ($, on) => {
  // A phone following a cloud session: nothing the mod draws reaches it.
  const world = engine(on, { surfaces: [] })

  await $.prompt.submit(typed('пм сделай обложку для урока'))

  expect(world.sent[0]?.text).toBe('STRONG(сделай обложку для урока)')
  expect(world.sent[0]?.context?.join('\n')).toMatch(/Промпт мастер усилил запрос/)
})

test('with no surface attached, a failed rewrite is told through the reply', async ($, on) => {
  const world = engine(on, {
    surfaces: [],
    answer: () => ({ isAnswered: false, reason: 'aborted', usage: USAGE }),
  })

  await $.prompt.submit(typed('пм почини сборку'))

  expect(world.sent[0]?.text).toBe('пм почини сборку')
  expect(world.sent[0]?.context?.join('\n')).toMatch(/мод не смог/)
})
