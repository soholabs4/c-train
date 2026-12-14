#!/usr/bin/env python3
"""Builds data/lineup.json: the hand-checked sentence parts for Mandarin Lineup.

Sentences are assembled at play time from these parts (see lineup/engine.js),
so a fluent speaker only has to check this list, not every sentence.

Run from the source folder:  python3 tools/build-lineup.py
Design: scratchpad/design-mandarin-lineup.md
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# --- word ids must exist in the stage files -------------------------------
words = {}
for n in range(1, 12):
    p = os.path.join(ROOT, 'data', f'stage-{n:02d}.json')
    if os.path.exists(p):
        for w in json.load(open(p, encoding='utf-8'))['words']:
            words[w['id']] = {**w, 'stage': n}

def need(*ids):
    for i in ids:
        if i not in words:
            sys.exit(f'unknown word id: {i}')
    return list(ids)

# --- people (WHO) ----------------------------------------------------------
# en: subject form; person/plural pick the English verb form;
# q: usable in a question ("Do you…?", "Does Dad…?")
people = [
    ('s01_wo', 'I', 1, False, False),
    ('s01_ni', 'you', 2, False, True),
    ('s01_ta_he', 'he', 3, False, True),
    ('s01_ta_she', 'she', 3, False, True),
    ('s01_women', 'we', 1, True, False),
    ('s01_nimen', 'you all', 2, True, True),
    ('s01_tamen', 'they', 3, True, True),
    ('s01_laoshi', 'the teacher', 3, False, True),
    ('s02_baba', 'Dad', 3, False, True),
    ('s02_mama', 'Mom', 3, False, True),
    ('s02_gege', 'my older brother', 3, False, False),
    ('s02_jiejie', 'my older sister', 3, False, False),
    ('s02_didi', 'my younger brother', 3, False, False),
    ('s02_meimei', 'my younger sister', 3, False, False),
    ('s02_yeye', 'Grandpa', 3, False, True),
    ('s02_nainai', 'Grandma', 3, False, True),
]

# --- verb phrases (DOES + WHAT) --------------------------------------------
# (id, verb, object or None, base, s-form, past, ing, flags)
# flags: stative = no "is …ing", no 了, no 想 (喜欢 / 有)
#        motion  = trips (去 / 回): no 在-place, and only with want-to, a
#                  future / today time, or 了 ("You go to Japan" reads oddly)
#        nobu    = can't take 不 (有 → 没有)
def vp(vid, verb, obj, base, s, past, ing, *flags, group=None):
    return {'id': vid, 'verb': verb, 'object': obj,
            'en': {'base': base, 's': s, 'past': past, 'ing': ing},
            'flags': list(flags), 'group': group or verb}

def eat(obj, en, vid):
    return vp(vid, 's03_chi', obj, f'eat {en}', f'eats {en}', f'ate {en}', f'eating {en}')

def drink(obj, en, vid):
    return vp(vid, 's03_he', obj, f'drink {en}', f'drinks {en}', f'drank {en}', f'drinking {en}')

def like(obj, en, vid):
    return vp(vid, 's04_xihuan', obj, f'like {en}', f'likes {en}', f'liked {en}', f'liking {en}', 'stative')

def have(obj, en, vid):
    return vp(vid, 's04_you', obj, f'have {en}', f'has {en}', f'had {en}', f'having {en}', 'stative', 'nobu')

def go(obj, en, vid):
    return vp(vid, 's04_qu', obj, f'go to {en}', f'goes to {en}', f'went to {en}', f'going to {en}', 'motion')

verb_phrases = [
    # 吃饭 left out: "eat a meal" reads oddly in every pattern
    eat('s03_zaofan', 'breakfast', 'vp_chi_zaofan'),
    eat('s03_wufan', 'lunch', 'vp_chi_wufan'),
    eat('s03_wanfan', 'dinner', 'vp_chi_wanfan'),
    eat('s03_niurou', 'beef', 'vp_chi_niurou'),
    eat('s03_jirou', 'chicken', 'vp_chi_jirou'),
    eat('s03_rou', 'meat', 'vp_chi_rou'),
    eat('s03_jidan', 'eggs', 'vp_chi_jidan'),
    eat('s03_pingguo', 'apples', 'vp_chi_pingguo'),
    eat('s03_shuiguo', 'fruit', 'vp_chi_shuiguo'),
    eat('s03_mian', 'noodles', 'vp_chi_mian'),
    eat('s03_mianbao', 'bread', 'vp_chi_mianbao'),
    drink('s03_shui', 'water', 'vp_he_shui'),
    drink('s03_cha', 'tea', 'vp_he_cha'),
    drink('s03_kafei', 'coffee', 'vp_he_kafei'),
    vp('vp_kan_dianshi', 's04_kan', 's04_dianshi', 'watch TV', 'watches TV', 'watched TV', 'watching TV'),
    vp('vp_kan_dianying', 's04_kan', 's04_dianying', 'watch a movie', 'watches a movie', 'watched a movie', 'watching a movie'),
    vp('vp_ting_yinyue', 's04_ting', 's04_yinyue', 'listen to music', 'listens to music', 'listened to music', 'listening to music'),
    vp('vp_ting_ge', 's04_ting', 's04_ge', 'listen to songs', 'listens to songs', 'listened to songs', 'listening to songs'),
    vp('vp_da_lanqiu', 's04_da', 's04_lanqiu', 'play basketball', 'plays basketball', 'played basketball', 'playing basketball', group='ball'),
    vp('vp_da_wangqiu', 's04_da', 's04_wangqiu', 'play tennis', 'plays tennis', 'played tennis', 'playing tennis', group='ball'),
    vp('vp_ti_zuqiu', 's04_ti', 's04_zuqiu', 'play soccer', 'plays soccer', 'played soccer', 'playing soccer', group='ball'),
    like('s04_lanqiu', 'basketball', 'vp_xihuan_lanqiu'),
    like('s04_zuqiu', 'soccer', 'vp_xihuan_zuqiu'),
    like('s04_wangqiu', 'tennis', 'vp_xihuan_wangqiu'),
    like('s04_yinyue', 'music', 'vp_xihuan_yinyue'),
    like('s04_dianying', 'movies', 'vp_xihuan_dianying'),
    like('s03_cha', 'tea', 'vp_xihuan_cha'),
    like('s03_kafei', 'coffee', 'vp_xihuan_kafei'),
    like('s03_pingguo', 'apples', 'vp_xihuan_pingguo'),
    like('s03_shuiguo', 'fruit', 'vp_xihuan_shuiguo'),
    like('s03_mian', 'noodles', 'vp_xihuan_mian'),
    like('s01_zhongguo', 'China', 'vp_xihuan_zhongguo'),
    have('s02_gege', 'an older brother', 'vp_you_gege'),
    have('s02_jiejie', 'an older sister', 'vp_you_jiejie'),
    have('s02_didi', 'a younger brother', 'vp_you_didi'),
    have('s02_meimei', 'a younger sister', 'vp_you_meimei'),
    have('s02_erzi', 'a son', 'vp_you_erzi'),
    have('s02_nuer', 'a daughter', 'vp_you_nuer'),
    have('s04_dianshi', 'a TV', 'vp_you_dianshi'),
    go('s01_zhongguo', 'China', 'vp_qu_zhongguo'),
    go('s01_meiguo', 'America', 'vp_qu_meiguo'),
    go('s01_yingguo', 'Britain', 'vp_qu_yingguo'),
    go('s01_faguo', 'France', 'vp_qu_faguo'),
    go('s01_riben', 'Japan', 'vp_qu_riben'),
    vp('vp_hui_jia', 's04_hui_back', 's02_jia', 'go home', 'goes home', 'went home', 'going home', 'motion', group='go'),
    vp('vp_hui_zhongguo', 's04_hui_back', 's01_zhongguo', 'go back to China', 'goes back to China', 'went back to China', 'going back to China', 'motion', group='go'),
    vp('vp_wen_laoshi', 's01_wen', 's01_laoshi', 'ask the teacher', 'asks the teacher', 'asked the teacher', 'asking the teacher'),
    # one-tile activities (no WHAT position)
    vp('vp_changge', 's04_changge', None, 'sing', 'sings', 'sang', 'singing', group='act'),
    vp('vp_tiaowu', 's04_tiaowu', None, 'dance', 'dances', 'danced', 'dancing', group='act'),
    vp('vp_youyong', 's04_youyong', None, 'swim', 'swims', 'swam', 'swimming', group='act'),
    vp('vp_paobu', 's04_paobu', None, 'go running', 'goes running', 'went running', 'going running', group='act'),
    vp('vp_kanshu', 's04_kanshu', None, 'read', 'reads', 'read', 'reading', group='act'),
    vp('vp_shangwang', 's04_shangwang', None, 'go online', 'goes online', 'went online', 'going online', group='act'),
    vp('vp_qichuang', 's03_qichuang', None, 'get up', 'gets up', 'got up', 'getting up', group='day'),
    vp('vp_shuijiao', 's03_shuijiao', None, 'go to bed', 'goes to bed', 'went to bed', 'going to bed', group='day'),
    vp('vp_xizao', 's03_xizao', None, 'take a shower', 'takes a shower', 'took a shower', 'taking a shower', group='day'),
]

# --- times (WHEN) ------------------------------------------------------------
# tense: future = "will …", now = "is …ing", habit = present simple, past = 了 only
# 上午 is left out on purpose: it means "morning" just like 早上.
times = [
    {'tiles': ['s03_jintian'], 'en': 'today', 'tense': 'now'},
    {'tiles': ['s03_xianzai'], 'en': 'now', 'tense': 'now'},
    {'tiles': ['s03_mingtian'], 'en': 'tomorrow', 'tense': 'future'},
    {'tiles': ['s03_houtian'], 'en': 'the day after tomorrow', 'tense': 'future'},
    {'tiles': ['s03_zuotian'], 'en': 'yesterday', 'tense': 'past'},
    {'tiles': ['s03_qiantian'], 'en': 'the day before yesterday', 'tense': 'past'},
    {'tiles': ['s03_zaoshang'], 'en': 'in the morning', 'tense': 'habit'},
    {'tiles': ['s03_zhongwu'], 'en': 'at noon', 'tense': 'habit'},
    {'tiles': ['s03_xiawu'], 'en': 'in the afternoon', 'tense': 'habit'},
    {'tiles': ['s03_wanshang'], 'en': 'in the evening', 'tense': 'habit'},
    {'tiles': ['s02_mei', 's03_tian'], 'en': 'every day', 'tense': 'habit'},
]

# --- places (WHERE): 在 + place ----------------------------------------------
places = [
    {'tiles': ['s03_zai', 's02_jia'], 'en': 'at home'},
    {'tiles': ['s03_zai', 's01_zhongguo'], 'en': 'in China'},
    {'tiles': ['s03_zai', 's01_meiguo'], 'en': 'in America'},
    {'tiles': ['s03_zai', 's01_yingguo'], 'en': 'in Britain'},
    {'tiles': ['s03_zai', 's01_faguo'], 'en': 'in France'},
    {'tiles': ['s03_zai', 's01_riben'], 'en': 'in Japan'},
]

# --- small words -------------------------------------------------------------
extras = {
    'want': {'id': 's04_xiang', 'en': 'would like to'},
    'not': {'id': 's01_bu'},
    'also': {'id': 's02_ye'},
    'all': {'id': 's02_dou'},
    'ma': {'id': 's04_ma'},
    'le': {'id': 's04_le'},
    # decoys only: same job, different meaning
    'decoys': {
        'want': ['s04_hui', 's04_neng', 's04_keyi'],
        'adv': ['s01_bu', 's02_ye', 's02_dou', 's02_hai'],
        'end': ['s04_ma', 's04_le', 's04_ne', 's04_ba'],
    },
}

# --- patterns ------------------------------------------------------------------
# roles in Chinese order. 'end' is the 6th Man (吗 / 了).
patterns = [
    {'id': 'basic', 'name': 'Basic', 'roles': ['who', 'does', 'what'], 'level': 'rookie',
     'example': '哥哥打篮球'},
    {'id': 'question', 'name': 'Yes/no question', 'roles': ['who', 'does', 'what', 'end'], 'level': 'rookie',
     'example': '你喜欢足球吗？'},
    {'id': 'when', 'name': 'When', 'roles': ['who', 'when', 'does', 'what'], 'level': 'starter',
     'example': '我明天看电影'},
    {'id': 'want', 'name': 'Want to', 'roles': ['who', 'want', 'does', 'what'], 'level': 'starter',
     'example': '妈妈想喝茶'},
    {'id': 'notalso', 'name': 'Not / also / all', 'roles': ['who', 'adv', 'does', 'what'], 'level': 'starter',
     'example': '他不喝咖啡'},
    {'id': 'done', 'name': 'Done (了)', 'roles': ['who', 'when', 'does', 'what', 'end'], 'level': 'starter',
     'example': '我昨天看电影了'},
    {'id': 'where', 'name': 'Where', 'roles': ['who', 'when', 'where', 'does', 'what'], 'level': 'pro',
     'example': '我今天在家看电视'},
]

# --- ref's calls: shown when a tile of this role lands in the wrong spot ----------
calls = {
    'who': 'WHO starts the sentence (only a WHEN word may come before it): 哥哥打篮球.',
    'when': 'WHEN comes right after WHO (or at the very start), before WHERE and the action: 我明天在家看电视.',
    'want': '想 goes right before the action: 妈妈想喝茶.',
    'adv': '不, 也 and 都 go right before the action: 他不喝咖啡.',
    'where': 'WHERE (在…) comes after WHEN and right before the action: 我明天在家看电视.',
    'does': 'The action comes after WHO, WHEN and WHERE, and before WHAT: 我喝茶.',
    'what': 'WHAT comes right after the action, like English: 妈妈喝茶.',
    'end': '吗 and 了 go at the very end of the sentence: 你喜欢足球吗? · 我吃饭了.',
}

levels = [
    {'id': 'rookie', 'name': 'Rookie', 'patterns': ['basic', 'question'], 'labels': 'roles', 'colors': True},
    {'id': 'starter', 'name': 'Starter', 'patterns': ['basic', 'question', 'when', 'want', 'notalso', 'done'], 'labels': 'roles'},
    {'id': 'pro', 'name': 'Pro', 'patterns': ['basic', 'question', 'when', 'want', 'notalso', 'done', 'where'], 'labels': 'roles'},
    {'id': 'allstar', 'name': 'All-Star', 'patterns': ['basic', 'question', 'when', 'want', 'notalso', 'done', 'where'], 'labels': 'none'},
]

# --- check every id, then write ---------------------------------------------------
for p in people: need(p[0])
for v in verb_phrases: need(v['verb'], *( [v['object']] if v['object'] else []))
for t in times: need(*t['tiles'])
for p in places: need(*p['tiles'])
for k, e in extras.items():
    if k == 'decoys':
        for ids in e.values(): need(*ids)
    else:
        need(e['id'])

out = {
    'notes': 'Built by tools/build-lineup.py. Edit that script, not this file. '
             'Parts are combined by lineup/engine.js; each part needs a fluent check.',
    'people': [{'id': i, 'en': en, 'person': p, 'plural': pl, 'q': q} for i, en, p, pl, q in people],
    'verbPhrases': verb_phrases,
    'times': times,
    'places': places,
    'extras': extras,
    'patterns': patterns,
    'calls': calls,
    'levels': levels,
}
path = os.path.join(ROOT, 'data', 'lineup.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
    f.write('\n')
print(f'wrote {path}: {len(people)} people, {len(verb_phrases)} verb phrases, {len(times)} times, {len(places)} places')
