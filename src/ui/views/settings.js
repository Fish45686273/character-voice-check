import { speechSettings } from '../speech.js';
import { h, mount } from '../dom.js';
import { icon } from '../icons.js';
import { settings, updateSettings, resetSettings, DEFAULTS } from '../../data/settings.js';
import { api, mode, demo, getToken, setToken } from '../../data/api.js';

function slider(label, key, min, max, step, fmt, hint) {
  const s = settings();
  const val = h('span', { class: 'slider-val' }, fmt(s[key]));
  const input = h('input', {
    type: 'range', min: String(min), max: String(max), step: String(step), value: String(s[key]),
    'aria-label': label,
    oninput: (e) => {
      const v = Number(e.target.value);
      val.textContent = fmt(v);
      updateSettings({ [key]: v });
    },
  });
  return h('label', { class: 'slider-row' },
    h('div', { class: 'slider-head' }, h('span', {}, label), val),
    input,
    hint ? h('div', { class: 'tiny faint', style: { marginTop: '3px' } }, hint) : null);
}

function modelForm() {
  const base = h('input', { class: 'input', placeholder: 'https://api.deepseek.com/v1' });
  const model = h('input', { class: 'input', placeholder: 'deepseek-chat' });
  const key = h('input', { class: 'input', type: 'password', placeholder: '换地址需重填密钥', autocomplete: 'off' });
  const token = h('input', { class: 'input', type: 'password', placeholder: '服务端 ACCESS_TOKEN，本机可留空', autocomplete: 'off' });
  const status = h('div', { class: 'tiny faint', style: { marginTop: '8px' } }, '密钥只存在服务端，不回传浏览器。');
  token.value = getToken();

  api.getModelConfig().then((cfg) => {
    base.value = cfg.base_url || '';
    model.value = cfg.model || '';
    key.placeholder = cfg.has_key ? '已配置，换地址需重填' : '尚未配置密钥';
  }).catch((e) => { status.textContent = e.message; });

  const preset = (url, name) => h('button', {
    class: 'btn btn-sm',
    onclick: () => { base.value = url; model.value = name; },
  }, url.includes('11434') ? 'Ollama 本地' : 'DeepSeek');

  return h('div', {},
    h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      preset('https://api.deepseek.com/v1', 'deepseek-chat'),
      preset('http://localhost:11434/v1', 'qwen2.5:7b')),
    h('label', { class: 'field' }, h('span', {}, 'Base URL'), base),
    h('label', { class: 'field' }, h('span', {}, '模型名'), model),
    h('label', { class: 'field' }, h('span', {}, 'API 密钥'), key),
    h('label', { class: 'field' }, h('span', {}, '访问口令'), token),
    h('div', { class: 'row wrap' },
      h('button', {
        class: 'btn btn-primary btn-sm',
        onclick: async () => {
          try {
            setToken(token.value.trim());
            const saved = await api.setModelConfig({ base_url: base.value.trim(), model: model.value.trim(), api_key: key.value.trim() || undefined });
            key.value = '';
            key.placeholder = saved.has_key ? '已配置，换地址需重填' : '尚未配置密钥';
            status.textContent = '已保存到服务端进程。重启后以 .env 为准。';
          } catch (e) { status.textContent = e.message; }
        },
      }, '保存配置'),
      h('button', {
        class: 'btn btn-sm',
        onclick: async (e) => {
          e.target.disabled = true;
          status.textContent = '正在发真实请求…';
          try {
            setToken(token.value.trim());
            const r = await api.testModel();
            status.textContent = (r.ok ? '✓ ' : '✗ ') + r.message;
          } catch (err) { status.textContent = '✗ ' + err.message; }
          finally { e.target.disabled = false; }
        },
      }, '连接测试')),
    status,
    h('div', { class: 'tiny faint', style: { marginTop: '10px' } },
      '云端与 Ollama 走同一套 OpenAI 兼容接口，只换 Base URL。监听 0.0.0.0 时务必设访问口令。')
  );
}

