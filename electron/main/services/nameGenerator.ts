import { fakerZH_CN } from '@faker-js/faker';

import { WORLD_NAME_LIBRARIES, type WorldNameEntry } from './worldNameLibraries';
import { COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER, COMMON_CUSTOM_SURNAMES } from './customNameLibraries';

export type NameGender = 'male' | 'female' | 'any';

export type NameWorld = '西游记' | '三国演义' | '水浒传' | '红楼梦' | 'any';

export type NameGenerationCategory = 'world' | 'custom';

export interface GenerateNameOptions {
  gender?: NameGender;
  world?: NameWorld;
  length?: number;
  surname_only?: boolean;
  name_only?: boolean;
  category?: NameGenerationCategory;
  customSurnameList?: string[];
  customNameList?: string[];
}

export interface NameGeneratorDependencies {
  pick?<T>(items: readonly T[]): T;
  faker?: NameFakerLike;
}

interface NameFakerLike {
  person: {
    firstName(sex?: 'female' | 'male'): string;
    lastName(sex?: 'female' | 'male'): string;
  };
}

const defaultFaker: NameFakerLike = fakerZH_CN;
const FAKER_SAMPLE_COUNT = 32;

const defaultPick = <T>(items: readonly T[]): T => {
  if (items.length === 0) {
    throw new Error('Cannot pick from an empty collection.');
  }

  return items[Math.floor(Math.random() * items.length)];
};

export const generateName = (
  options: GenerateNameOptions = {},
  dependencies: NameGeneratorDependencies = {},
): string => {
  const gender = options.gender ?? 'any';
  const world = options.world ?? 'any';
  const surnameOnly = options.surname_only ?? false;
  const nameOnly = options.name_only ?? false;
  const category = options.category ?? 'world';
  const pick = dependencies.pick ?? defaultPick;
  const faker = dependencies.faker ?? defaultFaker;

  if (surnameOnly && nameOnly) {
    throw new Error('surname_only and name_only cannot both be true.');
  }

  if (options.length !== undefined && (!Number.isInteger(options.length) || options.length < 1 || options.length > 20)) {
    throw new Error('length must be an integer between 1 and 20.');
  }

  if (category === 'custom') {
    const source = createCustomSource(options, faker);

    if (surnameOnly) {
      return buildTextToLength(source.surnames, options.length ?? source.defaultSurnameLength, pick);
    }

    if (nameOnly) {
      return buildTextToLength(source.givenNames, options.length ?? source.defaultGivenNameLength, pick);
    }

    const targetLength = options.length ?? source.defaultFullNameLength;
    const minGivenNameLength = getShortestLength(source.givenNames);
    const maxSurnameLength = targetLength > minGivenNameLength ? targetLength - minGivenNameLength : targetLength;
    const surnameCandidates = source.surnames.filter((candidate) => candidate.length <= maxSurnameLength);
    const surname = pick(surnameCandidates.length > 0 ? surnameCandidates : source.surnames);

    if (targetLength <= surname.length) {
      return surname.slice(0, targetLength);
    }

    return surname + buildTextToLength(source.givenNames, targetLength - surname.length, pick);
  }

  return createWorldName(world, gender, options.length, surnameOnly, nameOnly, pick);
};

const createCustomSource = (options: GenerateNameOptions, faker: NameFakerLike) => {
  const surnames = mergeCandidates(
    sanitizeList(options.customSurnameList),
    COMMON_CUSTOM_SURNAMES,
    createFakerSurnamePool(options.gender ?? 'any', faker),
  );
  const givenNames = mergeCandidates(
    sanitizeList(options.customNameList),
    getDefaultCustomGivenNames(options.gender ?? 'any'),
    createFakerGivenNamePool(options.gender ?? 'any', faker),
  );

  return {
    surnames,
    givenNames,
    defaultSurnameLength: Math.max(1, surnames[0].length),
    defaultGivenNameLength: Math.max(1, givenNames[0].length),
    defaultFullNameLength: surnames[0].length + givenNames[0].length,
  };
};

