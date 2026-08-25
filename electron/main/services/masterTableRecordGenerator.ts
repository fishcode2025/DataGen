import { randomUUID } from 'node:crypto';

import type { FieldRule, KeyConstraint, MasterTableRecord } from '@/types/models';

import { generateFieldValue } from './fieldValueGenerator';
import { generateName, type GenerateNameOptions, type NameGenerationCategory, type NameGender, type NameWorld } from './nameGenerator';

const NULLABLE_PROBABILITY = 0.1;

interface GenerateMasterTableRowsInput {
  fields: FieldRule[];
  keyConstraints?: KeyConstraint[];
  count: number;
  existingRecords?: MasterTableRecord[];
  startRowNumber?: number;
}

export const generateMasterTablePreviewRow = ({
  fields,
  keyConstraints = [],
  rowNumber = 1,
}: {
  fields: FieldRule[];
  keyConstraints?: KeyConstraint[];
  rowNumber?: number;
}): MasterTableRecord => {
  return generateMasterTableRows({
    fields,
    keyConstraints,
    count: 1,
    startRowNumber: rowNumber,
  })[0]!;
};

export const generateMasterTableRows = ({
  fields,
  keyConstraints = [],
  count,
  existingRecords = [],
  startRowNumber = 1,
}: GenerateMasterTableRowsInput): MasterTableRecord[] => {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('生成数量必须是大于 0 的整数。');
  }

  if (!Number.isInteger(startRowNumber) || startRowNumber < 1) {
    throw new Error('起始行号必须是大于 0 的整数。');
  }

  const orderedFields = [...fields].sort((left, right) => left.order - right.order);
  const uniqueFieldValues = new Map<string, Set<string>>();
  const uniqueConstraints = keyConstraints.filter((constraint) => constraint.type === 'primary' || constraint.type === 'unique');
  const uniqueConstraintSignatures = new Map<string, Set<string>>();

  for (const field of orderedFields) {
    if (field.unique) {
      uniqueFieldValues.set(field.id, new Set<string>());
    }
  }

  for (const constraint of uniqueConstraints) {
    uniqueConstraintSignatures.set(constraint.id, new Set<string>());
  }

  for (const record of existingRecords) {
    registerUniqueValues({
      values: record.values,
      orderedFields,
      uniqueFieldValues,
      uniqueConstraints,
      uniqueConstraintSignatures,
    });
  }

  return Array.from({ length: count }, (_, index) => {
    const rowNumber = startRowNumber + index;

    for (let attempt = 0; attempt < 200; attempt += 1) {
      const values: Record<string, unknown> = {};

      for (const field of orderedFields) {
        values[field.id] = field.nullable && Math.random() < NULLABLE_PROBABILITY
          ? null
          : generateValueForField(field, rowNumber);
      }

      if (!isRowUnique({
        values,
        orderedFields,
        uniqueFieldValues,
        uniqueConstraints,
        uniqueConstraintSignatures,
      })) {
        continue;
      }

      registerUniqueValues({
        values,
        orderedFields,
        uniqueFieldValues,
        uniqueConstraints,
        uniqueConstraintSignatures,
      });

      return {
        rowId: `master-row-${randomUUID()}`,
        rowNumber,
        values,
      } satisfies MasterTableRecord;
    }

    throw new Error(`字段约束过于严格，无法生成第 ${rowNumber} 条唯一主表数据。请调整唯一约束、枚举值或生成数量。`);
  });
};

const generateValueForField = (field: FieldRule, rowNumber: number): unknown => {
  if (field.strategy === 'name') {
    return generateName(buildNameOptions(field.strategyConfig));
  }

  if (field.strategy === 'faker') {
    return generateFieldValue({
      type: 'faker',
      subtype: toFakerSubtype(field.strategyConfig.subtype),
    });
  }

  if (field.strategy === 'fixed_digit') {
    return generateFieldValue({
      type: 'fixed_digit',
      digits: Math.max(1, Math.min(15, toPositiveInteger(field.strategyConfig.digits) ?? 4)),
    });
  }

  if (field.strategy === 'random_int') {
    return generateFieldValue({
      type: 'random_int',
      min: toFiniteNumber(field.strategyConfig.min) ?? 0,
      max: toFiniteNumber(field.strategyConfig.max) ?? 100,
    });
  }

  if (field.strategy === 'random_decimal') {
    return generateFieldValue({
      type: 'random_decimal',
      min: toFiniteNumber(field.strategyConfig.min) ?? 0,
      max: toFiniteNumber(field.strategyConfig.max) ?? 100,
      precision: toFiniteNumber(field.strategyConfig.precision) ?? 2,
    });
  }

  if (field.strategy === 'enum_pick') {
    return generateFieldValue({
      type: 'enum_pick',
      values: toStringArray(field.strategyConfig.values),
    });
  }

  if (field.strategy === 'date_range') {
    return generateFieldValue({
      type: 'date_range',
      from: toStringValue(field.strategyConfig.from) || '2026-01-01',
      to: toStringValue(field.strategyConfig.to) || '2026-01-31',
    });
  }

  if (field.strategy === 'sequence') {
    const prefix = toStringValue(field.strategyConfig.prefix);
    const start = toFiniteNumber(field.strategyConfig.start) ?? 1;
    return `${prefix}${Math.trunc(start) + rowNumber - 1}`;
  }

  if (field.strategy === 'expression') {
    const template = toStringValue(field.strategyConfig.template);
    if (!template) return `表达式结果${rowNumber}`;

    try {
      const fn = new Function('n', `return (${template})`);
      return String(fn(rowNumber));
    } catch {
      return template.replaceAll('{{index}}', String(rowNumber));
    }
  }

  if (field.strategy === 'chinese_seq_text') {
    const template = toStringValue(field.strategyConfig.template);
    const chineseRow = numToChinese(rowNumber);
    return template ? template.replaceAll('[n]', chineseRow) : chineseRow;
  }

  if (field.strategy === 'boolean') {
    const probability = toFiniteNumber(field.strategyConfig.probability) ?? 50;
    const clamped = Math.max(0, Math.min(100, probability));
    return BooleanToString(Math.random() * 100 < clamped);
  }

  if (field.strategy === 'reference' || field.strategy === 'mock' || field.strategy === 'random') {
    throw new Error(`字段 ${field.name} 仍使用旧版策略，请先保存后再预览或生成。`);
  }

  return '-';
};

