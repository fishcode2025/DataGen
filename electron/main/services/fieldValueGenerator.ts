import { fakerZH_CN, type Faker } from '@faker-js/faker';

export type FakerFieldSubtype = 'address' | 'mobile' | 'id_card' | 'license_plate';

export interface FakerFieldConfig {
  type: 'faker';
  subtype: FakerFieldSubtype;
}

export interface RandomIntFieldConfig {
  type: 'random_int';
  min: number;
  max: number;
}

export interface RandomDecimalFieldConfig {
  type: 'random_decimal';
  min: number;
  max: number;
  precision?: number;
}

export interface FixedDigitFieldConfig {
  type: 'fixed_digit';
  digits: number;
}

export interface EnumPickFieldConfig {
  type: 'enum_pick';
  values: readonly string[];
}

export interface DateRangeFieldConfig {
  type: 'date_range';
  from: string | Date;
  to: string | Date;
}

export type FieldValueGeneratorConfig =
  | FakerFieldConfig
  | RandomIntFieldConfig
  | RandomDecimalFieldConfig
  | FixedDigitFieldConfig
  | EnumPickFieldConfig
  | DateRangeFieldConfig;

export interface FieldValueGeneratorDependencies {
  faker?: Faker;
  random?: () => number;
}

const defaultFaker = fakerZH_CN;
const defaultRandom = () => Math.random();

const CHINA_REGION_CODES = [
  '110101', '120101', '130102', '140105', '150102', '210102', '220103', '230102', '310101', '320102',
  '330106', '340104', '350102', '360102', '370102', '410102', '420102', '430102', '440103', '450103',
  '460105', '500103', '510104', '520103', '530102', '540102', '610104', '620102', '630103', '640104',
  '650102',
] as const;

const PLATE_PROVINCE_CODES = ['京', '津', '沪', '渝', '冀', '豫', '云', '辽', '黑', '湘', '皖', '鲁', '新', '苏', '浙', '赣', '鄂', '桂', '甘', '晋', '蒙', '陕', '吉', '闽', '贵', '粤', '青', '藏', '川', '宁', '琼'] as const;
const MOBILE_PREFIXES = ['130', '131', '132', '133', '135', '136', '137', '138', '139', '147', '150', '151', '152', '157', '158', '159', '165', '166', '167', '170', '171', '172', '173', '175', '176', '177', '178', '180', '181', '182', '183', '185', '186', '187', '188', '189', '190', '191', '193', '195', '196', '197', '198', '199'] as const;

const ADDRESS_DATA = [
  { province: '北京市', cities: ['北京市'], districts: ['朝阳区', '海淀区', '东城区', '西城区'] },
  { province: '上海市', cities: ['上海市'], districts: ['浦东新区', '黄浦区', '徐汇区', '静安区'] },
  { province: '广东省', cities: ['广州市', '深圳市', '佛山市'], districts: ['天河区', '越秀区', '南山区', '福田区'] },
  { province: '浙江省', cities: ['杭州市', '宁波市', '温州市'], districts: ['西湖区', '余杭区', '海曙区', '鹿城区'] },
  { province: '江苏省', cities: ['南京市', '苏州市', '无锡市'], districts: ['玄武区', '鼓楼区', '姑苏区', '滨湖区'] },
  { province: '四川省', cities: ['成都市', '绵阳市', '德阳市'], districts: ['武侯区', '锦江区', '涪城区', '旌阳区'] },
  { province: '湖北省', cities: ['武汉市', '宜昌市', '襄阳市'], districts: ['武昌区', '江汉区', '西陵区', '樊城区'] },
  { province: '山东省', cities: ['济南市', '青岛市', '烟台市'], districts: ['历下区', '市南区', '芝罘区', '崂山区'] },
] as const;

const STREET_SUFFIXES = ['路', '街', '大道', '巷'] as const;
const BUILDING_SUFFIXES = ['号', '弄', '栋'] as const;
const PLATE_ALLOWED_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
const ID_CARD_CHECK_DIGITS = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'] as const;
const ID_CARD_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2] as const;