const createFakerSurnamePool = (gender: NameGender, faker: NameFakerLike): string[] => {
  return collectUniqueValues(() => faker.person.lastName(toFakerSex(gender)), FAKER_SAMPLE_COUNT);
};

const createFakerGivenNamePool = (gender: NameGender, faker: NameFakerLike): string[] => {
  if (gender === 'any') {
    return collectUniqueValues((index) => faker.person.firstName(index % 2 === 0 ? 'male' : 'female'), FAKER_SAMPLE_COUNT);
  }

  return collectUniqueValues(() => faker.person.firstName(toFakerSex(gender)), FAKER_SAMPLE_COUNT);
};

const collectUniqueValues = (factory: (index: number) => string, desiredCount: number): string[] => {
  const values = new Set<string>();
  const maxAttempts = desiredCount * 4;

  for (let attempt = 0; attempt < maxAttempts && values.size < desiredCount; attempt += 1) {
    const nextValue = factory(attempt).trim();
    if (nextValue) {
      values.add(nextValue);
    }
  }

  return [...values];
};

const toFakerSex = (gender: NameGender): 'female' | 'male' | undefined => {
  if (gender === 'male' || gender === 'female') {
    return gender;
  }

  return undefined;
};

const getDefaultCustomGivenNames = (gender: NameGender): string[] => {
  if (gender === 'male') {
    return [...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.male];
  }

  if (gender === 'female') {
    return [...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.female];
  }

  return Array.from(new Set([...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.male, ...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.female]));
};

const createWorldSource = (
  world: NameWorld,
  gender: NameGender,
  pick: <T>(items: readonly T[]) => T,
) => {
  const candidates = world === 'any'
    ? WORLD_NAME_LIBRARIES
    : WORLD_NAME_LIBRARIES.filter((library) => library.world === world);

  return pick(candidates);
};

const createWorldName = (
  world: NameWorld,
  gender: NameGender,
  length: number | undefined,
  surnameOnly: boolean,
  nameOnly: boolean,
  pick: <T>(items: readonly T[]) => T,
): string => {
  const library = createWorldSource(world, gender, pick);
  const candidates = filterWorldNameEntries(library.names, gender, length, surnameOnly, nameOnly);

  if (candidates.length === 0) {
    throw new Error('No matching world names found for the provided filters.');
  }

  const selected = pick(candidates);

  if (surnameOnly) {
    return selected.surname;
  }

  if (nameOnly) {
    return selected.givenName;
  }

  return selected.fullName;
};

const filterWorldNameEntries = (
  entries: WorldNameEntry[],
  gender: NameGender,
  length: number | undefined,
  surnameOnly: boolean,
  nameOnly: boolean,
): WorldNameEntry[] => {
  return entries.filter((entry) => {
    if (gender !== 'any' && entry.gender !== gender) {
      return false;
    }

    if (length === undefined) {
      return true;
    }

    if (surnameOnly) {
      return entry.surname.length === length;
    }

    if (nameOnly) {
      return entry.givenName.length === length;
    }

    return entry.fullName.length === length;
  });
};

const sanitizeList = (items: string[] | undefined): string[] => {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
};

const mergeCandidates = (...candidateGroups: ReadonlyArray<readonly string[]>): string[] => {
  const merged = candidateGroups.flatMap((group) => group.map((item) => item.trim()).filter(Boolean));
  return Array.from(new Set(merged));
};

const getShortestLength = (candidates: string[]): number => {
  return candidates.reduce((shortest, candidate) => Math.min(shortest, candidate.length), Number.POSITIVE_INFINITY);
};

const buildTextToLength = (
  candidates: string[],
  targetLength: number,
  pick: <T>(items: readonly T[]) => T,
): string => {
  if (targetLength <= 0) {
    return '';
  }

  let remainingLength = targetLength;
  let result = '';

  while (remainingLength > 0) {
    const availableCandidates = candidates.filter((candidate) => candidate.length <= remainingLength);

    if (availableCandidates.length > 0) {
      const fragment = pick(availableCandidates);
      result += fragment;
      remainingLength -= fragment.length;
      continue;
    }

    result += pick(candidates).slice(0, remainingLength);
    remainingLength = 0;
  }

  return result;
};