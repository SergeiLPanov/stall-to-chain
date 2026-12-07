"""Конвертирует JSONL-журнал сессии Claude Code в читаемый Markdown с удалением личных данных.
Использование: REDACT_NAMES="login" python3 docs/export_history.py ~/.claude/projects/<проект>/<сессия>.jsonl docs/ai-history.md"""
import json
import os
import re
import sys

src, out = sys.argv[1], sys.argv[2]

REDACT = [
    (re.compile(r'[\w.+-]+@[\w-]+\.[\w.]+'), '<email>'),
    (re.compile(r'/Users/[^/\s"]+/Desktop/Testing'), '<project>'),
    (re.compile(r'/Users/[^/\s"]+'), '~'),
    (re.compile(r'-Users-[^/\s"]+?-Desktop-Testing'), '<project-id>'),
    (re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'), '<session>'),
    (re.compile(r'/private/tmp/[^\s"]*'), '<tmp>'),
    (re.compile(r'ouid=\d+'), 'ouid=<id>'),
    (re.compile(r'toolu_\w+'), '<id>'),
]
# Дополнительные слова для удаления (имя пользователя, логин): REDACT_NAMES="name1,name2"
for _w in filter(None, os.environ.get('REDACT_NAMES', '').split(',')):
    REDACT.insert(0, (re.compile(re.escape(_w) + r'[a-z]*', re.I), '<user>'))
SKIP_RE = re.compile(r'<system-reminder>.*?</system-reminder>', re.S)


def clean(t):
    t = SKIP_RE.sub('', t)
    for rx, rep in REDACT:
        t = rx.sub(rep, t)
    return t.strip()


def short(t, n):
    t = clean(t)
    return t if len(t) <= n else t[:n] + f'\n… (обрезано, всего {len(t)} символов)'


def tool_summary(name, inp):
    if name in ('Write',):
        body = inp.get('content', '')
        return f"**Write** `{clean(inp.get('file_path', ''))}` ({len(body.splitlines())} строк)"
    if name == 'Edit':
        return (f"**Edit** `{clean(inp.get('file_path', ''))}`\n```diff\n- " + short(inp.get('old_string', ''), 300).replace('\n', '\n- ')
                + "\n+ " + short(inp.get('new_string', ''), 300).replace('\n', '\n+ ') + "\n```")
    if name == 'Bash':
        return f"**Bash** — {clean(inp.get('description', ''))}\n```bash\n{short(inp.get('command', ''), 600)}\n```"
    if name == 'Read':
        return f"**Read** `{clean(inp.get('file_path', ''))}`"
    if name.endswith('update_plan'):
        items = inp.get('items')
        if items:
            return '**План:** ' + ' → '.join(f"{'✔' if i['status'] == 'completed' else '•'} {i['content']}" for i in items)
        return None
    if name == 'AskUserQuestion':
        qs = inp.get('questions', [])
        return '**Вопрос пользователю:**\n' + '\n'.join(
            f"- {q['question']}\n" + '\n'.join(f"  - {o['label']} — {o.get('description', '')}" for o in q['options']) for q in qs)
    short_name = name.replace('mcp__Claude_Browser__', 'Browser.')
    s = json.dumps(inp, ensure_ascii=False)
    return f"**{short_name}** `{short(s, 400)}`"


def result_text(c):
    if isinstance(c, str):
        return c
    parts = []
    for b in c or []:
        if b.get('type') == 'text':
            parts.append(b['text'])
        elif b.get('type') == 'image':
            parts.append('[скриншот]')
    return '\n'.join(parts)


lines = ['# История работы с AI', '',
         'Одна сессия Claude Code (модель Claude Opus 5.5) в приложении Claude Desktop, 7 декабря 2026.',
         'Сообщения пользователя, ответы и действия ассистента идут в исходном порядке. Внутренние рассуждения модели в журнал не сохраняются.',
         'Содержимое созданных файлов не дублируется (оно в репозитории), длинные выводы инструментов обрезаны.',
         'Пути, почта и служебные идентификаторы удалены.', '']
seen_user = set()
for raw in open(src, encoding='utf-8'):
    d = json.loads(raw)
    t = d.get('type')
    if t == 'attachment' and d['attachment'].get('type') == 'queued_command':
        lines += ['---', '## 👤 Пользователь (сообщение во время работы)', '', clean(d['attachment']['prompt']), '']
        continue
    if t not in ('user', 'assistant') or d.get('isSidechain'):
        continue
    msg = d.get('message', {})
    content = msg.get('content')
    if t == 'user':
        if isinstance(content, str):
            txt = clean(content)
            if txt and txt not in seen_user:
                seen_user.add(txt)
                txt = re.sub(r'</?pasted_content[^>]*>', '', txt).strip()
                lines += ['---', '## 👤 Пользователь', '', txt, '']
            continue
        for b in content:
            if b.get('type') == 'text':
                txt = clean(b['text'])
                if txt and not txt.startswith('[Request interrupted'):
                    lines += ['---', '## 👤 Пользователь', '', txt, '']
            elif b.get('type') == 'tool_result':
                r = short(result_text(b.get('content')), 700)
                if r:
                    lines += ['<details><summary>результат</summary>', '', '```', r.replace('```', "'''"), '```', '</details>', '']
    else:
        for b in content:
            if b.get('type') == 'text' and clean(b['text']):
                lines += ['### 🤖 Claude', '', clean(b['text']), '']
            elif b.get('type') == 'tool_use':
                s = tool_summary(b['name'], b.get('input', {}))
                if s:
                    lines += ['> 🔧 ' + s.replace('\n', '\n> '), '']

open(out, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
print('ok', len(lines))
