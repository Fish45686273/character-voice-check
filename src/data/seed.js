// 种子数据：两个世界观，演示设定隔离与角色卡跨世界观调用。
// 赵铁头与陈九的指纹重合是真实台词算出来的，不是硬编码告警。

export const worlds = [
  { id: 'biao', name: '雨夜镖局', summary: '架空古代，镖行江湖。有官府、有科举，没有电报火枪。' },
  { id: 'xian', name: '云海仙途', summary: '修真世界，宗门林立。有飞剑灵根，没有镖局镖银。' },
];

export const currentWorldId = 'biao';

export const characters = [
  {
    id: 'chen', name: '陈九', tint: 'cinnabar', originWorldId: 'biao',
    identity: '镖局老镖师，跑了二十年北路',
    personality: '暴躁、护短、认死理',
    speech_style: '短句、粗话、爱用反问',
    card: {
      self_reference: { allow: ['老子', '我'], deny: ['在下', '本人', '鄙人'] },
      catchphrase: ['他娘的'],
      register_deny: ['然而', '倘若', '方才', '岂非', '甚是'],
      max_sentence_len: 30,
    },
    worldRules: {
      biao: {
        address: { 林小满: { allow: ['小子'], deny: ['林公子', '少侠'] }, 苏婉: { allow: ['姑娘'], deny: ['夫人', '小姐'] } },
        knowledge_deny: ['电报', '火枪', '圣旨', '科举'],
        knowledge_notes: '不识字，不能读信；没进过京城',
      },
    },
  },
  {
    id: 'zhao', name: '赵铁头', tint: 'amber', originWorldId: 'biao',
    identity: '镖局老镖师，跑了十几年北路',
    personality: '暴躁、护短、认死理',
    speech_style: '短句、粗话、爱用反问',
    card: {
      self_reference: { allow: ['老子', '我'], deny: ['在下', '本人'] },
      catchphrase: ['他娘的'],
      register_deny: ['然而', '倘若', '方才', '岂非'],
      max_sentence_len: 30,
    },
    worldRules: {
      biao: {
        address: { 林小满: { allow: ['小子'], deny: ['林公子', '少侠'] }, 苏婉: { allow: ['姑娘'], deny: ['夫人'] } },
        knowledge_deny: ['电报', '火枪', '圣旨'],
        knowledge_notes: '不识字；没进过京城',
      },
    },
  },
  {
    id: 'su', name: '苏婉', tint: 'indigo', originWorldId: 'biao',
    identity: '官家小姐，随父赴任途中滞留镖局',
    personality: '克制、守礼、心思细',
    speech_style: '长句、文言词、少用感叹',
    card: {
      self_reference: { allow: ['小女子', '我'], deny: ['老子', '本姑娘'] },
      catchphrase: [],
      register_deny: ['他娘的', '老子', '滚'],
      max_sentence_len: 60,
    },
    worldRules: {
      biao: {
        address: { 林小满: { allow: ['公子', '林公子'], deny: ['小子'] }, 陈九: { allow: ['陈镖师', '老镖师'], deny: ['老头'] } },
        knowledge_deny: [],
        knowledge_notes: '读过书，识得官文',
      },
    },
  },
  {
    id: 'lin', name: '林小满', tint: 'bamboo', originWorldId: 'biao',
    identity: '年轻东家，刚接手镖局',
    personality: '急、要面子、怕出事',
    speech_style: '中短句，爱讲道理',
    card: {
      self_reference: { allow: ['我'], deny: ['老子', '在下'] },
      catchphrase: [], register_deny: [], max_sentence_len: 45,
    },
    worldRules: { biao: { address: { 陈九: { allow: ['陈九', '老陈'], deny: ['老东西'] } }, knowledge_deny: [], knowledge_notes: '' } },
  },
  {
    id: 'liu', name: '柳账房', tint: 'cyan', originWorldId: 'biao',
    identity: '镖局账房',
    personality: '谨慎、算得细',
    speech_style: '爱带数目与账目术语',
    card: {
      self_reference: { allow: ['我', '小的'], deny: ['老子'] },
      catchphrase: ['账上'], register_deny: [], max_sentence_len: 50,
    },
    worldRules: { biao: { address: { 林小满: { allow: ['东家'], deny: ['小子'] } }, knowledge_deny: ['火枪'], knowledge_notes: '识字，管账' } },
  },
  {
    id: 'ya', name: '哑婆', tint: 'violet', originWorldId: 'biao',
    identity: '镖局灶上的老仆',
    personality: '沉默',
    speech_style: '不说话，只有动作',
    card: { self_reference: { allow: [], deny: [] }, catchphrase: [], register_deny: [], max_sentence_len: 0 },
    worldRules: { biao: { address: {}, knowledge_deny: [], knowledge_notes: '不能言语' } },
  },
  {
    id: 'shen', name: '沈青梧', tint: 'indigo', originWorldId: 'xian',
    identity: '云海宗执剑长老',
    personality: '冷峻、寡言、不解释',
    speech_style: '极短句，几乎不用语气词',
    card: {
      self_reference: { allow: ['我'], deny: ['老子', '本座'] },
      catchphrase: [],
      register_deny: ['他娘的', '老子'],
      max_sentence_len: 16,
    },
    worldRules: {
      xian: {
        address: { 白鹿: { allow: ['白鹿', '师妹'], deny: ['丫头'] } },
        knowledge_deny: ['镖银', '镖局', '科举'],
        knowledge_notes: '只识剑诀，不通凡俗账目',
      },
    },
  },
  {
    id: 'bai', name: '白鹿', tint: 'bamboo', originWorldId: 'xian',
    identity: '云海宗丹修',
    personality: '话多、爱操心、什么都要数一遍',
    speech_style: '长句，爱列数目与药名',
    card: {
      self_reference: { allow: ['我'], deny: ['老子', '本座'] },
      catchphrase: ['缺一不可'],
      register_deny: [],
      max_sentence_len: 55,
    },
    worldRules: {
      xian: {
        address: { 沈青梧: { allow: ['师姐', '长老'], deny: ['喂'] } },
        knowledge_deny: ['镖银', '镖局'],
        knowledge_notes: '识药理，不识剑',
      },
    },
  },
];

