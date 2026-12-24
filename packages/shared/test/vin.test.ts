import { describe, expect, it } from 'vitest';
import { VinLookupError, decodeVin, normalizeVin, parseVinReply, tidyMake, vinProblem } from '../src/vin';

const reply = (row: Record<string, string>) => ({ Count: 1, Results: [row] });
const accord = { Make: 'HONDA', Model: 'Accord', ModelYear: '2003', Trim: 'EX-V6', Series: '', BodyClass: 'Coupe', EngineCylinders: '6', DisplacementL: '2.998832712', FuelTypePrimary: 'Gasoline', DriveType: '', ErrorCode: '0' };

describe('VIN lookup', () => {
  it('tidies what people type and explains what is wrong with it', () => {
    expect(normalizeVin(' 1hgcm-82633a 004352 ')).toBe('1HGCM82633A004352');
    expect(vinProblem('1HGCM82633A004352')).toBeNull();
    expect(vinProblem('')).toMatch(/Enter/);
    expect(vinProblem('1HGCM82633A00435')).toMatch(/this has 16/);
    expect(vinProblem('1HGCM82633AO04352')).toMatch(/I, O or Q/);
    expect(vinProblem('1HGCM82633A00435!')).toMatch(/letters and digits/);
  });

  it('reads a clean reply', () => {
    expect(parseVinReply(reply(accord), '1HGCM82633A004352')).toEqual({
      vin: '1HGCM82633A004352', year: 2003, make: 'Honda', model: 'Accord', trim: 'EX-V6', extras: ['Coupe', '3.0L 6-cyl', 'Gasoline'], warning: null,
    });
  });

  it('keeps short makes in capitals and fixes long ones', () => {
    expect(tidyMake('BMW')).toBe('BMW');
    expect(tidyMake('MERCEDES-BENZ')).toBe('Mercedes-Benz');
    expect(tidyMake('LAND ROVER')).toBe('Land Rover');
  });

  it('falls back to the series when there is no trim, and warns about a bad check digit', () => {
    const d = parseVinReply(reply({ ...accord, Trim: '', Series: 'LX', ErrorCode: '1' }), 'X');
    expect(d.trim).toBe('LX');
    expect(d.warning).toMatch(/check digit/);
    expect(parseVinReply(reply({ ...accord, ErrorCode: '6,14' }), 'X').warning).toMatch(/partly/);
  });

  it('says so when NHTSA knows nothing or sends rubbish', () => {
    expect(() => parseVinReply(reply({ Make: '', Model: '', ModelYear: '', ErrorCode: '7' }), 'X')).toThrowError(/no vehicle/);
    expect(() => parseVinReply({ nope: true }, 'X')).toThrowError(VinLookupError);
    expect(() => parseVinReply(null, 'X')).toThrowError(VinLookupError);
  });

  it('never calls the service for a VIN that cannot be right, and sends only the VIN', async () => {
    const urls: string[] = [];
    const fetch = async (url: string) => { urls.push(url); return { ok: true, status: 200, json: async () => reply(accord) }; };
    await expect(decodeVin('too short', { fetch })).rejects.toMatchObject({ kind: 'invalid' });
    expect(urls).toEqual([]);
    const d = await decodeVin('1hgcm82633a004352', { fetch });
    expect(d.make).toBe('Honda');
    expect(urls).toEqual(['https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/1HGCM82633A004352?format=json']);
  });

  it('reports a failed or refused request as a connection problem', async () => {
    await expect(decodeVin('1HGCM82633A004352', { fetch: async () => { throw new Error('offline'); } })).rejects.toMatchObject({ kind: 'network' });
    await expect(decodeVin('1HGCM82633A004352', { fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }) })).rejects.toMatchObject({ kind: 'network' });
  });
});
