import type {
  DetailTableReference,
  ReferenceFieldMapping,
  RelationBinding,
} from '@/types/models';

export interface CompileRelationBindingInput {
  detailTableId: string;
  references: DetailTableReference[];
}

export interface MasterRecord {
  rowId: string;
  values: Record<string, unknown>;
}

export interface GenerateDetailRowInput extends CompileRelationBindingInput {
  masterRecordsByTableId: Record<string, MasterRecord[]>;
  random?: () => number;
}

export interface SelectedReferenceSlot {
  bindingId: string;
  masterTableId: string;
  slotKey: string;
  slotLabel: string;
  masterRowId: string;
}

export interface GeneratedDetailRow {
  detailValues: Record<string, string>;
  selectedSlots: SelectedReferenceSlot[];
}

const defaultRandom = () => Math.random();

export const validateDetailTableReferences = (references: DetailTableReference[]): void => {
  const mappedDetailFieldIds = new Set<string>();

  for (const reference of references) {
    if (reference.slots.length === 0) {
      throw new Error(`Reference ${reference.masterTableName} must define at least 1 slot.`);
    }

    if (reference.slots.length > 2) {
      throw new Error(`Reference ${reference.masterTableName} can define at most 2 slots.`);
    }

    const slotKeys = new Set<string>();

    for (const slot of reference.slots) {
      if (!slot.slotKey.trim()) {
        throw new Error(`Reference ${reference.masterTableName} contains an empty slotKey.`);
      }

      if (slotKeys.has(slot.slotKey)) {
        throw new Error(`Reference ${reference.masterTableName} contains duplicate slotKey ${slot.slotKey}.`);
      }
      slotKeys.add(slot.slotKey);

      if (!slot.slotLabel.trim()) {
        throw new Error(`Reference ${reference.masterTableName} slot ${slot.slotKey} must define a slotLabel.`);
      }

      if (slot.fieldMappings.length === 0) {
        throw new Error(`Reference ${reference.masterTableName} slot ${slot.slotKey} must define at least 1 field mapping.`);
      }

      for (const mapping of slot.fieldMappings) {
        if (mappedDetailFieldIds.has(mapping.detailFieldId)) {
          throw new Error(`Detail field ${mapping.detailFieldId} is mapped more than once across reference slots.`);
        }

        mappedDetailFieldIds.add(mapping.detailFieldId);
      }
    }
  }
};

export const compileDetailTableRelationBindings = ({
  detailTableId,
  references,
}: CompileRelationBindingInput): RelationBinding[] => {
  validateDetailTableReferences(references);

  return references.flatMap((reference) =>
    reference.slots.map((slot) => ({
      id: `${detailTableId}:${reference.masterTableId}:${slot.slotKey}`,
      detailTableId,
      masterTableId: reference.masterTableId,
      masterTableName: reference.masterTableName,
      slotKey: slot.slotKey,
      slotLabel: slot.slotLabel,
      selectionMode: 'single' as const,
      excludeSelfAssociation: reference.excludeSelfAssociation ?? false,
      fieldMappings: slot.fieldMappings.map(cloneFieldMapping),
    })),
  );
};

export const generateDetailRowFromReferences = ({
  detailTableId,
  references,
  masterRecordsByTableId,
  random = defaultRandom,
}: GenerateDetailRowInput): GeneratedDetailRow => {
  validateDetailTableReferences(references);

  const detailValues: Record<string, string> = {};
  const selectedSlots: SelectedReferenceSlot[] = [];

  for (const reference of references) {
    const records = masterRecordsByTableId[reference.masterTableId] ?? [];
    const usedRowIds = new Set<string>();

    for (const slot of reference.slots) {
      const candidates = (reference.excludeSelfAssociation ?? false)
        ? records.filter((record) => !usedRowIds.has(record.rowId))
        : records;

      if (candidates.length === 0) {
        throw new Error(`Reference ${reference.masterTableName} slot ${slot.slotKey} could not find a candidate record.`);
      }

      const selectedRecord = candidates[Math.floor(nextRandomRatio(random) * candidates.length)] as MasterRecord;
      usedRowIds.add(selectedRecord.rowId);

      for (const mapping of slot.fieldMappings) {
        detailValues[mapping.detailFieldId] = getMasterFieldValue(reference.masterTableName, slot.slotKey, mapping, selectedRecord);
      }

      selectedSlots.push({
        bindingId: `${detailTableId}:${reference.masterTableId}:${slot.slotKey}`,
        masterTableId: reference.masterTableId,
        slotKey: slot.slotKey,
        slotLabel: slot.slotLabel,
        masterRowId: selectedRecord.rowId,
      });
    }
  }

  return {
    detailValues,
    selectedSlots,
  };
};

const cloneFieldMapping = (mapping: ReferenceFieldMapping): ReferenceFieldMapping => ({
  detailFieldId: mapping.detailFieldId,
  detailFieldName: mapping.detailFieldName,
  masterFieldId: mapping.masterFieldId,
  masterFieldName: mapping.masterFieldName,
});

const getMasterFieldValue = (
  masterTableName: string,
  slotKey: string,
  mapping: ReferenceFieldMapping,
  record: MasterRecord,
): string => {
  const value = record.values[mapping.masterFieldId];

  if (value === undefined) {
    throw new Error(
      `Reference ${masterTableName} slot ${slotKey} is missing master field ${mapping.masterFieldId} on row ${record.rowId}.`,
    );
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value);
};

const nextRandomRatio = (random: () => number): number => {
  const value = random();

  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('random dependency must return a finite number in the range [0, 1).');
  }

  return value;
};