export function generateFieldValue(config: FakerFieldConfig, dependencies?: FieldValueGeneratorDependencies): string;
export function generateFieldValue(config: RandomIntFieldConfig, dependencies?: FieldValueGeneratorDependencies): number;
export function generateFieldValue(config: RandomDecimalFieldConfig, dependencies?: FieldValueGeneratorDependencies): string;
export function generateFieldValue(config: FixedDigitFieldConfig, dependencies?: FieldValueGeneratorDependencies): number;
export function generateFieldValue(config: EnumPickFieldConfig, dependencies?: FieldValueGeneratorDependencies): string;
export function generateFieldValue(config: DateRangeFieldConfig, dependencies?: FieldValueGeneratorDependencies): string;
export function generateFieldValue(
  config: FieldValueGeneratorConfig,
  dependencies: FieldValueGeneratorDependencies = {},
): string | number {
  const faker = dependencies.faker ?? defaultFaker;
  const random = dependencies.random ?? defaultRandom;

  switch (config.type) {
    case 'faker':
      return generateFakerValue(config, faker);
    case 'random_int':
      return generateRandomInteger(config, random);
    case 'random_decimal':
      return generateRandomDecimal(config, random);
    case 'fixed_digit':
      return generateFixedDigit(config, random);
    case 'enum_pick':
      return generateEnumPick(config, faker);
    case 'date_range':
      return generateDateRange(config, faker);
    default:
      return assertNever(config);
  }
}

const generateFakerValue = (config: FakerFieldConfig, faker: Faker): string => {
  switch (config.subtype) {
    case 'address':
      return generateChineseAddress(faker);
    case 'mobile':
      return generateChineseMobile(faker);
    case 'id_card':
      return generateChineseIdCard(faker);
    case 'license_plate':
      return generateChineseLicensePlate(faker);
    default:
      return assertNever(config.subtype);
  }
};

const generateChineseAddress = (faker: Faker): string => {
  const region = faker.helpers.arrayElement(ADDRESS_DATA);
  const province = region.province;
  const city = faker.helpers.arrayElement(region.cities);
  const district = faker.helpers.arrayElement(region.districts);
  const roadName = `${faker.person.lastName()}${faker.helpers.arrayElement(STREET_SUFFIXES)}`;
  const buildingNumber = faker.string.numeric({ length: 3, allowLeadingZeros: false });
  const unitNumber = faker.string.numeric({ length: 1, allowLeadingZeros: false });
  const roomNumber = faker.string.numeric({ length: 3, allowLeadingZeros: true });

  return `${province}${city}${district}${roadName}${buildingNumber}${faker.helpers.arrayElement(BUILDING_SUFFIXES)}${unitNumber}单元${roomNumber}室`;
};

const generateChineseMobile = (faker: Faker): string => {
  return faker.helpers.arrayElement(MOBILE_PREFIXES) + faker.string.numeric({ length: 8, allowLeadingZeros: true });
};

const generateChineseIdCard = (faker: Faker): string => {
  const regionCode = faker.helpers.arrayElement(CHINA_REGION_CODES);
  const birthday = faker.date.between({ from: new Date('1970-01-01T00:00:00.000Z'), to: new Date('2010-12-31T00:00:00.000Z') });
  const birthdayText = formatDatePart(birthday);
  const sequenceCode = faker.string.numeric({ length: 3, allowLeadingZeros: true });
  const firstSeventeenDigits = `${regionCode}${birthdayText}${sequenceCode}`;
  const checkDigit = calculateIdCardCheckDigit(firstSeventeenDigits);

  return `${firstSeventeenDigits}${checkDigit}`;
};

const generateChineseLicensePlate = (faker: Faker): string => {
  const provinceCode = faker.helpers.arrayElement(PLATE_PROVINCE_CODES);
  const cityCode = faker.string.alpha({ length: 1, casing: 'upper', exclude: ['I', 'O'] });

  let suffix = '';
  while (suffix.length < 5) {
    suffix += faker.helpers.arrayElement(PLATE_ALLOWED_CHARS.split(''));
  }

  return `${provinceCode}${cityCode}${suffix}`;
};

