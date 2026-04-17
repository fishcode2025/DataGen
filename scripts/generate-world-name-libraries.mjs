import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import * as OpenCC from 'opencc-js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(currentDirectory, '..');
const outputFilePath = path.join(workspaceRoot, 'electron/main/services/worldNameLibraries.ts');
const converter = OpenCC.Converter({ from: 'hk', to: 'cn' });

const pageConfigs = [
  {
    world: '西游记',
    title: '西游记角色列表',
    defaultLengthByGender: { male: 3, female: 3, any: 3 },
    priorityNames: ['孙悟空', '唐三藏', '猪悟能', '沙悟净', '铁扇公主', '嫦娥仙子'],
  },
  {
    world: '三国演义',
    title: '三国演义角色列表',
    defaultLengthByGender: { male: 2, female: 3, any: 2 },
    priorityNames: ['刘备', '关羽', '张飞', '赵云', '司马懿', '黄月英', '貂蝉'],
  },
  {
    world: '水浒传',
    title: '水滸傳角色列表',
    defaultLengthByGender: { male: 2, female: 3, any: 2 },
    priorityNames: ['宋江', '林冲', '武松', '卢俊义', '公孙胜', '扈三娘', '孙二娘', '顾大嫂'],
  },
  {
    world: '红楼梦',
    title: '红楼梦角色列表',
    defaultLengthByGender: { male: 3, female: 3, any: 3 },
    priorityNames: ['贾宝玉', '贾雨村', '林黛玉', '薛宝钗', '史湘云', '妙玉', '贾探春', '贾惜春'],
  },
];

const compoundSurnames = [
  '欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '诸葛', '尉迟',
  '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶', '太叔', '申屠', '公孙', '慕容', '仲孙', '钟离',
  '长孙', '宇文', '司徒', '鲜于', '司空', '闾丘', '子车', '亓官', '司寇', '巫马', '公西', '颛孙', '壤驷',
  '公良', '漆雕', '乐正', '宰父', '谷梁', '拓跋', '夹谷', '轩辕', '令狐', '段干', '百里', '呼延', '东郭',
  '南门', '羊舌', '微生', '梁丘', '左丘', '东门', '西门', '公户', '公玉', '公仪', '梁丘', '张简', '钟离',
  '宇文', '司徒', '司空', '淳于', '皇甫', '公孙', '夏侯', '诸葛', '令狐', '呼延', '尉迟', '钟离', '东郭',
  '鲜于', '司马', '司徒', '司空', '太史', '长孙', '慕容', '拓跋', '完颜', '耶律', '纳兰',
];

const singleCharSurnames = new Set(
  '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉龚程邢裴陆荣翁荀甄曲家封储靳焦牧山蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄麴家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴郁胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍郤璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东殴殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公'.split('')
);

const knownFemaleNames = new Set([
  '貂蝉', '黄月英', '关银屏', '张星彩', '蔡琰', '曹娥', '李春香', '辛宪英',
  '扈三娘', '孙二娘', '顾大嫂', '阎婆惜', '潘金莲', '潘巧云', '李师师',
  '林黛玉', '薛宝钗', '史湘云', '贾探春', '贾惜春', '妙玉', '王熙凤', '李纨', '秦可卿', '贾元春',
  '贾迎春', '巧姐', '袭人', '紫鹃', '晴雯', '鸳鸯', '平儿', '金钏', '麝月',
  '铁扇公主', '嫦娥仙子', '观音菩萨', '玉面公主', '万圣公主', '女儿国国王', '白骨精', '玉兔精',
]);

const knownMaleNames = new Set([
  '刘备', '关羽', '张飞', '赵云', '司马懿', '孙悟空', '唐三藏', '猪悟能', '沙悟净', '宋江', '林冲', '武松',
  '卢俊义', '公孙胜', '贾宝玉', '贾雨村',
]);