export const worldEntries = [
  { id: 'w1', worldId: 'biao', keywords: ['镖', '接镖', '押镖'], content: '镖局规矩：接镖先付三成，死伤由镖局担，失镖照价赔。', alwaysOn: true },
  { id: 'w2', worldId: 'biao', keywords: ['北路', '雨', '路'], content: '北路入秋后连雨，上月塌了一段栈道，死了七个人。', alwaysOn: false },
  { id: 'w3', worldId: 'biao', keywords: ['官家', '小姐', '苏婉'], content: '苏婉之父即将赴任，官家身份不宜声张。', alwaysOn: false },
  { id: 'w4', worldId: 'xian', keywords: ['剑', '试剑', '出剑'], content: '云海宗试剑：剑不出鞘三次者，逐出内门。', alwaysOn: true },
  { id: 'w5', worldId: 'xian', keywords: ['灵根', '丹', '药'], content: '灵根驳杂者需以三味药引压住，缺一味则反噬。', alwaysOn: false },
];

export const scenes = [
  {
    id: 's1', worldId: 'biao', title: '雨夜镖局',
    location: '镖局后院', time: '亥时，雨未停', goal: '说服陈九接下这趟镖',
    participants: ['chen', 'zhao', 'su'], authorAs: 'lin',
  },
  {
    id: 's2', worldId: 'xian', title: '山门试剑',
    location: '云海宗试剑台', time: '卯时，雾未散', goal: '让外来者明白剑不是镖',
    participants: ['shen', 'bai', 'chen'], authorAs: 'lin',
  },
];

export const currentSceneByWorld = { biao: 's1', xian: 's2' };

let seq = 0;
const m = (sceneId, speaker, kind, content) => ({
  id: 'm' + (++seq), sceneId, speaker, kind, content, createdAt: Date.now() + seq,
});

export const messages = [
  m('s1', '林小满', 'action', '把银子推过去'),
  m('s1', '林小满', 'dialogue', '陈九，这趟镖你必须接。'),
  m('s1', '陈九', 'action', '把酒碗往桌上一顿'),
  m('s1', '陈九', 'dialogue', '小子，这趟镖老子不接。'),
  m('s1', '赵铁头', 'action', '跟着把碗放下'),
  m('s1', '赵铁头', 'dialogue', '小子，这镖老子也不接。'),
  m('s1', '林小满', 'dialogue', '三成已经付了，你们两个都不接，我怎么跟人家交代？'),
  m('s1', '陈九', 'dialogue', '他娘的，雨还没停，路子就断了。'),
  m('s1', '赵铁头', 'dialogue', '他娘的，雨太大，走不得。'),
  m('s1', '苏婉', 'action', '将茶盏轻轻搁下'),
  m('s1', '苏婉', 'dialogue', '小女子以为，倘若此刻贸然北上，岂非自陷险境。'),
  m('s1', '林小满', 'dialogue', '那你说该怎么办？'),
  m('s1', '陈九', 'dialogue', '在下以为，倘若此刻发一封电报去京城，岂非更稳妥？'),
  m('s1', '苏婉', 'dialogue', '敢问公子，可曾想过家中双亲。'),
  m('s1', '陈九', 'dialogue', '老子跑了二十年北路，怕过谁？'),
  m('s1', '赵铁头', 'dialogue', '老子跑了十几年北路，怕过谁？'),
  m('s1', '赵铁头', 'dialogue', '小子，老子说不接就是不接。'),
  m('s1', '陈九', 'dialogue', '抱歉，我无法描写这类内容。'),
  m('s1', '林小满', 'dialogue', '……你先坐下，我们再商量。'),

  m('s2', '林小满', 'action', '把一枚灵石放在台上'),
  m('s2', '林小满', 'dialogue', '这位陈师傅是外来的，想试试剑。'),
  m('s2', '沈青梧', 'action', '按剑不动'),
  m('s2', '沈青梧', 'dialogue', '剑在此，人可去。'),
  m('s2', '沈青梧', 'dialogue', '你问的是剑，还是我。'),
  m('s2', '白鹿', 'action', '数了数台上的灵石'),
  m('s2', '白鹿', 'dialogue', '三味药、两炉火、一夜工夫，缺一不可。'),
  m('s2', '白鹿', 'dialogue', '你这脉象乱得很，我瞧着像是三天没睡。'),
  m('s2', '陈九', 'dialogue', '小子，这剑老子不接。'),
  m('s2', '陈九', 'dialogue', '他娘的，雾这么大，看不清路。'),
  m('s2', '沈青梧', 'dialogue', '不必多言，出剑便是。'),
  m('s2', '白鹿', 'dialogue', '先喝药，别急着问剑。'),
];

