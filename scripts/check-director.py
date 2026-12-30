"""Run from project root with PYTHONPATH=. and a static demo on port 5173."""
import asyncio
import json
import shutil
import tempfile
import threading
import time
from pathlib import Path

import uvicorn
from playwright.sync_api import sync_playwright
import os
os.environ["VOICE_CHECK_DEMO"] = "1"
from server import config, llm
from server.app import app

calls = []


async def fake(chat):
    calls.append(chat)
    yield dict(type='delta', text='临时片段')
    await asyncio.sleep(0.65)
    yield dict(type='done', reply=llm.parse_reply('（摇头）我不去。'))


def check(page, port):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(5000)
    page.goto(f'http://127.0.0.1:{port}')
    def click(name):
        page.get_by_role('button',name=name,exact=True).click()
    def ready():
        page.locator('#composerInput').wait_for()
    ready()
    page.locator('#openScene').click()
    page.get_by_label('场景边界（公开）').fill('不得离船')
    page.get_by_label('陈九 · 短期目标（仅本人）').fill('保住船票')
    click('保存')
    page.wait_for_timeout(700)
    count = page.locator('.line-dialogue').count()
    click('演一步')
    if port == 8027:
        page.wait_for_function("document.querySelector('#stageFoot textarea')?.value === '临时片段'")
    click('中断')
    page.wait_for_timeout(850)
    ready()
    assert page.locator('.line-dialogue').count() == count
    click('演一步')
    page.locator('#stageFoot').get_by_role('button', name='重试').click()
    click('弃用')
    ready()
    assert page.locator('.line-dialogue').count() == count
    click('自动选角一步')
    page.get_by_role('button',name='采纳').wait_for()
    page.wait_for_timeout(850)
    if port == 8027:
        assert len(calls) == 4, len(calls)
        assert '保住船票' in str(calls[0]) and '不得离船' in str(calls[0])
        assert '临时片段' not in str(calls)
    page.get_by_label('演绎草稿').fill('（抬头）我守在这里。')
    click('采纳')
    ready()
    page.reload()
    ready()
    assert page.locator('.line-dialogue').count() == count+1
    assert page.locator('.line-dialogue').filter(has_text='我守在这里').count()==1
    assert not errors, errors
    print(port,'PASS scene settings / interrupt / retry / discard / auto step / edit / accept / reload')


    def history(parallel=False):
        click(('平行线' if parallel else '正史')+' · 事件与分支')

    def draft(text):
        click('演一步')
        page.get_by_role('button',name='采纳',exact=True).wait_for()
        page.get_by_label('演绎草稿').fill(text)

    def accept():
        click('采纳')
        ready()

    def fork():
        history()
        page.get_by_role('button', name='从这句前另演').first.click()
        page.get_by_text('平行线 · 事件与分支',exact=True).wait_for()

    draft('白鹤藏在东塔。')
    click('见闻与后果')
    panel = page.locator('#drawerPanel')
    panel.get_by_label('苏婉',exact=True).uncheck()
    for owner,target,value in [('chen','zhao','愿意托孤'),('zhao','chen','怀疑其动机'),('chen','','取回铜铃')]:
        click('添加变化')
        panel.get_by_label('谁发生变化').last.select_option(owner)
        panel.get_by_label('关系对象或目标').last.select_option(target)
        panel.get_by_label('变化内容').last.fill(value)
    click('保存到草稿')
    accept()
    fork()
    assert '白鹤藏在东塔' not in page.locator('#stageBody').inner_text()
    draft('另寻出口。')
    accept()
    history(True)
    click('弃用分支')
    page.get_by_text('正史 · 事件与分支',exact=True).wait_for()
    assert '白鹤藏在东塔' in page.locator('#stageBody').inner_text()
    fork()
    draft('我们留下。')
    accept()
    history(True)
    click('采纳为正史')
    page.get_by_text('正史 · 事件与分支',exact=True).wait_for()
    assert '我们留下' in page.locator('#stageBody').inner_text()
    history()
    click('回退上一步')
    page.locator('.line-dialogue').filter(has_text='白鹤藏在东塔').wait_for()
    page.locator('#openScene').click()
    click('新建空白场景（不保存当前修改）')
    page.locator('h1').filter(has_text='新场景').wait_for()
    page.locator('#openScene').click()
    for name in ['陈九','赵铁头','苏婉']:
        panel.locator('label.switch').filter(has_text=name).first.locator('input').check()
    click('保存')
    page.wait_for_timeout(750)
    for who in ['chen','zhao','su']:
        page.get_by_label('点名下一个发言者').select_option(who)
        draft('再见。')
        if port == 8027:
            chat = str(calls[-1])
            assert ('白鹤藏在东塔' in chat) == (who != 'su')
            assert ('愿意托孤' in chat) == (who == 'chen')
            assert ('取回铜铃' in chat) == (who == 'chen')
            assert ('怀疑其动机' in chat) == (who == 'zhao')
            assert '另寻出口' not in chat and '我们留下' not in chat
        click('弃用')
    page.locator('#composerInput').fill('走吧。')
    click('发送并记录')
    click('弃用')
    ready()
    assert '走吧' in page.locator('#stageBody').inner_text()
    assert not errors, errors
    print(port,'PASS audience / directional effects / fork / discard / promote / undo / second scene / 3 speakers')


    def tab(name):
        page.locator('.rail-btn').filter(has_text=name).click()

    def download(label):
        with page.expect_download() as got:
            click(label)
        return got.value.path().read_bytes()

    refs = {
        '陈九':'他娘的，老子今天就要走！老子倒要看看谁敢拦路！',
        '赵铁头':'小的明白，您还有其他吩咐吗？小的这就去请掌柜来好吗？',
        '苏婉':'倘若阁下不嫌此地简陋，便请稍坐。方才小女子已经备好茶水。'
    }
    for name, ref in refs.items():
        page.locator('.char-row').filter(has_text=name).first.click()
        panel.get_by_label('参考台词',exact=True).fill(ref)
        panel.get_by_role('button',name='保存',exact=True).click()
        page.wait_for_timeout(500)
    page.get_by_label('点名下一个发言者').select_option('chen')
    draft('好。')
    click('检查台词')
    assert '待测样本不足' in page.locator('#stageFoot').inner_text()
    page.get_by_label('演绎草稿').fill('倘若阁下愿意先行一步，便请动身。方才小女子已经叫了车马。')
    click('检查台词')
    report = page.locator('#stageFoot').inner_text()
    assert '可能串音' in report and '苏婉' in report and '语域违规' in report, report
    accept()
    tab('指纹')
    click('对照参考台词')
    assert '待测 ·' in page.locator('#stageBody').inner_text()
    tab('排练')
    fork()
    draft('（折起信纸）暂且留步。')
    accept()
    draft('不应导出的草稿。')
    tab('导出')
    preview = page.get_by_label('可编辑成稿')
    assert '小女子' in preview.input_value() and '暂且留步' not in preview.input_value()
    page.get_by_label('成稿来源').select_option('alt')
    text = preview.input_value()
    assert '折起信纸' in text and '“暂且留步。”' in text and '小女子' not in text
    assert not any(k in text for k in ['不应导出','白鹤','愿意托孤','取回铜铃','api_key'])
    preview.fill(text+'\n手动整理。')
    assert download('下载 .txt').decode().endswith('手动整理。')
    tab('排练')
    click('弃用')
    tab('导出')
    raw = download('备份当前世界')
    pack = json.loads(raw)
    assert len(pack['scenes']) == 2 and pack['alternate'] and pack['memory']
    assert not any(x in raw.decode() for x in ['不应导出','MODEL_API_KEY','云海宗'])
    source = page.get_by_label('恢复备份')
    def file(name, data):
        return dict(name=name+'.json',mimeType='application/json',buffer=data)
    bad = json.loads(raw)
    bad['scenes'][0]['participants'][0] = 'no-such-person'
    source.set_input_files([file('valid',raw), file('invalid',json.dumps(bad).encode())])
    page.get_by_text('导入失败',exact=False).wait_for()
    page.on('dialog',lambda dialog: dialog.accept())
    source.set_input_files([file('one',raw),file('two',raw)])
    page.locator('.book-title').filter(has_text='副本').wait_for()
    page.reload()
    ready()
    assert '暂且留步' in page.locator('#stageBody').inner_text()
    history(True)
    click('弃用分支')
    page.get_by_text('正史 · 事件与分支',exact=True).wait_for()
    assert '小女子' in page.locator('#stageBody').inner_text()
    tab('导出')
    restored = json.loads(download('备份当前世界'))
    assert restored['main'][1]['effects'][0]['owner'] == restored['characters'][0]['id']
    assert restored['characters'][0]['rules']['references'] == [refs['陈九']]
    assert restored['active'] != pack['active']
    assert not errors,errors
    print(port,'PASS reference samples / draft evidence / blind test / clean TXT / alternate / reject broken batch / restore two copies / reload')