const generateRandomInteger = (config: RandomIntFieldConfig, random: () => number): number => {
  assertFiniteNumber(config.min, 'random_int min must be a finite number.');
  assertFiniteNumber(config.max, 'random_int max must be a finite number.');

  if (!Number.isInteger(config.min) || !Number.isInteger(config.max)) {
    throw new Error('random_int requires integer min and max values.');
  }

   if (!Number.isSafeInteger(config.min) || !Number.isSafeInteger(config.max)) {
    throw new Error('random_int requires safe integer min and max values.');
  }

  if (config.min > config.max) {
    throw new Error('random_int requires min to be less than or equal to max.');
  }

  return Math.floor(nextRandomRatio(random) * (config.max - config.min + 1)) + config.min;
};

const generateRandomDecimal = (config: RandomDecimalFieldConfig, random: () => number): string => {
  assertFiniteNumber(config.min, 'random_decimal min must be a finite number.');
  assertFiniteNumber(config.max, 'random_decimal max must be a finite number.');

  if (config.min > config.max) {
    throw new Error('random_decimal requires min to be less than or equal to max.');
  }

  const precision = config.precision ?? 2;
  if (!Number.isInteger(precision) || precision < 0 || precision > 8) {
    throw new Error('random_decimal precision must be an integer between 0 and 8.');
  }

  if (config.min === config.max) {
    return config.min.toFixed(precision);
  }

  const factor = 10 ** precision;
  const raw = config.min + nextRandomRatio(random) * (config.max - config.min);
  const rounded = Math.min(config.max, Math.round(raw * factor) / factor);

  return rounded.toFixed(precision);
};

const generateFixedDigit = (config: FixedDigitFieldConfig, random: () => number): number => {
  if (!Number.isInteger(config.digits) || config.digits < 1 || config.digits > 15) {
    throw new Error('fixed_digit requires digits to be an integer between 1 and 15.');
  }

  const min = 10 ** (config.digits - 1);
  const max = 10 ** config.digits - 1;
  return Math.floor(nextRandomRatio(random) * (max - min + 1)) + min;
};

const generateEnumPick = (config: EnumPickFieldConfig, faker: Faker): string => {
  if (config.values.length === 0) {
    throw new Error('enum_pick values must not be empty.');
  }

  return faker.helpers.arrayElement(config.values);
};

const generateDateRange = (config: DateRangeFieldConfig, faker: Faker): string => {
  const from = toDateRangeBoundary(config.from, 'date_range from must be a valid date.');
  const to = toDateRangeBoundary(config.to, 'date_range to must be a valid date.');

  if (from.getTime() > to.getTime()) {
    throw new Error('date_range requires from to be earlier than or equal to to.');
  }

  return formatDate(faker.date.between({ from, to }));
};

const formatDatePart = (date: Date): string => {
  const year = date.getUTCFullYear().toString().padStart(4, '0');
  const month = (date.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = date.getUTCDate().toString().padStart(2, '0');

  return `${year}${month}${day}`;
};

const formatDate = (date: Date): string => {
  const year = date.getUTCFullYear().toString().padStart(4, '0');
  const month = (date.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = date.getUTCDate().toString().padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const calculateIdCardCheckDigit = (firstSeventeenDigits: string): string => {
  const sum = firstSeventeenDigits
    .split('')
    .reduce((total, digit, index) => total + Number.parseInt(digit, 10) * ID_CARD_WEIGHTS[index], 0);

  return ID_CARD_CHECK_DIGITS[sum % 11];
};

const toDate = (value: string | Date, errorMessage: string): Date => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error(errorMessage);
  }

  return date;
};

const toDateRangeBoundary = (value: string | Date, errorMessage: string): Date => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error(errorMessage);
    }

    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  }

  const matched = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (matched) {
    const year = Number.parseInt(matched[1], 10);
    const month = Number.parseInt(matched[2], 10);
    const day = Number.parseInt(matched[3], 10);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year
      || date.getUTCMonth() !== month - 1
      || date.getUTCDate() !== day
    ) {
      throw new Error(errorMessage);
    }

    return date;
  }

  return toDate(value, errorMessage);
};

const assertFiniteNumber = (value: number, errorMessage: string): void => {
  if (!Number.isFinite(value)) {
    throw new Error(errorMessage);
  }
};

const nextRandomRatio = (random: () => number): number => {
  const value = random();

  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('random dependency must return a finite number in the range [0, 1).');
  }

  return value;
};

const assertNever = (value: never): never => {
  throw new Error(`Unsupported generator config: ${JSON.stringify(value)}`);
};