const isRowUnique = ({
  values,
  orderedFields,
  uniqueFieldValues,
  uniqueConstraints,
  uniqueConstraintSignatures,
}: {
  values: Record<string, unknown>;
  orderedFields: FieldRule[];
  uniqueFieldValues: Map<string, Set<string>>;
  uniqueConstraints: KeyConstraint[];
  uniqueConstraintSignatures: Map<string, Set<string>>;
}): boolean => {
  for (const field of orderedFields) {
    const usedValues = uniqueFieldValues.get(field.id);
    if (!usedValues) {
      continue;
    }

    const value = values[field.id];
    if (value === null || value === undefined) {
      continue;
    }

    const signature = toUniqueSignature([value]);
    if (usedValues.has(signature)) {
      return false;
    }
  }

  for (const constraint of uniqueConstraints) {
    const usedSignatures = uniqueConstraintSignatures.get(constraint.id);
    if (!usedSignatures) {
      continue;
    }

    const signature = toUniqueSignature(constraint.fields.map((fieldId) => values[fieldId]));
    if (usedSignatures.has(signature)) {
      return false;
    }
  }

  return true;
};

const registerUniqueValues = ({
  values,
  orderedFields,
  uniqueFieldValues,
  uniqueConstraints,
  uniqueConstraintSignatures,
}: {
  values: Record<string, unknown>;
  orderedFields: FieldRule[];
  uniqueFieldValues: Map<string, Set<string>>;
  uniqueConstraints: KeyConstraint[];
  uniqueConstraintSignatures: Map<string, Set<string>>;
}): void => {
  for (const field of orderedFields) {
    const usedValues = uniqueFieldValues.get(field.id);
    if (!usedValues) {
      continue;
    }

    const value = values[field.id];
    if (value === null || value === undefined) {
      continue;
    }

    usedValues.add(toUniqueSignature([value]));
  }

  for (const constraint of uniqueConstraints) {
    const usedSignatures = uniqueConstraintSignatures.get(constraint.id);
    if (!usedSignatures) {
      continue;
    }

    usedSignatures.add(toUniqueSignature(constraint.fields.map((fieldId) => values[fieldId])));
  }
};

const toUniqueSignature = (values: unknown[]): string => {
  return JSON.stringify(values.map((value) => (value === undefined ? null : value)));
};

const buildNameOptions = (config: Record<string, unknown>): GenerateNameOptions => {
  const category = toNameCategory(config.category);

  return {
    category,
    gender: toNameGender(config.gender),
    world: category === 'world' ? toNameWorld(config.world) : 'any',
    length: toPositiveInteger(config.length),
    surname_only: toBoolean(config.surname_only),
    name_only: toBoolean(config.name_only),
    customSurnameList: toStringArray(config.customSurnameList),
    customNameList: toStringArray(config.customNameList),
  };
};

const toStringValue = (value: unknown): string => {
  return typeof value === 'string' ? value : '';
};

const toFiniteNumber = (value: unknown): number | null => {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const toPositiveInteger = (value: unknown): number | undefined => {
  const numericValue = toFiniteNumber(value);

  if (numericValue === null || !Number.isInteger(numericValue) || numericValue < 1) {
    return undefined;
  }

  return numericValue;
};

const toBoolean = (value: unknown): boolean | undefined => {
  return typeof value === 'boolean' ? value : undefined;
};

const toStringArray = (value: unknown): string[] => {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean) : [];
};

const toNameCategory = (value: unknown): NameGenerationCategory => {
  return value === 'world' ? 'world' : 'custom';
};

const toNameGender = (value: unknown): NameGender => {
  return value === 'male' || value === 'female' ? value : 'any';
};

const toNameWorld = (value: unknown): NameWorld => {
  return value === '西游记' || value === '三国演义' || value === '水浒传' || value === '红楼梦' ? value : 'any';
};

const toFakerSubtype = (value: unknown): 'address' | 'mobile' | 'id_card' | 'license_plate' => {
  return value === 'mobile' || value === 'id_card' || value === 'license_plate' ? value : 'address';
};

const CHINESE_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const CHINESE_UNITS = ['', '十', '百', '千', '万', '十', '百', '千', '亿'];

const numToChinese = (num: number): string => {
  if (num === 0) return '零';
  const digits = String(num).split('').map(Number);
  const len = digits.length;
  let result = '';
  for (let i = 0; i < len; i++) {
    const d = digits[i];
    const pos = len - 1 - i;
    if (d === 0) {
      if (pos === 4 || pos === 8) {
        result += CHINESE_UNITS[pos];
      } else if (i > 0 && digits[i - 1] !== 0 && pos !== 0) {
        result += '零';
      }
    } else {
      result += CHINESE_DIGITS[d] + CHINESE_UNITS[pos];
    }
  }
  // normalize: "一十" -> "十"
  if (result.startsWith('一十')) {
    result = result.slice(1);
  }
  return result;
};

const BooleanToString = (value: boolean): '是' | '否' => value ? '是' : '否';
