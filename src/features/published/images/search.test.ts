import { describe, expect, it } from 'vitest';
import { parseDatasetSearch } from './search.ts';

describe('parseDatasetSearch', () => {
  it('keeps each value the page understands', () => {
    expect(
      parseDatasetSearch({ version: 'dsv_1', tab: 'overview', split: 'train', cls: '3', finding: 'tiny', every: 'all', labels: 'off', frame: 12 }),
    ).toEqual({ version: 'dsv_1', tab: 'overview', split: 'train', cls: '3', finding: 'tiny', every: 'all', labels: 'off', frame: 12 });
  });

  it('keeps the tab only when it is one of the four', () => {
    expect(parseDatasetSearch({ tab: 'images' })).toEqual({ tab: 'images' });
    expect(parseDatasetSearch({ tab: 'health' })).toEqual({ tab: 'health' });
    expect(parseDatasetSearch({ tab: 'runs' })).toEqual({ tab: 'runs' });
    expect(parseDatasetSearch({ tab: 'overview' })).toEqual({ tab: 'overview' });
    expect(parseDatasetSearch({ tab: 'nonsense' })).toEqual({});
    expect(parseDatasetSearch({})).toEqual({});
  });

  it('keeps the ticked runs as the safe ids, each once', () => {
    expect(parseDatasetSearch({ pick: 'tr-a,tr-b' })).toEqual({ pick: 'tr-a,tr-b' });
    expect(parseDatasetSearch({ pick: 'tr-a,tr-a' })).toEqual({ pick: 'tr-a' });
    expect(parseDatasetSearch({ pick: 'bad id' })).toEqual({});
    expect(parseDatasetSearch({ pick: '' })).toEqual({});
  });

  it('keeps split, every and labels only when they are the one value each', () => {
    expect(parseDatasetSearch({ split: 'val', every: 'all', labels: 'off' })).toEqual({ split: 'val', every: 'all', labels: 'off' });
    expect(parseDatasetSearch({ split: 'test', every: 'ten', labels: 'on' })).toEqual({});
  });

  it('keeps a class id as text even when the router hands it over as a number', () => {
    expect(parseDatasetSearch({ cls: 0 })).toEqual({ cls: '0' });
    expect(parseDatasetSearch({ cls: '' })).toEqual({});
  });

  it('keeps a class id only when it is all digits', () => {
    expect(parseDatasetSearch({ cls: 'abc' })).toEqual({});
    expect(parseDatasetSearch({ cls: '-1' })).toEqual({});
    expect(parseDatasetSearch({ cls: '1.5' })).toEqual({});
    expect(parseDatasetSearch({ cls: '3' })).toEqual({ cls: '3' });
    expect(parseDatasetSearch({ cls: 3 })).toEqual({ cls: '3' });
  });

  it('keeps a frame only when it is a whole number of 0 or more', () => {
    expect(parseDatasetSearch({ frame: 0 })).toEqual({ frame: 0 });
    expect(parseDatasetSearch({ frame: '7' })).toEqual({ frame: 7 });
    expect(parseDatasetSearch({ frame: -1 })).toEqual({});
    expect(parseDatasetSearch({ frame: 1.5 })).toEqual({});
    expect(parseDatasetSearch({ frame: 'x' })).toEqual({});
  });

  it('keeps a version and a finding only when there is one', () => {
    expect(parseDatasetSearch({ version: '', finding: '' })).toEqual({});
    expect(parseDatasetSearch({ version: 'dsv_2', finding: 'masks' })).toEqual({ version: 'dsv_2', finding: 'masks' });
  });
});