const explicitNameSplits = new Map([
  ['铁扇公主', { surname: '铁扇', givenName: '公主' }],
  ['嫦娥仙子', { surname: '嫦娥', givenName: '仙子' }],
  ['观音菩萨', { surname: '观音', givenName: '菩萨' }],
  ['文殊菩萨', { surname: '文殊', givenName: '菩萨' }],
  ['普贤菩萨', { surname: '普贤', givenName: '菩萨' }],
  ['地藏王菩萨', { surname: '地藏王', givenName: '菩萨' }],
  ['国师王菩萨', { surname: '国师王', givenName: '菩萨' }],
  ['灵吉菩萨', { surname: '灵吉', givenName: '菩萨' }],
  ['毗蓝婆菩萨', { surname: '毗蓝婆', givenName: '菩萨' }],
  ['玉面公主', { surname: '玉面', givenName: '公主' }],
  ['万圣公主', { surname: '万圣', givenName: '公主' }],
]);

const exactStopwords = new Set([
  '贾家', '史家', '王家', '薛家', '水旁辈', '代字辈', '攵旁辈', '玉旁', '春字辈', '草头辈',
  '一百单八将', '梁山泊', '唐僧师徒', '佛教角色', '道教角色', '反派角色', '神仙与反派总览',
  '其他人物', '其他主要人物', '其他次要人物', '小厮及仆人', '十二官', '十二金钗', '正册', '副册', '又副册',
  '合称', '夫妻', '亲兄弟', '表兄弟', '亲戚', '表姊弟', '主仆', '叔侄', '师徒', '结义兄弟', '师兄弟', '结局',
  '多人姓氏角色', '两人姓氏角色', '一人姓氏角色', '女子角色', '外族角色', '无姓方外角色', '关键无姓名角色',
  '前七十一回其他角色', '第七十二回起其他角色', '地方官吏', '朝廷', '大辽', '田虎阵营', '王庆阵营', '方腊阵营',
]);

const fuzzyStopwords = [
  '第', '回', '外部链接', '注释', '参考', '来源', '列表', '角色', '人物关系表', '四大家族', '主要人物', '次要人物',
  '一百单八将的', '招安前在梁山的职务', '杭州24将', '江南十二神', '原梁山', '后被', '被杀', '投降', '战死', '病逝',
  '返乡', '出海', '朝廷任用', '之子', '之女', '妻', '子:', '妻:', '也作', '见《', '其他版本', '服侍',
  '表字', '绰号', '号“', '号「', '名号', '守将', '寨主', '都监', '太守', '知府', '教头', '押司', '知寨', '庄主',
  '国王',
];

const locationSuffixes = ['洲', '山', '岭', '河', '国', '县', '州', '府', '寺', '观', '庵', '洞', '宫', '庄', '店', '门', '关', '池', '林'];
const titleLikeSuffixes = ['公主', '菩萨', '佛祖', '天尊', '大帝', '星君', '郎君', '童子', '将军', '元帅', '国师', '妖', '精', '怪', '王', '真人', '天师', '长老', '罗汉', '使者', '夫人', '太子', '龙王', '国王', '娘娘', '大仙', '祖师', '禅师', '医', '侯', '伯', '母'];
const pluralMarkers = ['兄弟', '诸天', '金刚', '五老', '四御', '六兄弟', '徒子徒孙', '后代', '将校'];

const scriptArguments = new Map(process.argv.slice(2).map((argument) => {
  const [key, value = ''] = argument.split('=');
  return [key, value];
}));

const proxy = scriptArguments.get('--proxy') || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '';

const libraries = [];

for (const pageConfig of pageConfigs) {
  const content = fetchPageContent(pageConfig.title, proxy);
  const extractedEntries = extractEntriesForWorld(pageConfig.world, content);
  const orderedEntries = orderEntries(pageConfig.priorityNames, extractedEntries);

  libraries.push({
    world: pageConfig.world,
    defaultLengthByGender: pageConfig.defaultLengthByGender,
    names: orderedEntries,
  });

  console.log(`${pageConfig.world}: ${orderedEntries.length} names`);
}

await fs.writeFile(outputFilePath, renderOutputFile(libraries), 'utf8');
console.log(`已写入 ${path.relative(workspaceRoot, outputFilePath)}`);

