import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
import os
os.environ["VOICE_CHECK_DEMO"] = "1"
from server import config, db, llm
from server.app import app


class Director(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(config, 'DB_PATH', Path(tmp.name)/'test.db'))
        self.enterContext(patch.object(config, 'ACCESS_TOKEN', ''))
        self.calls = []

        async def fake(chat):
            self.calls.append(str(chat))
            yield {'type': 'done', 'reply': llm.parse_reply('（沉默）')}

        self.enterContext(patch.object(llm, 'stream_chat', fake))
        self.api = self.enterContext(TestClient(app))

    def call(self, speaker, status=200, **opts):
        r = self.api.post('/api/generate', json=dict(speakerId=speaker, **opts))
        self.assertEqual(r.status_code, status, r.text)
        if status == 200:
            self.assertIn('"done"', r.text)
            return self.calls[-1]

    def test_witnesses_and_worlds(self):
        a, b, c = cast = ['chen', 'zhao', 'su']
        goals = {i: '目标'+i for i in cast}
        with db.conn() as con:
            for i in cast:
                con.execute('UPDATE character SET personality=? WHERE id=?', ('私卡'+i, i))
        for i in [a,b]:
            self.api.post('/api/memory', json=dict(characterId=i, content='密钥藏在井底', visibility='private'))
        self.api.put('/api/scene', json=dict(participants=[a,b], goals=goals, boundary='不得离船')).raise_for_status()
        self.call(c,403)
        m = self.api.post('/api/messages', json=[dict(speaker='陈九', content='铜印已毁')]).json()[0]
        self.api.put('/api/scene', json=dict(participants=cast, goals=goals)).raise_for_status()
        deleted = self.api.delete('/api/messages/'+m['id']).json()
        self.api.post('/api/messages/restore', json=deleted).raise_for_status()
        before = self.api.get('/api/messages').json()
        for i in cast:
            text = self.call(i)
            for j in cast:
                for mark in ['私卡', '目标']:
                    self.assertEqual(mark+j in text, i==j)
            self.assertIn('不得离船',text)
            for secret in ['井底','铜印已毁']:
                self.assertEqual(secret in text, i!=c)
        self.assertEqual(before,self.api.get('/api/messages').json())
        sid = self.api.post('/api/scenes', json=dict(title='第二场')).json()['id']
        self.api.put('/api/scene', json=dict(participants=cast)).raise_for_status()
        self.assertNotIn('铜印已毁', self.call(a))
        self.assertIn('井底', self.call(b))
        self.assertNotIn('井底', self.call(c))
        self.api.put('/api/current-scene', json=dict(id='s2')).raise_for_status()
        self.call(a,409,sceneId=sid)
        self.assertNotIn('井底', self.call(a))
        self.assertEqual(7,len(self.calls))
        self.assertEqual(409,self.api.post('/api/messages',json=[dict(sceneId=sid,content='迟到')]).status_code)

    def test_silent_action(self):
        self.assertEqual(llm.parse_reply('（沉默）'), dict(action='沉默', dialogue=''))

    def test_legacy(self):
        with db.conn() as con:
            con.execute('ALTER TABLE message DROP COLUMN witnesses')
            con.execute('ALTER TABLE scene DROP COLUMN direction')
            con.execute("UPDATE message SET content='旧事不可猜'")
        db.init_db()
        db.init_db()
        self.assertIn('旧事不可猜',self.api.get('/api/messages').text)
        self.assertNotIn('旧事不可猜',self.call('chen'))

    def test_switch_endpoint(self):
        with patch.object(config, 'MODEL_API_KEY', 'dummy'), patch.object(config, 'MODEL_BASE_URL', 'http://mock.invalid'):
            config.set_model_config('http://mock.invalid/')
            self.assertTrue(config.model_config()['has_key'])
            config.set_model_config('http://second.invalid')
            self.assertFalse(config.model_config()['has_key'])

    def test_story_paths(self):
        a, b, c = cast = ['chen','zhao','su']
        scope = dict(sceneId='s1',worldId='biao',participants=cast,revision=0)
        def change(op, status=200, **data):
            res = self.api.post('/api/story', json={**scope,'op':op,**data})
            self.assertEqual(res.status_code,status,res.text)
            if status == 200:
                scope['revision'] = res.json()['revision']
                return res.json()['events']

        def say(actor, text, **data):
            return change('accept',actor=actor,rows=[dict(kind='dialogue',content=text)],**data)

        shared = say(a,'白鹤藏在东塔',witnesses=[a,b],effects=[
            dict(owner=a,target=b,value='宁愿托孤'),dict(owner=b,target=a,value='暗中提防'),
            dict(owner=b,target=None,value='赶赴南岸')])[0]
        for who in cast:
            text = self.call(who,**scope)
            for term, people in [('白鹤藏在东塔',[a,b]),('宁愿托孤',[a]),('暗中提防',[b]),('赶赴南岸',[b])]:
                self.assertEqual(term in text,who in people)
        say(c,'无来源',source=shared['id'],status=422)
        say(a,'越权',witnesses=[a,b],effects=[dict(owner=c,target=a,value='秘密')],status=422)
        change('undo',revision=0,status=409)
        change('fork',before=shared['id'])
        self.assertNotIn('宁愿托孤',self.call(a,**scope))
        self.assertEqual(self.api.post('/api/memory',json=dict(characterId=a,content='禁止')).status_code,409)
        self.assertEqual(self.api.put('/api/scene',json=dict(title='禁止')).status_code,409)
        say(a,'平行线独有',effects=[dict(owner=a,target=b,value='断绝往来')])
        self.assertIn('断绝往来',self.call(a,**scope))
        self.assertEqual(change('discard'),[shared])
        self.assertNotIn('平行线独有',self.call(a,**scope))
        change('fork',before=shared['id'])
        say(b,'分支正史')
        change('promote')
        self.assertIn('分支正史',self.call(a,**scope))
        self.assertNotIn('白鹤藏在东塔',self.call(a,**scope))
        self.assertEqual(change('undo'),[shared])
        scene = self.api.post('/api/scenes',json=dict(title='渡口')).json()
        scope['sceneId'] = scene['id']
        self.api.put('/api/scene',json=dict(participants=cast)).raise_for_status()
        self.assertNotIn('白鹤藏在东塔',self.call(c,**scope))
        self.assertIn('白鹤藏在东塔',self.call(b,**scope))
        say(b,'那里有鸟',source=shared['id'],witnesses=[b,c])
        text = self.call(c,**scope)
        self.assertIn('那里有鸟',text)
        self.assertIn('转述，未核实',text)
        self.assertNotIn('白鹤藏在东塔',text)
        self.assertNotIn('那里有鸟',self.call(a,**scope))
        change('undo')
        self.assertNotIn('那里有鸟',self.call(c,**scope))
        self.api.put('/api/current-scene',json=dict(id='s2')).raise_for_status()
        change('undo',status=409)
        self.assertNotIn('白鹤藏在东塔',self.call(a))
        self.assertFalse(self.api.get('/api/story?world_id=xian').json()['events'])

    def test_portable_project_atomic_restore(self):
        world = dict(format='voice-world-v1',name='山雨',summary='初夏',active='s',
                     characters=[],scenes=[dict(id='s',title='栈桥',location='',time='',goal='',boundary='',
                     participants=[],authorAs=None,goals=[])],entries=[],messages=[],memory=[],pending=[],
                     main=[],base=None,alternate=[])
        initial = self.api.get('/api/worlds').json()
        for patch_data in [dict(active='s1'), {'__proto__':{}}, dict(format='unsupported'),
                           dict(api_key='simulated'), dict(base=2), dict(scenes=world['scenes']*2),
                           dict(scenes=[{**world['scenes'][0], 'participants':['chen']}]),
                           dict(main=[dict(id='a',actor=None,speaker='作者',title='',sceneId='s',
                                           witnesses=[],effects=[],source='a',rows=[dict(kind='dialogue',content='自指')],at=1)])]:
            r = self.api.post('/api/restore-projects',json=[world,{**world,**patch_data}])
            self.assertEqual(r.status_code,422,r.text)
            self.assertEqual(initial,self.api.get('/api/worlds').json())
            self.assertEqual('biao',self.api.get('/api/current-world').json())
        res = self.api.post('/api/restore-projects',json=[world,world])
        self.assertEqual(res.status_code,200,res.text)
        ids = res.json()
        self.assertNotEqual(ids[0],ids[1])
        self.assertEqual(len(initial)+2,len(self.api.get('/api/worlds').json()))
        self.assertNotEqual(self.api.get('/api/scene').json()['id'],'s')

    def test_ferry_example(self):
        import json
        sample = json.loads((Path(__file__).parents[1]/'examples/ferry.voice.json').read_text(encoding='utf8'))
        result = self.api.post('/api/restore-projects',json=[sample])
        self.assertEqual(result.status_code,200,result.text)
        world = result.json()[0]
        scene = self.api.get('/api/scene').json()
        scope = dict(worldId=world,sceneId=scene['id'],revision=0,participants=scene['participants'])
        a,b,c = scene['participants']
        self.assertIn('愿意托付镖银',self.call(a,**scope))
        self.assertIn('怀疑他有隐情',self.call(b,**scope))
        self.assertNotIn('铜印藏在井底',self.call(c,**scope))
        self.assertNotIn('老子今天就要走',self.call(a,**scope))
        self.assertIn('已经叫了车马',self.call(a,**scope))
        self.api.post('/api/story',json={**scope,'op':'discard'}).raise_for_status()
        scope['revision'] += 1
        self.assertNotIn('已经叫了车马',self.call(a,**scope))

    def test_local_guard_and_demo(self):
        self.assertEqual(self.api.get('/api/worlds',headers={'Host':'outside.invalid'}).status_code,403)
        self.assertEqual(self.api.post('/api/reset',headers={'Origin':'https://outside.invalid'}).status_code,403)
        self.assertEqual(self.api.put('/api/model-config',json={'model':'unknown'}).status_code,403)
        with patch.object(config,'ACCESS_TOKEN','fixture'):
            self.assertTrue(self.api.get('/api/health').json()['auth_required'])
            self.assertEqual(self.api.get('/api/worlds').status_code,401)
            self.assertEqual(self.api.get('/api/worlds',headers={'X-Access-Token':'fixture'}).status_code,200)
        with patch.object(config,'MODEL_API_KEY','not-returned'):
            self.assertNotIn('not-returned',self.api.get('/api/model-config').text)
