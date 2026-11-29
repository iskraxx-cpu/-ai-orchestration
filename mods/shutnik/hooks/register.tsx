import type { EngineInterface, PromptSubmitInput, Register } from 'claude-code'

// What the button sends, and what a person types to call the comic.
const CALL_TEXT = 'Шутник'

// «шутник», «шутник про README», «шутник: коммиты», «шутник <тесты>»: the
// word alone, or with a topic set off from it. A sentence that merely starts
// with the word («Шутник не работает, почини») is not a call.
const CALL =
  /^\s*шутник(?:\s*$|\s*[:,.!?—–-]|\s+(?=(?:про|о|об|над)\s)|\s*(?=[<«"'(\[]))/i

// What Claude reads beside the call: the role, where the material is, and
// what a set looks like. The conversation carries the rest.
const ROAST = `Пользователь позвал «Шутника» — мод, который по команде устраивает стендап про его проект. Сейчас ты стендап-комик, а материал — этот проект.

Что сделать:
1. Собери материал. Проект — то, над чем идёт работа в этой сессии: файлы в рабочей папке и сама переписка. Быстро посмотри на него, только чтением: README, структура папок, названия файлов, история коммитов, TODO, странности в коде. Хватит нескольких быстрых просмотров. Ничего в проекте не меняй.
2. Выдай короткий стендап: три–пять шуток, каждая про конкретную настоящую деталь проекта, которую ты увидел (имя файла, коммит, цифра, решение). Общие шутки про программистов, которые подошли бы к любому проекту, не годятся.
3. Если в сообщении после слова «шутник» названа тема («шутник про README», «шутник: коммиты»), шути про неё.

Тон: смешно и остро, как на прожарке, но по-дружески. Достаётся проекту и решениям, а не людям. Не выдумывай фактов: смешное должно быть правдой. Пиши на языке пользователя и коротко, чтобы читалось с телефона. После стендапа ничего не предлагай и не подытоживай.`

// The person's own message, typed here or in an app: never a notification,
// another session's or plugin's message, a slash command or a hidden prompt.
const isCall = (e: PromptSubmitInput): boolean =>
  e.command === undefined &&
  e.isMeta !== true &&
  CALL.test(e.text) &&
  (e.origin.kind === 'composer' ||
    e.origin.kind === 'bridge' ||
    e.origin.kind === 'sdk' ||
    e.origin.kind === 'unclassified')

// The button's call. A mod's own hook does not hear the prompt the mod
// itself submits, so the role goes in ahead of it, as a note the model reads
// with that prompt.
const callComic = async ($: EngineInterface): Promise<void> => {
  const noted = await $.session.append({
    message: { type: 'user', content: [{ type: 'text', text: ROAST }] },
  })

  if (noted.deny !== undefined) {
    $.ui.toast('Шутник не смог выйти на сцену: сессия не приняла его заметку.')

    return
  }

  await $.prompt.submit({ text: CALL_TEXT, asUser: true })
}

export const register: Register = on => {
  on('prompt.submit', ($, e, next) =>
    isCall(e)
      ? next({ ...e, context: [...(e.context ?? []), ROAST] })
      : next(e),
    // Whatever goes wrong here, the prompt is sent as the person wrote it.
  ).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box gap={1}>
        <Button
          key="joke"
          label="ШУТНИК"
          onPress={() => callComic($)}
        />
        <Text dimColor>стендап про этот проект</Text>
      </Box>
    )
  })
}