function fetchPageContent(title, proxyAddress) {
  const url = `https://zh.wikipedia.org/w/api.php?action=query&format=json&titles=${encodeURIComponent(title)}&prop=revisions&rvprop=content&formatversion=2`;
  const args = ['-L', '--silent', '--show-error', '--max-time', '60'];

  if (proxyAddress) {
    args.push('--proxy', proxyAddress);
  }

  args.push(url);

  const output = execFileSync('curl', args, { encoding: 'utf8' });
  const response = JSON.parse(output);
  const page = response.query?.pages?.[0];
  const content = page?.revisions?.[0]?.content;

  if (!content) {
    throw new Error(`Failed to fetch page content for ${title}.`);
  }

  return content;
}

function extractEntriesForWorld(world, content) {
  switch (world) {
    case '三国演义':
      return extractSanguoEntries(content);
    case '红楼梦':
      return extractHonglouEntries(content);
    case '水浒传':
      return extractShuihuEntries(content);
    case '西游记':
      return extractXiyouEntries(content);
    default:
      return [];
  }
}

function extractSanguoEntries(content) {
  const entries = new Map();
  walkContentWithTables(content, ({ heading2, tableText }) => {
    if (!tableText) {
      return;
    }

    const defaultGender = heading2 === '女子角色' ? 'female' : heading2 === '外族角色' ? 'any' : 'male';
    for (const row of parseTableRows(tableText)) {
      const firstCell = parseFirstCell(row);

      for (const name of extractCandidateNames(firstCell)) {
        addEntry(entries, name, inferGender(name, row, defaultGender));
      }
    }
  });

  return [...entries.values()];
}

function extractHonglouEntries(content) {
  const entries = new Map();
  walkContentWithTables(content, ({ heading2, heading3, heading4, tableText }) => {
    if (!tableText) {
      return;
    }

    for (const row of parseTableRows(tableText)) {
      const firstCell = parseFirstCell(row);
      const names = extractCandidateNames(firstCell);

      for (const name of names) {
        const defaultGender = inferHonglouSectionGender(heading2, heading3, heading4);
        addEntry(entries, name, inferGender(name, row, defaultGender));
      }
    }
  });

  return [...entries.values()];
}

function extractShuihuEntries(content) {
  const entries = new Map();
  let heading2 = '';
  let heading3 = '';
  let heading4 = '';

  for (const line of content.split('\n')) {
    const heading = parseHeading(line);
    if (heading) {
      if (heading.level === 2) {
        heading2 = heading.title;
        heading3 = '';
        heading4 = '';
      } else if (heading.level === 3) {
        heading3 = heading.title;
        heading4 = '';
      } else if (heading.level === 4) {
        heading4 = heading.title;
      }
      continue;
    }

    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith('*')) {
      continue;
    }

    const bulletContent = trimmedLine.replace(/^\*+/, '').trim();
    const contextGender = inferShuihuSectionGender(heading2, heading3, heading4, bulletContent);

    if (heading4 === '一百单八将的出场顺序') {
      const matched = bulletContent.match(/^(?:\d+\s+)?(?:[^\s（(]+\s+)?([\u4e00-\u9fff]{2,4})(?:[（(]|$)/);
      if (matched) {
        addEntry(entries, matched[1], contextGender);
      }
      continue;
    }

    let sourceText = bulletContent;
    const shouldUseSuffixText = heading4 === '招安前在梁山的职务'
      || ['合称', '夫妻', '亲兄弟', '表兄弟', '亲戚', '表姊弟', '主仆', '叔侄', '师徒', '结义兄弟（妹）', '师兄弟'].includes(heading4);

    if (sourceText.includes('：') && shouldUseSuffixText) {
      sourceText = sourceText.split('：').slice(1).join('：');
    } else if (sourceText.includes(':') && shouldUseSuffixText) {
      sourceText = sourceText.split(':').slice(1).join(':');
    } else if (sourceText.includes('：')) {
      sourceText = sourceText.split('：')[0];
    } else if (sourceText.includes(':')) {
      sourceText = sourceText.split(':')[0];
    } else if (/，/.test(sourceText)) {
      sourceText = sourceText.split('，')[0];
    }

    const extractedNames = extractCandidateNames(sourceText).flatMap((name) => {
      const suffixNames = extractSuffixPersonNames(name);
      return suffixNames.length > 0 ? suffixNames : [name];
    });

    for (const name of extractedNames) {
      addEntry(entries, name, inferGender(name, bulletContent, contextGender));
    }
  }

  return [...entries.values()];
}

function extractXiyouEntries(content) {
  const entries = new Map();
  let heading2 = '';
  let heading3 = '';
  let heading4 = '';

  for (const line of content.split('\n')) {
    const heading = parseHeading(line);
    if (heading) {
      if (heading.level === 2) {
        heading2 = heading.title;
        heading3 = '';
        heading4 = '';
      } else if (heading.level === 3) {
        heading3 = heading.title;
      } else if (heading.level === 4) {
        heading4 = heading.title;
      }

      if (heading.level >= 3) {
        for (const name of extractCandidateNames(heading.title)) {
          addEntry(entries, name, inferGender(name, heading.title, inferXiyouSectionGender(heading2, heading3, heading4)));
        }
      }
      continue;
    }

    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith('*')) {
      continue;
    }

    const bulletContent = trimmedLine.replace(/^\*+/, '').trim();
    const leadSegment = bulletContent.split(/[：:,，]/)[0] ?? bulletContent;

    for (const name of extractCandidateNames(leadSegment)) {
      addEntry(entries, name, inferGender(name, bulletContent, inferXiyouSectionGender(heading2, heading3, heading4)));
    }
  }

  return [...entries.values()];
}

