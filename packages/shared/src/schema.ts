import { z } from 'zod';

/**
 * Data model for Open Autolog.
 *
 * Every entity is a flat row that syncs on its own using last-write-wins on
 * `updatedAt`. Deletes are soft (`deletedAt`) so they reach every device.
 * Calendar dates (expiry, service date) are 'YYYY-MM-DD' strings: an expiry date
 * is the same day everywhere, so it must not shift with the time zone.
 */

export const COMPLIANCE_KINDS = ['registration', 'inspection', 'insurance', 'other'] as const;
export type ComplianceKind = (typeof COMPLIANCE_KINDS)[number];

/** The three every vehicle is expected to have. */
export const CORE_COMPLIANCE_KINDS = ['registration', 'inspection', 'insurance'] as const;

export const MAINTENANCE_CATEGORIES = [
  'oil_change',
  'tires',
  'brakes',
  'battery',
  'fluids',
  'filters',
  'inspection',
  'repair',
  'bodywork',
  'other',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

/** A file kept with a vehicle: its photo, or a document such as a registration or insurance card. */
export const ATTACHMENT_KINDS = ['photo', 'document'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** The only file types accepted. The server checks the file's first bytes, not its name. */
export const ATTACHMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AttachmentMime = (typeof ATTACHMENT_MIME_TYPES)[number];
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

export const ODOMETER_UNITS = ['mi', 'km'] as const;
export type OdometerUnit = (typeof ODOMETER_UNITS)[number];

const id = z.string().min(1).max(64);
const ts = z.number().int().nonnegative(); // epoch milliseconds
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const text = (max: number) => z.string().max(max);
const money = z.number().int().nonnegative(); // minor units (cents)
const currency = z.string().regex(/^[A-Z]{3}$/);
const odometer = z.number().int().nonnegative();

/** Fields every syncable row has. */
export const baseRow = z.object({
  id,
  createdAt: ts,
  updatedAt: ts,
  deletedAt: ts.nullable(),
});

export const vehicleSchema = baseRow.extend({
  name: text(200).min(1),
  year: z.number().int().min(1886).max(2200).nullable(),
  make: text(100).nullable(),
  model: text(100).nullable(),
  trim: text(100).nullable(),
  color: text(60).nullable(),
  vin: text(32).nullable(),
  plate: text(32).nullable(),
  /** State, province or country the plate belongs to. */
  plateRegion: text(60).nullable(),
  odometerUnit: z.enum(ODOMETER_UNITS),
  notes: text(10_000).nullable(),
  archived: z.boolean(),
  position: z.number().int(),
});

export const complianceItemSchema = baseRow.extend({
  vehicleId: id,
  kind: z.enum(COMPLIANCE_KINDS),
  /** Name for 'other' items, e.g. "Parking permit". */
  label: text(200).nullable(),
  expiresOn: day,
  issuedOn: day.nullable(),
  provider: text(200).nullable(),
  /** Policy, sticker or registration number. */
  reference: text(200).nullable(),
  costCents: money.nullable(),
  currency: currency.nullable(),
  notes: text(10_000).nullable(),
  /** Set on the new item when this one replaced an older one. */
  renewedFromId: id.nullable(),
  /** Set on the old item once it has been renewed. */
  supersededAt: ts.nullable(),
});

export const maintenanceRecordSchema = baseRow.extend({
  vehicleId: id,
  title: text(200).min(1),
  category: z.enum(MAINTENANCE_CATEGORIES),
  performedOn: day,
  odometer: odometer.nullable(),
  costCents: money.nullable(),
  currency: currency.nullable(),
  shop: text(200).nullable(),
  notes: text(10_000).nullable(),
});

export const odometerReadingSchema = baseRow.extend({
  vehicleId: id,
  value: odometer,
  readOn: day,
  note: text(2000).nullable(),
});

export const reminderSchema = baseRow.extend({
  vehicleId: id,
  title: text(200).min(1),
  dueOn: day.nullable(),
  dueOdometer: odometer.nullable(),
  /** When set, completing the reminder schedules the next one. */
  repeatMonths: z.number().int().positive().max(600).nullable(),
  repeatDistance: z.number().int().positive().nullable(),
  completedOn: day.nullable(),
  notes: text(10_000).nullable(),
});

const fraction = z.number().min(0).max(1);

/**
 * Describes a file; the bytes themselves travel separately (PUT/GET /api/v1/files/:id, same id).
 * The crop only changes how a photo is shown on the vehicle card: the file is never altered.
 */
export const attachmentSchema = baseRow.extend({
  vehicleId: id,
  kind: z.enum(ATTACHMENT_KINDS),
  title: text(200).nullable(),
  /** The expiry item a document proves, e.g. the insurance card for the insurance. */
  complianceItemId: id.nullable(),
  fileName: text(255),
  mimeType: z.enum(ATTACHMENT_MIME_TYPES),
  size: z.number().int().nonnegative().max(MAX_ATTACHMENT_BYTES),
  /** Pixel size of a photo. */
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  /** The part of a photo shown on the card, as fractions of its width and height. All null = whole photo. */
  cropLeft: fraction.nullable(),
  cropTop: fraction.nullable(),
  cropWidth: fraction.nullable(),
  cropHeight: fraction.nullable(),
});

/** Key/value settings; `id` is the setting key. */
export const settingSchema = baseRow.extend({
  value: z.string().max(100_000), // JSON-encoded
});

export type Vehicle = z.infer<typeof vehicleSchema>;
export type ComplianceItem = z.infer<typeof complianceItemSchema>;
export type MaintenanceRecord = z.infer<typeof maintenanceRecordSchema>;
export type OdometerReading = z.infer<typeof odometerReadingSchema>;
export type Reminder = z.infer<typeof reminderSchema>;
export type Attachment = z.infer<typeof attachmentSchema>;
export type Setting = z.infer<typeof settingSchema>;

/** Registry of syncable collections, parents before children. */
export const COLLECTIONS = {
  vehicles: vehicleSchema,
  complianceItems: complianceItemSchema,
  maintenanceRecords: maintenanceRecordSchema,
  odometerReadings: odometerReadingSchema,
  reminders: reminderSchema,
  attachments: attachmentSchema,
  settings: settingSchema,
} as const;

export type CollectionName = keyof typeof COLLECTIONS;
export const COLLECTION_NAMES = Object.keys(COLLECTIONS) as CollectionName[];

export interface RowTypes {
  vehicles: Vehicle;
  complianceItems: ComplianceItem;
  maintenanceRecords: MaintenanceRecord;
  odometerReadings: OdometerReading;
  reminders: Reminder;
  attachments: Attachment;
  settings: Setting;
}

export type AnyRow = RowTypes[CollectionName];

/** Column names for a collection, taken from its schema. */
export function columnsOf(name: CollectionName): string[] {
  return Object.keys(COLLECTIONS[name].shape);
}

/** Columns stored as INTEGER 0/1 in SQL. */
export function booleanColumnsOf(name: CollectionName): string[] {
  return columnsWhere(name, (t) => t instanceof z.ZodBoolean);
}

/** Columns with numeric affinity in SQL. */
export function numericColumnsOf(name: CollectionName): string[] {
  return columnsWhere(name, (t) => t instanceof z.ZodNumber);
}

function columnsWhere(name: CollectionName, test: (t: z.ZodType) => boolean): string[] {
  const shape = COLLECTIONS[name].shape as Record<string, z.ZodType>;
  return Object.entries(shape)
    .filter(([, t]) => test(unwrap(t)))
    .map(([k]) => k);
}

function unwrap(t: z.ZodType): z.ZodType {
  let cur: z.ZodType = t;
  while (cur instanceof z.ZodNullable || cur instanceof z.ZodOptional) cur = cur.unwrap() as z.ZodType;
  return cur;
}

// ---- sync protocol ---------------------------------------------------------

export type ChangeSet = { [K in CollectionName]?: RowTypes[K][] };

export const syncRequestSchema = z.object({
  /** Highest server revision the client has already seen (0 = full pull). */
  since: z.number().int().nonnegative(),
  /** Rows changed locally since the last successful sync. */
  changes: z.record(z.string(), z.array(z.unknown())).default({}),
});

export interface SyncResponse {
  /** New cursor to send as `since` next time. */
  rev: number;
  more?: boolean;
  /** Rows changed on the server after `since`, including ones just pushed. */
  changes: ChangeSet;
  /** Rows the server refused, with a reason. */
  rejected: { collection: string; id: string | null; error: string }[];
}
