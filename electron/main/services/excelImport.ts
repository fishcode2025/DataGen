import { createHash } from 'node:crypto';
import { access } from 'node:fs/promises';

import ExcelJS from 'exceljs';

export interface ImportedSheetDefinition {
  name: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  tableDefinitionId: string;
  isDuplicateTableDefinition: boolean;
}

export interface ImportedExcelSource {
  sourceId: string;
  isDuplicateSource: boolean;
  sheets: ImportedSheetDefinition[];
}

export interface InspectExcelSourceOptions {
  filePath: string;
  existingSourceIds?: Iterable<string>;
  existingTableDefinitionIds?: Iterable<string>;
}

const HASH_SEPARATOR = '\u001f';

export const createTableDefinitionId = (headers: string[]): string => {
  const normalizedHeaders = normalizeHeaders(headers);

  if (normalizedHeaders.length === 0) {
    throw new Error('Cannot create a table definition ID from empty headers.');
  }

  return md5(normalizedHeaders.join(HASH_SEPARATOR));
};

export const createSourceId = (sheetHeadersList: string[][]): string => {
  const sheetDefinitionIds = sheetHeadersList
    .map((headers) => createTableDefinitionId(headers))
    .sort();

  if (sheetDefinitionIds.length === 0) {
    throw new Error('Cannot create a source ID without valid sheets.');
  }

  return md5(sheetDefinitionIds.join(HASH_SEPARATOR));
};

export const inspectExcelSource = async ({
  filePath,
  existingSourceIds = [],
  existingTableDefinitionIds = [],
}: InspectExcelSourceOptions): Promise<ImportedExcelSource> => {
  await access(filePath);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const existingSourceIdSet = new Set(existingSourceIds);
  const seenTableDefinitionIds = new Set(existingTableDefinitionIds);
  const sheets: ImportedSheetDefinition[] = [];

  for (const worksheet of workbook.worksheets) {
    const sheet = inspectWorksheet(worksheet, seenTableDefinitionIds);

    if (!sheet) {
      continue;
    }

    sheets.push(sheet);
    seenTableDefinitionIds.add(sheet.tableDefinitionId);
  }

  if (sheets.length === 0) {
    throw new Error('The workbook does not contain any valid sheets.');
  }

  const sourceId = createSourceId(sheets.map((sheet) => sheet.headers));

  return {
    sourceId,
    isDuplicateSource: existingSourceIdSet.has(sourceId),
    sheets,
  };
};

const inspectWorksheet = (
  worksheet: ExcelJS.Worksheet,
  existingTableDefinitionIds: ReadonlySet<string>,
): ImportedSheetDefinition | null => {
  const nonEmptyRows = worksheet.getRows(1, worksheet.rowCount)?.flatMap((row) => {
    const values = getRowValues(row);
    return values.some(Boolean) ? [values] : [];
  }) ?? [];

  if (nonEmptyRows.length === 0) {
    return null;
  }

  const headers = normalizeHeaders(nonEmptyRows[0]);

  if (headers.length === 0) {
    return null;
  }

  const columnCount = nonEmptyRows.reduce((maxCount, row) => Math.max(maxCount, getLastNonEmptyColumnIndex(row)), 0);
  const tableDefinitionId = createTableDefinitionId(headers);

  return {
    name: worksheet.name,
    rowCount: nonEmptyRows.length,
    columnCount,
    headers,
    tableDefinitionId,
    isDuplicateTableDefinition: existingTableDefinitionIds.has(tableDefinitionId),
  };
};

const getRowValues = (row: ExcelJS.Row): string[] => {
  return Array.from({ length: row.cellCount }, (_, index) => normalizeCellValue(row.getCell(index + 1).value));
};

const getLastNonEmptyColumnIndex = (row: string[]): number => {
  for (let index = row.length - 1; index >= 0; index -= 1) {
    if (row[index]) {
      return index + 1;
    }
  }

  return 0;
};

const normalizeHeaders = (headers: string[]): string[] => {
  return headers.map((header) => normalizeText(header)).filter(Boolean);
};

const normalizeCellValue = (value: ExcelJS.CellValue | undefined | null): string => {
  if (value === undefined || value === null) {
    return '';
  }

  if (typeof value === 'string') {
    return normalizeText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return normalizeText(String(value));
  }

  if (value instanceof Date) {
    return normalizeText(value.toISOString());
  }

  if (typeof value === 'object') {
    if ('richText' in value) {
      return normalizeText(value.richText.map((segment) => segment.text).join(''));
    }

    if ('text' in value && typeof value.text === 'string') {
      return normalizeText(value.text);
    }

    if ('result' in value) {
      return normalizeCellValue(value.result ?? null);
    }

    if ('formula' in value && typeof value.formula === 'string') {
      return normalizeText(value.formula);
    }

    if ('hyperlink' in value && typeof value.hyperlink === 'string') {
      return normalizeText(value.hyperlink);
    }
  }

  return normalizeText(String(value));
};

const normalizeText = (value: string): string => value.normalize('NFKC').trim();

const md5 = (value: string): string => createHash('md5').update(value).digest('hex');