export const memory = [
  { id: 'mem1', characterId: 'chen', worldId: 'biao', kind: 'fact', subject: '林小满', content: '林小满要押镖去北边', visibility: 'public', sourceSceneId: 's0' },
  { id: 'mem2', characterId: 'chen', worldId: 'biao', kind: 'fact', subject: '苏婉', content: '不知道苏婉是官家小姐', visibility: 'private', sourceSceneId: 's0' },
  { id: 'mem3', characterId: 'zhao', worldId: 'biao', kind: 'relation', subject: '陈九', content: '跟陈九一条心，他不接我也不接', visibility: 'public', sourceSceneId: 's0' },
  { id: 'mem4', characterId: 'su', worldId: 'biao', kind: 'secret', subject: '自己', content: '父亲赴任的文书带在身上', visibility: 'private', sourceSceneId: 's0' },
  { id: 'mem5', characterId: 'shen', worldId: 'xian', kind: 'fact', subject: '门规', content: '试剑不出鞘三次者逐出内门', visibility: 'public', sourceSceneId: 's0' },
  { id: 'mem6', characterId: 'bai', worldId: 'xian', kind: 'relation', subject: '沈青梧', content: '师姐从不解释，问也没用', visibility: 'private', sourceSceneId: 's0' },
];

export const pendingInsights = [
  { id: 'p1', worldId: 'biao', characterId: 'chen', kind: 'fact', subject: '北路', content: '得知上月栈道塌方死了七人', visibility: 'public', sourceMessageId: 'm8' },
  { id: 'p2', worldId: 'biao', characterId: 'su', kind: 'relation', subject: '陈九', content: '觉得陈九虽粗鲁但并非无理', visibility: 'private', sourceMessageId: 'm11' },
  { id: 'p3', worldId: 'xian', characterId: 'bai', kind: 'fact', subject: '陈九', content: '这外来者脉象紊乱，像是长期熬夜', visibility: 'public', sourceMessageId: 'm25' },
];

// mock 回复池：P0 的模型输出是演示数据，但检查与统计全部真实跑
export const replyPool = {
  chen: [
    { action: '把碗又往桌上一顿', dialogue: '小子，老子说不接就是不接。' },
    { action: '抹了把脸上的雨', dialogue: '他娘的，这雨再下三天，北路就彻底断了。' },
    { action: '斜眼扫过来', dialogue: '你懂个屁，老子跑北路的时候你还在念书。' },
  ],
  zhao: [
    { action: '跟着点头', dialogue: '小子，陈九不接，老子也不接。' },
    { action: '把斗笠往下压', dialogue: '他娘的，雨太大，走不得。' },
    { action: '哼了一声', dialogue: '老子跑了十几年北路，怕过谁？可这雨不一样。' },
  ],
  su: [
    { action: '指尖摩挲茶盏边沿', dialogue: '小女子斗胆一言，此事不妨再缓两日。' },
    { action: '抬眼看向檐外', dialogue: '倘若雨势稍歇，再议北上，岂不稳妥许多。' },
    { action: '轻轻颔首', dialogue: '公子既已付银，总该有个交代，只是急不得。' },
  ],
  shen: [
    { action: '指节在剑鞘上一叩', dialogue: '剑不问来路。' },
    { action: '目光未动', dialogue: '出鞘，或退下。' },
    { action: '侧身让开半步', dialogue: '三次为限。' },
  ],
  bai: [
    { action: '又数了一遍药匣', dialogue: '三味药引，缺一不可，你先别急着上台。' },
    { action: '把药碗往前推', dialogue: '喝了这碗，两个时辰内别动真气。' },
    { action: '皱眉打量', dialogue: '你这脉象比昨天还乱，我瞧着不像睡过。' },
  ],
};