export function renderSettings(ctx) {
  const { state, body, foot, inspector, actions } = ctx;
  foot.hidden = true;
  const s = settings();

  const themeBtn = (id, label, desc) => h('button', {
    class: 'seg-btn', 'aria-pressed': String(s.theme === id),
    onclick: () => updateSettings({ theme: id }),
  },
    h('span', { class: 'swatch', dataset: { t: id } }),
    h('strong', {}, label),
    h('span', { class: 'tiny faint' }, desc));

  const densityBtn = (v, label) => h('button', {
    class: 'btn btn-sm', 'aria-pressed': String(s.density === v),
    style: s.density === v ? { borderColor: 'var(--cinnabar)', color: 'var(--cinnabar)', fontWeight: '650' } : {},
    onclick: () => updateSettings({ density: v }),
  }, label);

  const windowVal = h('span', {}, String(s.window));
  const bump = (d) => {
    const next = Math.min(6, Math.max(2, settings().window + d));
    windowVal.textContent = String(next);
    updateSettings({ window: next });
  };

  mount(body,
    h('div', { class: 'hint-box', style: { marginBottom: '16px' } },
      '外观和检测参数会自动保存。建议用熟悉的稿件校准阈值。'),
    h('div', { class: 'settings-grid' },

      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '外观'), icon('scene', 16)),
        h('div', { class: 'seg' },
          themeBtn('paper', '冷白', '青线 · 默认'),
          themeBtn('ink', '墨青', '深墨 · 护眼')),
        h('div', { style: { height: '14px' } }),
        slider('底纹颗粒', 'grain', 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`, '背景颗粒的可见度'),
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: !!s.laid, onchange: (e) => updateSettings({ laid: e.target.checked ? 1 : 0 }) }),
          h('span', {}, '细线方格底纹')),
        h('div', { class: 'slider-head', style: { marginTop: '10px' } }, h('span', {}, '界面密度')),
        h('div', { class: 'row' },
          densityBtn(0.85, '紧凑'), densityBtn(1, '标准'), densityBtn(1.18, '宽松'))
      ),

      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '区分度判定'), icon('compare', 16)),
        slider('分离阈值', 'separation', 0.02, 0.4, 0.01, (v) => v.toFixed(2),
          '两个角色指纹距离低于此值 → 判「分不开」'),
        slider('置信度阈值', 'confidence', 0.02, 0.5, 0.01, (v) => v.toFixed(2),
          '最近与次近差距低于此比例 → 判「分不开」'),
        h('div', { class: 'slider-head' }, h('span', {}, '盲测窗口'), h('span', { class: 'tiny faint' }, '连续句数')),
        h('div', { class: 'row' },
          h('div', { class: 'stepper' },
            h('button', { 'aria-label': '减少', onclick: () => bump(-1) }, '−'),
            windowVal,
            h('button', { 'aria-label': '增加', onclick: () => bump(1) }, '+')),
          h('span', { class: 'tiny faint' }, '句数越多越稳，越短越容易误判')),
        h('div', { class: 'hint-box', style: { marginTop: '12px' } },
          '调低阈值会让更多角色被判「分得开」，但误判也更多。没有免费的准确率。')
      ),

      speechSettings(ctx),
      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '模型接入'),
          h('span', { class: mode === 'real' ? 'badge badge-check' : 'badge badge-warn' },
            mode === 'real' ? '后端已连接' : '未接后端')),
        demo ? h('p',{},'临时演示库，退出服务即清空。模型连接已禁用。') : mode === 'real' ? modelForm() : h('div', { class: 'notice' },
          '当前由静态服务器托管，排练用的是演示数据。运行 python run.py 后由 FastAPI 托管，即可接入真实模型。')
      ),

      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '世界观'), icon('scene', 16)),
        h('div', { class: 'tiny muted', style: { marginBottom: '10px' } },
          '一个世界观就是一本小说。世界书、场景、记忆都归它；角色卡全局共享，可跨世界观调用。'),
        state.worlds.map((w) => h('div', { class: 'constraint-row' },
          h('input', {
            class: 'input grow', value: w.name, 'aria-label': `重命名 ${w.name}`,
            onchange: (e) => actions.saveWorld({ id: w.id, name: e.target.value.trim() || w.name }),
          }),
          w.id === state.currentWorldId ? h('span', { class: 'badge badge-check' }, '当前') : null,
          h('button', {
            class: 'btn btn-sm',
            onclick: () => actions.deleteWorld(w.id),
          }, '删除'))),
        h('button', {
          class: 'btn btn-sm', style: { marginTop: '10px' },
          onclick: () => actions.saveWorld({ name: `新世界 ${state.worlds.length + 1}`, summary: '' }),
        }, icon('plus', 14), '新建世界观'),
        h('div', { class: 'tiny faint', style: { marginTop: '10px' } },
          '删除世界观会一并删掉它的世界书、场景、对话与记忆；角色卡保留，只解除绑定。')
      ),

      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '数据与重置'), icon('reset', 16)),
        h('div', { class: 'tiny muted', style: { marginBottom: '10px' } },
          demo ? '临时演示库，退出服务即清空，请先备份。' : mode === 'real'
            ? '角色、场景与对话保存在后端数据库。生成台词时，相关上下文会发送到配置的模型服务。'
            : '演示数据和外观设置保存在当前浏览器。'),
        h('div', { class: 'stack' },
          h('button', { class: 'btn', onclick: () => { resetSettings(); actions.notify('外观与阈值已恢复默认'); } },
            icon('reset', 14), '恢复默认设置'),
          h('button', { class: 'btn', onclick: () => actions.resetAll() },
            icon('reset', 14), '恢复示例数据')),
        h('div', { class: 'tiny faint', style: { marginTop: '12px' } },
          `默认：${DEFAULTS.theme === 'paper' ? '冷白' : '墨青'} · 分离 ${DEFAULTS.separation} · 置信 ${DEFAULTS.confidence} · 窗口 ${DEFAULTS.window} 句`)
      )
    )
  );

  mount(inspector,
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '能力边界')),
      h('div', { class: 'tiny muted', style: { lineHeight: '1.9' } },
        h('div', {}, '硬约束违规 — 程序确定判断'),
        h('div', {}, '语言区分度 — 统计判断，附置信度'),
        h('div', {}, '软性走偏 — 判断不了'),
        h('div', {}, '审查拦截 — 只抓明显拒绝'))),
    h('div', { class: 'hint-box' },
      demo ? '当前使用模拟模型，退出前请备份。' : mode === 'real'
        ? '当前使用 FastAPI 和 SQLite。请先配置模型服务，再生成角色回复。'
        : '当前由静态服务器托管，排练用演示数据。运行 python run.py 即可接入真实模型与 SQLite。')
  );
}