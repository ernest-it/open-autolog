// VIN lookup through NHTSA's public vPIC service (US Department of Transportation).
// It needs no key. Coverage is best for vehicles sold in the United States.

export const VIN_LOOKUP_HOST = 'vpic.nhtsa.dot.gov';

export interface VinDetails {
  vin: string;
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  /** Extra facts worth showing, e.g. "Coupe", "3.0L V6", "Gasoline". */
  extras: string[];
  /** Set when NHTSA decoded the VIN but flagged something about it. */
  warning: string | null;
}

export class VinLookupError extends Error {
  constructor(message: string, readonly kind: 'invalid' | 'notFound' | 'network') {
    super(message);
    this.name = 'VinLookupError';
  }
}

/** Upper-cases and drops spaces and dashes people type or paste. */
export const normalizeVin = (text: string): string => text.toUpperCase().replace(/[\s-]/g, '');

/** Why this cannot be a modern VIN, or null when it looks like one. */
export function vinProblem(text: string): string | null {
  const vin = normalizeVin(text);
  if (!vin) return 'Enter the VIN first.';
  if (/[IOQ]/.test(vin)) return 'A VIN never contains the letters I, O or Q. Check for 1 and 0 instead.';
  if (/[^A-Z0-9]/.test(vin)) return 'A VIN has only letters and digits.';
  if (vin.length !== 17) return `A VIN has 17 characters; this has ${vin.length}.`;
  return null;
}

const text = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && s.toLowerCase() !== 'not applicable' ? s.slice(0, 100) : null;
};

/** NHTSA writes makes in capitals ("MERCEDES-BENZ"); short ones (BMW, GMC) are left alone. */
export function tidyMake(make: string): string {
  if (make.length <= 3 || make !== make.toUpperCase()) return make;
  return make.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Reads the body of a DecodeVinValues reply. Throws VinLookupError when it holds no vehicle. */
export function parseVinReply(body: unknown, vin: string): VinDetails {
  const row = (body as { Results?: unknown[] } | null)?.Results?.[0] as Record<string, unknown> | undefined;
  if (!row || typeof row !== 'object') throw new VinLookupError('The lookup service sent an answer this app could not read.', 'network');
  const make = text(row.Make);
  const model = text(row.Model);
  const yearNum = Number(text(row.ModelYear));
  const year = Number.isInteger(yearNum) && yearNum >= 1886 && yearNum <= 2200 ? yearNum : null;
  if (!make && !model && !year) throw new VinLookupError('NHTSA has no vehicle for this VIN. Check it for typos; vehicles never sold in the US are often missing.', 'notFound');

  const extras: string[] = [];
  const body_ = text(row.BodyClass);
  if (body_) extras.push(body_);
  const litres = Number(text(row.DisplacementL));
  const cylinders = text(row.EngineCylinders);
  const engine = [litres > 0 ? `${litres.toFixed(1)}L` : null, cylinders ? `${cylinders}-cyl` : null].filter(Boolean).join(' ');
  if (engine) extras.push(engine);
  const fuel = text(row.FuelTypePrimary);
  if (fuel) extras.push(fuel);
  const drive = text(row.DriveType);
  if (drive) extras.push(drive);

  const codes = (text(row.ErrorCode) ?? '0').split(',').map((c) => c.trim());
  let warning: string | null = null;
  if (codes.includes('1')) warning = 'The check digit does not match, so one character of the VIN may be mistyped.';
  else if (codes.some((c) => c !== '0')) warning = 'NHTSA could only partly decode this VIN, so check the details.';

  return { vin, year, make: make ? tidyMake(make) : null, model, trim: text(row.Trim) ?? text(row.Series), extras, warning };
}

type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Looks a VIN up at NHTSA. Only the VIN is sent. */
export async function decodeVin(input: string, opts: { fetch?: FetchLike; timeoutMs?: number } = {}): Promise<VinDetails> {
  const problem = vinProblem(input);
  if (problem) throw new VinLookupError(problem, 'invalid');
  const vin = normalizeVin(input);
  const doFetch = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), opts.timeoutMs ?? 15000);
  let body: unknown;
  try {
    const res = await doFetch(`https://${VIN_LOOKUP_HOST}/api/vehicles/DecodeVinValues/${vin}?format=json`, { signal: abort.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch {
    throw new VinLookupError('Could not reach the NHTSA lookup service. Check your connection and try again.', 'network');
  } finally {
    clearTimeout(timer);
  }
  return parseVinReply(body, vin);
}