function walkContentWithTables(content, visitor) {
  let heading2 = '';
  let heading3 = '';
  let heading4 = '';
  let inTable = false;
  let tableLines = [];

  for (const line of content.split('\n')) {
    const heading = parseHeading(line);
    if (heading) {
      if (heading.level === 2) {
        heading2 = heading.title;
        heading3 = '';
        heading4 = '';
      } else if (heading.level === 3) {
        heading3 = heading.title;
        heading4 = '';
      } else if (heading.level === 4) {
        heading4 = heading.title;
      }
    }

    if (line.startsWith('{|')) {
      inTable = true;
      tableLines = [line];
      continue;
    }

    if (inTable) {
      tableLines.push(line);
      if (line.startsWith('|}')) {
        visitor({ heading2, heading3, heading4, tableText: tableLines.join('\n') });
        inTable = false;
        tableLines = [];
      }
    }
  }
}

function parseHeading(line) {
  const matched = line.match(/^(={2,6})\s*([^=\n]+?)\s*\1$/);

  if (!matched) {
    return null;
  }

  return {
    level: matched[1].length,
    title: normalizeText(matched[2]),
  };
}

function parseTableRows(tableText) {
  return tableText
    .split('\n|-')
    .slice(1)
    .map((row) => row.trim())
    .filter(Boolean);
}

function parseFirstCell(rowText) {
  const firstContentLine = rowText
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('|'));

  if (!firstContentLine) {
    return '';
  }

  const cellContent = firstContentLine.slice(1);

  if (cellContent.includes('||')) {
    return cellContent.split('||')[0].trim();
  }

  const attributeMatch = cellContent.match(/^[^\[]*\|(.*)$/);
  if (attributeMatch) {
    return attributeMatch[1].trim();
  }

  return cellContent.trim();
}

function extractCandidateNames(sourceText) {
  const text = normalizeText(sourceText);
  const linkNames = extractLinkTargetNames(text);
  const sourceCandidates = linkNames.length > 0 ? linkNames : splitCompositeText(text);
  const results = [];

  for (const candidate of sourceCandidates) {
    const normalized = normalizeName(candidate);
    if (normalized) {
      results.push(normalized);
    }
  }

  return [...new Set(results)];
}

function extractLinkTargetNames(text) {
  const names = [];
  for (const match of text.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g)) {
    const rawTarget = match[1];
    if (rawTarget.includes(':')) {
      continue;
    }
    names.push(rawTarget.replace(/\s*\([^)]*\)\s*$/u, '').trim());
  }
  return names;
}

