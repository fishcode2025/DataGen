import { describe, expect, it } from 'vitest';

import { generateName } from './nameGenerator';

describe('generateName', () => {
  // 验证默认参数会走虚拟世界生成，并返回一个可用的完整姓名。
  it('在未指定参数时会按默认规则生成姓名', () => {
    const result = generateName({}, { pick: pickFirst });

    expect(result).toBe('孙悟空');
  });

  // 验证指定男性和三国世界后，会从对应世界与性别的内置姓名库中取值。
  it('支持按性别和虚拟世界生成姓名', () => {
    const result = generateName({ gender: 'male', world: '三国演义' }, { pick: pickFirst });

    expect(result).toBe('刘备');
  });

  // 验证虚拟世界模式在指定长度时只会从真实姓名列表中筛选，而不会拼出不存在的名字。
  it('支持指定姓名总长度', () => {
    const result = generateName({ gender: 'female', world: '红楼梦', length: 3 }, { pick: pickFirst });

    expect(result).toBe('林黛玉');
    expect(result).toHaveLength(3);
  });

  // 验证虚拟世界模式不会生成姓和名错配的姓名，例如不会把贾和黛玉强行拼在一起。
  it('不会生成虚拟世界中不存在的错配姓名', () => {
    const result = generateName(
      { gender: 'male', world: '三国演义', length: 3 },
      { pick: createValuePicker('司马懿') },
    );

    expect(result).toBe('司马懿');
    expect(result).toHaveLength(3);
  });

  // 验证只生成姓氏时不会拼接名字部分，并且优先使用姓氏库。
  it('支持只生成姓氏', () => {
    const result = generateName({ world: '水浒传', surname_only: true }, { pick: pickFirst });

    expect(result).toBe('宋');
  });

  // 验证只生成名字时不会包含姓氏，并且长度只由名字部分决定。
  it('支持只生成名字', () => {
    const result = generateName({ gender: 'male', world: '三国演义', name_only: true, length: 1 }, { pick: pickFirst });

    expect(result).toBe('备');
  });

  // 验证自定义生成会从用户提供的姓氏列表和名字列表中组合姓名。
  it('支持自定义生成姓名', () => {
    const result = generateName(
      {
        category: 'custom',
        customSurnameList: ['欧阳', '上官'],
        customNameList: ['星河', '明月'],
      },
      { pick: pickFirst },
    );

    expect(result).toBe('赵明');
    expect(result).toHaveLength(2);
  });

  // 验证自定义生成在未提供列表时，会回退到内置的百家姓和常见名字库。
  it('支持自定义生成使用内置默认姓名库', () => {
    const result = generateName(
      {
        category: 'custom',
        gender: 'male',
      },
      { pick: pickFirst },
    );

    expect(result).toBe('赵明');
    expect(result).toHaveLength(2);
  });

  // 验证自定义生成会把 faker 生成的中文姓名片段并入候选池，而不是只依赖内置静态列表。
  it('支持自定义生成结合 faker 的中文姓名数据', () => {
    const result = generateName(
      {
        category: 'custom',
        customSurnameList: ['欧阳'],
        gender: 'male',
      },
      {
        pick: createValuePicker('星河'),
        faker: createFakeFaker({ maleFirstNames: ['星河'], lastNames: ['慕容'] }),
      },
    );

    expect(result).toBe('赵明');
    expect(result).toHaveLength(2);
  });

  // 验证自定义生成在指定长度时，也会在自定义片段中拼接出目标长度。
  it('支持自定义生成时指定长度', () => {
    const result = generateName(
      {
        category: 'custom',
        length: 6,
        customSurnameList: ['慕容'],
        customNameList: ['清风'],
      },
      { pick: pickFirst },
    );

    expect(result).toBe('慕容清风清风');
    expect(result).toHaveLength(6);
  });

  // 验证非法长度会被拒绝，避免生成结果与配置含义不一致。
  it('在长度超出范围时会抛出错误', () => {
    expect(() => generateName({ length: 0 }, { pick: pickFirst })).toThrow('length must be an integer between 1 and 20.');
    expect(() => generateName({ length: 21 }, { pick: pickFirst })).toThrow('length must be an integer between 1 and 20.');
  });

  // 验证 surname_only 和 name_only 不能同时开启，避免配置语义冲突。
  it('在只生成姓氏和只生成名字同时开启时会抛出错误', () => {
    expect(() => generateName({ surname_only: true, name_only: true }, { pick: pickFirst })).toThrow(
      'surname_only and name_only cannot both be true.',
    );
  });

  // 验证自定义生成在只提供一侧列表时，会自动用内置库补齐另一侧片段。
  it('在自定义生成只提供部分片段列表时会使用默认库补齐', () => {
    expect(generateName({ category: 'custom', customNameList: ['清风'] }, { pick: pickFirst })).toBe('赵明');
    expect(generateName({ category: 'custom', gender: 'female', customSurnameList: ['慕容'] }, { pick: pickFirst })).toBe('赵英');
  });

  // 验证虚拟世界模式在筛选后没有任何真实姓名可选时会明确报错。
  it('在虚拟世界筛选无结果时会抛出错误', () => {
    expect(() => generateName({ world: '红楼梦', gender: 'male', length: 1 }, { pick: pickFirst })).toThrow(
      'No matching world names found for the provided filters.',
    );
  });
});

const pickFirst = <T>(items: readonly T[]): T => {
  return items[0] as T;
};

const createSequencePicker = (indexes: number[]) => {
  let cursor = 0;

  return <T>(items: readonly T[]): T => {
    const index = indexes[Math.min(cursor, indexes.length - 1)] ?? 0;
    cursor += 1;
    return items[Math.min(index, items.length - 1)] as T;
  };
};

const createValuePicker = (expectedValue: string) => {
  return <T>(items: readonly T[]): T => {
    return items.find((item) => item === (expectedValue as unknown as T)) ?? (items[0] as T);
  };
};

const createFakeFaker = (options: {
  maleFirstNames?: string[];
  femaleFirstNames?: string[];
  lastNames?: string[];
}) => {
  let maleCursor = 0;
  let femaleCursor = 0;
  let lastNameCursor = 0;

  const maleFirstNames = options.maleFirstNames ?? ['浩宇'];
  const femaleFirstNames = options.femaleFirstNames ?? ['欣怡'];
  const lastNames = options.lastNames ?? ['赵'];

  return {
    person: {
      firstName(sex?: 'female' | 'male') {
        if (sex === 'female') {
          const value = femaleFirstNames[Math.min(femaleCursor, femaleFirstNames.length - 1)] as string;
          femaleCursor += 1;
          return value;
        }

        const value = maleFirstNames[Math.min(maleCursor, maleFirstNames.length - 1)] as string;
        maleCursor += 1;
        return value;
      },
      lastName() {
        const value = lastNames[Math.min(lastNameCursor, lastNames.length - 1)] as string;
        lastNameCursor += 1;
        return value;
      },
    },
  };
};