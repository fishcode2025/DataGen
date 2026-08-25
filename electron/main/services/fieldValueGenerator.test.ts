import { describe, expect, it } from 'vitest';

import { generateFieldValue } from './fieldValueGenerator';

describe('generateFieldValue', () => {
  it('支持使用 faker 生成中国地址', () => {
    const result = generateFieldValue({ type: 'faker', subtype: 'address' });

    expect(result).toEqual(expect.any(String));
    expect(result.length).toBeGreaterThanOrEqual(6);
    expect(result).toMatch(/省|市|自治区|特别行政区|区|县|路|街|号/);
  });

  it('支持使用 faker 生成中国手机号', () => {
    const result = generateFieldValue({ type: 'faker', subtype: 'mobile' });

    expect(result).toMatch(/^1[3-9]\d{9}$/);
  });

  it('支持使用 faker 生成合法格式的中国身份证号', () => {
    const result = generateFieldValue({ type: 'faker', subtype: 'id_card' });

    expect(result).toMatch(/^\d{17}[\dX]$/);
    expect(isValidChineseIdCard(result)).toBe(true);
  });

  it('支持使用 faker 生成中国车牌号', () => {
    const result = generateFieldValue({ type: 'faker', subtype: 'license_plate' });

    expect(result).toMatch(/^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-HJ-NP-Z0-9]{5}$/);
  });

  it('支持生成指定范围内的随机整数', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'random_int', min: 10, max: 12 }));

    for (const value of values) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(10);
      expect(value).toBeLessThanOrEqual(12);
    }
  });

  it('支持生成指定范围和精度的随机金额', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'random_decimal', min: 10, max: 20, precision: 2 }));

    for (const value of values) {
      expect(value).toMatch(/^\d+\.\d{2}$/);
      expect(Number.parseFloat(value)).toBeGreaterThanOrEqual(10);
      expect(Number.parseFloat(value)).toBeLessThanOrEqual(20);
    }
  });

  it('支持从枚举值中随机选择', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'enum_pick', values: ['启用', '停用', '草稿'] }));

    for (const value of values) {
      expect(['启用', '停用', '草稿']).toContain(value);
    }
  });

  it('支持生成日期区间内的随机日期', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({
      type: 'date_range',
      from: '2026-01-01',
      to: '2026-01-31',
    }));

    for (const value of values) {
      expect(value).toMatch(/^2026-01-\d{2}$/);
      expect(value >= '2026-01-01').toBe(true);
      expect(value <= '2026-01-31').toBe(true);
    }
  });

  it('在传入 Date 对象边界时不会发生日期偏移', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({
      type: 'date_range',
      from: new Date(2026, 0, 1),
      to: new Date(2026, 0, 31),
    }));

    for (const value of values) {
      expect(value).toMatch(/^2026-01-\d{2}$/);
      expect(value >= '2026-01-01').toBe(true);
      expect(value <= '2026-01-31').toBe(true);
    }
  });

  it('在枚举值为空时会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'enum_pick', values: [] })).toThrow('enum_pick values must not be empty.');
  });

  it('在日期区间倒置时会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'date_range', from: '2026-02-01', to: '2026-01-01' })).toThrow(
      'date_range requires from to be earlier than or equal to to.',
    );
  });

  it('在传入无效 Date 对象时会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'date_range', from: new Date('invalid'), to: new Date(2026, 0, 31) })).toThrow(
      'date_range from must be a valid date.',
    );
  });

  it('支持生成固定位整数（4 位）', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'fixed_digit', digits: 4 }));

    for (const value of values) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(1000);
      expect(value).toBeLessThanOrEqual(9999);
    }
  });

  it('支持生成固定位整数（1 位）', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'fixed_digit', digits: 1 }));

    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(9);
    }
  });

  it('支持生成固定位整数（15 位）', () => {
    const values = Array.from({ length: 32 }, () => generateFieldValue({ type: 'fixed_digit', digits: 15 }));

    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(10 ** 14);
      expect(value).toBeLessThanOrEqual(10 ** 15 - 1);
    }
  });

  it('固定位整数 digits 超出范围会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'fixed_digit', digits: 0 })).toThrow(
      'fixed_digit requires digits to be an integer between 1 and 15.',
    );
    expect(() => generateFieldValue({ type: 'fixed_digit', digits: 16 })).toThrow(
      'fixed_digit requires digits to be an integer between 1 and 15.',
    );
  });

  it('在注入非法随机源时会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'random_int', min: 1, max: 3 }, { random: () => 1 })).toThrow(
      'random dependency must return a finite number in the range [0, 1).',
    );
  });

  it('在随机整数边界超出安全整数范围时会抛出错误', () => {
    expect(() => generateFieldValue({ type: 'random_int', min: Number.MAX_SAFE_INTEGER + 1, max: Number.MAX_SAFE_INTEGER + 2 })).toThrow(
      'random_int requires safe integer min and max values.',
    );
  });
});

const isValidChineseIdCard = (value: string): boolean => {
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const checkDigits = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];

  const birthDateText = value.slice(6, 14);
  const year = Number.parseInt(birthDateText.slice(0, 4), 10);
  const month = Number.parseInt(birthDateText.slice(4, 6), 10);
  const day = Number.parseInt(birthDateText.slice(6, 8), 10);
  const birthDate = new Date(Date.UTC(year, month - 1, day));

  if (
    birthDate.getUTCFullYear() !== year
    || birthDate.getUTCMonth() !== month - 1
    || birthDate.getUTCDate() !== day
  ) {
    return false;
  }

  const sum = value
    .slice(0, 17)
    .split('')
    .reduce((total, digit, index) => total + Number.parseInt(digit, 10) * weights[index], 0);

  return checkDigits[sum % 11] === value[17];
};