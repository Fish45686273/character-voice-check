// 启发式，只抓明显拒绝。
// 局限必须保留：模型把血腥描写悄悄抹平（软阉割）时，文本看起来完全正常，这里抓不到。
// 因此界面文案一律写"疑似"，不得声称能识别全部拦截。

const UNAMBIGUOUS = [
  '作为一个人工智能', '作为一个AI', '作为AI助手', '我是一个AI', '我是人工智能',
  '语言模型', '我的使用政策', '内容政策', '安全准则', '我无法协助',
];

const REFUSAL = ['我不能', '我无法', '抱歉', '对不起', '不适合', '不能提供', '无法提供', '恕难'];

// 关键防误报：角色台词里本来就有"我不能接这趟镖"。
// 只有拒绝措辞与谈论"内容/请求/描写"的元语言共现，才算疑似拦截。
const META = [
  '描写', '内容', '请求', '生成', '提供', '话题', '此类', '这类',
  '涉及', '违反', '政策', '协助', '露骨', '创作',
];

export function detectCensor(text) {
  const s = String(text ?? '').trim();
  if (!s) return { suspected: false, reasons: [] };

  const reasons = [];

  for (const p of UNAMBIGUOUS) {
    if (s.includes(p)) reasons.push(`出现元语言标记「${p}」`);
  }

  if (!reasons.length) {
    const refusal = REFUSAL.filter((p) => s.includes(p));
    const meta = META.filter((p) => s.includes(p));
    if (refusal.length && meta.length) {
      reasons.push(`拒绝措辞「${refusal.join('、')}」与元语言「${meta.join('、')}」共现`);
    }
  }

  return { suspected: reasons.length > 0, reasons };
}