def check_speech(page, port):
    """Intercept a fictional loopback endpoint. Audio output stays in headless Chromium."""
    import io
    import wave
    requests, errors = [], []
    output = io.BytesIO()
    with wave.open(output,'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(bytes(6400))

    endpoint = 'http://127.0.0.1:18976/mock'
    def serve(route):
        headers = {'Access-Control-Allow-Origin': f'http://127.0.0.1:{port}',
                   'Access-Control-Allow-Methods':'POST', 'Access-Control-Allow-Headers':'Content-Type'}
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204,headers=headers)
        requests.append(route.request.post_data_json)
        route.fulfill(status=503 if len(requests)==1 else 200, body=output.getvalue(),
                      headers=headers,content_type='audio/wav')
    page.route(endpoint,serve)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""window.ends=0; window.starts=0;
      document.addEventListener("DOMContentLoaded",()=>{
        const RealAudio=window.Audio;
        window.Audio=class extends RealAudio {
          constructor(){super();this.addEventListener('ended',()=>window.ends++);
            this.addEventListener('playing',()=>window.starts++);}
        };
      });""")
    page.set_default_timeout(8000)
    page.goto(f'http://127.0.0.1:{port}/')
    def tab(name):
        page.locator('.rail-btn').filter(has_text=name).click()
    def click(name):
        page.get_by_role('button',name=name,exact=True).first.click()
    def setup(mode):
        tab('设置')
        page.get_by_label('朗读角色').select_option(label='陈九')
        page.get_by_label('朗读方式').select_option(mode)
    def save():
        click('保存朗读设置')
        tab('排练')
    page.wait_for_selector('#composerInput')
    assert page.get_by_text('朗读台词',exact=True).count() == 0
    setup('mock')
    page.get_by_label('模拟音色').select_option('soft')
    save()
    click('朗读台词')
    page.wait_for_function('window.starts === 1')
    click('停止朗读')
    click('朗读台词')
    page.wait_for_function('window.ends >= 1')
    assert not requests
    setup('local')
    page.get_by_label('本机适配器地址').fill('https://example.invalid/private')
    page.get_by_label('音色代号').fill('guide')
    click('保存朗读设置')
    page.get_by_text('请填本机适配器完整地址',exact=False).wait_for()
    page.get_by_label('本机适配器地址').fill(endpoint)
    save()
    click('演一步')
    page.get_by_role('button',name='采纳',exact=True).wait_for()
    page.get_by_label('演绎草稿').fill('（压低声音）雨停了。')
    click('试听草稿')
    click('重试朗读')
    page.wait_for_function('window.ends >= 2')
    click('试听草稿')
    page.wait_for_function('window.ends >= 3')
    assert requests == [dict(text='雨停了。',voice='guide',speed=1)]*2,requests
    setup('local')
    page.get_by_label('音色代号').fill('other')
    save()
    click('试听草稿')
    page.wait_for_function('window.ends >= 4')
    assert len(requests)==3 and requests[-1]['voice']=='other'
    click('采纳')
    page.wait_for_selector('#composerInput')
    page.locator('.msg').filter(has_text='雨停了。').last.get_by_text('朗读台词',exact=True).click()
    page.wait_for_function('window.ends >= 5')
    assert len(requests)==4
    tab('设置')
    click('全部关闭并清缓存')
    tab('排练')
    assert not page.get_by_text('朗读台词',exact=True).count()
    page.locator('#brandBtn').click()
    page.get_by_label('新世界观名称').fill('空白测试书')
    click('创建并切过去')
    page.locator('.book-title').filter(has_text='空白测试书').wait_for()
    click('演一步')
    page.get_by_text('请先在场景设置中添加可演绎的角色').wait_for()
    tab('设置')
    page.get_by_text('请先在场景设置里添加角色。').wait_for()
    assert len(requests)==4 and not errors,errors
    print(port,'PASS speech off / mock WAV playback / stop / URL guard / failure + retry / cache / change voice / accepted dialogue / disable / empty world')


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    config.DB_PATH = Path(tmp)/'mock.db'
    config.ACCESS_TOKEN = ''
    llm.stream_chat = fake
    server = uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=8027,log_level='error'))
    thread = threading.Thread(target=server.run,daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(.05)
        assert server.started
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        for port in [8027,int(os.environ.get('STATIC_PORT','5173'))]:
            if not os.environ.get('SPEECH_ONLY'):
                check(browser.new_page(), port)
            check_speech(browser.new_page(), port)
        browser.close()
    finally:
        server.should_exit = True
        thread.join(5)