function splitCompositeText(text) {
  return text
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/{{[^{}]*}}/g, '')
    .replace(/'''?/g, '')
    .split(/[、，,；;\/]/)
    .map((part) => part.trim())
    .flatMap((part) => part.split(/(?:与|與|和|及)/))
    .map((part) => part.trim())
    .filter(Boolean);
}

function normalizeName(value) {
  let normalized = converter(normalizeText(value));
  normalized = normalized
    .replace(/<[^>]+>/g, '')
    .replace(/\[|\]|\{|\}/g, '')
    .replace(/[“”"'「」『』]/g, '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/《[^》]*》/g, '')
    .replace(/^第[一二三四五六七八九十百零0-9]+[回章节卷部]\s*/u, '')
    .replace(/^也作[“"]?/, '')
    .replace(/^又称|^又名|^号称|^绰号|^本姓|^原名|^别名/u, '')
    .replace(/^妻[:：]?|^子[:：]?|^女[:：]?/u, '')
    .replace(/[:：].*$/u, '')
    .replace(/[。；;，,].*$/u, '')
    .replace(/\s+/g, '')
    .trim();

  if (!normalized) {
    return '';
  }

  if (exactStopwords.has(normalized)) {
    return '';
  }

  if (normalized.length < 2 || normalized.length > 8) {
    return '';
  }

  if (/^[0-9]+$/.test(normalized) || /[A-Za-z]/.test(normalized)) {
    return '';
  }

  if (!/^[\u4e00-\u9fff·]+$/u.test(normalized)) {
    return '';
  }

  if (fuzzyStopwords.some((stopword) => normalized.includes(stopword))) {
    return '';
  }

  if (!isPlausiblePersonName(normalized)) {
    return '';
  }

  return normalized;
}

function isPlausiblePersonName(name) {
  if (knownFemaleNames.has(name) || knownMaleNames.has(name)) {
    return true;
  }

  if (pluralMarkers.some((marker) => name.includes(marker))) {
    return false;
  }

  if (locationSuffixes.some((suffix) => name.endsWith(suffix)) && !titleLikeSuffixes.some((suffix) => name.endsWith(suffix))) {
    return false;
  }

  if (titleLikeSuffixes.some((suffix) => name.endsWith(suffix))) {
    return true;
  }

  for (const surname of compoundSurnames) {
    if (name.startsWith(surname) && name.length > surname.length && name.length <= surname.length + 3) {
      return true;
    }
  }

  return singleCharSurnames.has(name[0]) && name.length >= 2 && name.length <= 4;
}

function normalizeText(text) {
  return text.normalize('NFKC').trim();
}

function extractSuffixPersonNames(text) {
  const value = normalizeName(text);
  if (!value) {
    return [];
  }

  const matches = [];
  for (let index = 0; index < value.length; index += 1) {
    for (const surname of compoundSurnames) {
      if (value.startsWith(surname, index)) {
        const tail = value.slice(index + surname.length);
        if (tail.length >= 1 && tail.length <= 3) {
          matches.push(`${surname}${tail}`);
        }
      }
    }

    const surname = value[index];
    if (singleCharSurnames.has(surname)) {
      const tail = value.slice(index + 1);
      if (tail.length >= 1 && tail.length <= 3) {
        matches.push(`${surname}${tail}`);
      }
    }
  }

  if (matches.length === 0) {
    return [];
  }

  return [...new Set(matches)].sort((left, right) => right.length - left.length);
}

function inferHonglouSectionGender(heading2, heading3, heading4) {
  const sectionPath = [heading2, heading3, heading4].filter(Boolean).join('/');

  if (/丫鬟|十二金钗|十二官/.test(sectionPath)) {
    return 'female';
  }

  return 'any';
}

function inferShuihuSectionGender(heading2, heading3, heading4, lineText) {
  if (/一百单八将的出场顺序|招安前在梁山的职务|结义兄弟|夫妻|亲戚|表姊弟|主仆|叔侄|师徒/.test(heading4)) {
    return inferGender('', lineText, 'any');
  }

  if (/头领亲属|未随上梁山之头领亲属/.test(heading3) || /头领亲属/.test(heading4)) {
    return inferGender('', lineText, 'any');
  }

  return 'any';
}

function inferXiyouSectionGender(heading2, heading3, heading4) {
  const sectionPath = [heading2, heading3, heading4].filter(Boolean).join('/');

  if (/观音|王母|公主|女儿国|玉兔|嫦娥/.test(sectionPath)) {
    return 'female';
  }

  return 'any';
}

function inferGender(name, contextText, defaultGender = 'any') {
  if (name && knownFemaleNames.has(name)) {
    return 'female';
  }

  if (name && knownMaleNames.has(name)) {
    return 'male';
  }

  const text = converter(normalizeText(contextText || name || ''));

  if (/公主|王后|皇后|夫人|小姐|丫鬟|姨娘|奶奶|姑娘|娘子|婆|妃|嫔|姬|仙姑|龙女|之妻|妻子|之女|女儿|之妹|姐姐|妹妹|其母/.test(text)) {
    return 'female';
  }

  if (/太守|将军|都监|知府|知寨|教头|庄主|寨主|和尚|太尉|皇帝|王爷|之子|之兄|之弟|丈人|国舅|驸马/.test(text)) {
    return 'male';
  }

  if (name && /娘|婆|妃|姬|妇|姑|姐|嫂|妈|母|媪|女$/.test(name)) {
    return 'female';
  }

  return defaultGender;
}

function addEntry(entryMap, fullName, gender) {
  const normalizedName = normalizeName(fullName);
  if (!normalizedName) {
    return;
  }

  const existingEntry = entryMap.get(normalizedName);
  const nextGender = mergeGender(existingEntry?.gender ?? 'any', gender);

  entryMap.set(normalizedName, {
    fullName: normalizedName,
    gender: nextGender,
  });
}

function mergeGender(currentGender, nextGender) {
  if (currentGender === nextGender) {
    return currentGender;
  }

  if (currentGender === 'any') {
    return nextGender;
  }

  if (nextGender === 'any') {
    return currentGender;
  }

  return currentGender;
}

function orderEntries(priorityNames, entries) {
  const seen = new Set();
  const prioritized = [];
  const remainingByName = new Map(entries.map((entry) => [entry.fullName, entry]));

  for (const priorityName of priorityNames) {
    const entry = remainingByName.get(priorityName);
    if (!entry) {
      prioritized.push({ fullName: priorityName, gender: inferGender(priorityName, priorityName, 'any') });
      seen.add(priorityName);
      continue;
    }

    prioritized.push(entry);
    seen.add(priorityName);
    remainingByName.delete(priorityName);
  }

  const remaining = entries.filter((entry) => !seen.has(entry.fullName));
  return [...prioritized, ...remaining].map((entry) => ({
    ...entry,
    ...deriveNameParts(entry.fullName),
  }));
}

function deriveNameParts(fullName) {
  const explicitSplit = explicitNameSplits.get(fullName);
  if (explicitSplit) {
    return explicitSplit;
  }

  for (const surname of compoundSurnames) {
    if (fullName.startsWith(surname) && fullName.length > surname.length) {
      return {
        surname,
        givenName: fullName.slice(surname.length),
      };
    }
  }

  return {
    surname: fullName.slice(0, 1),
    givenName: fullName.slice(1),
  };
}

function renderOutputFile(libraryData) {
  const lines = [
    "export type WorldNameGender = 'male' | 'female' | 'any';",
    '',
    "export type WorldName = '西游记' | '三国演义' | '水浒传' | '红楼梦';",
    '',
    'export interface WorldNameEntry {',
    '  fullName: string;',
    '  surname: string;',
    '  givenName: string;',
    '  gender: WorldNameGender;',
    '}',
    '',
    'export interface WorldNameLibrary {',
    '  world: WorldName;',
    '  names: WorldNameEntry[];',
    '  defaultLengthByGender: Record<WorldNameGender, number>;',
    '}',
    '',
    'export const WORLD_NAME_LIBRARIES: WorldNameLibrary[] = [',
  ];

  for (const library of libraryData) {
    lines.push('  {');
    lines.push(`    world: '${library.world}',`);
    lines.push('    names: [');

    for (const entry of library.names) {
      lines.push(
        `      { fullName: '${escapeString(entry.fullName)}', surname: '${escapeString(entry.surname)}', givenName: '${escapeString(entry.givenName)}', gender: '${entry.gender}' },`,
      );
    }

    lines.push('    ],');
    lines.push(
      `    defaultLengthByGender: { male: ${library.defaultLengthByGender.male}, female: ${library.defaultLengthByGender.female}, any: ${library.defaultLengthByGender.any} },`,
    );
    lines.push('  },');
  }

  lines.push('];');
  lines.push('');

  return lines.join('\n');
}

function escapeString(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}