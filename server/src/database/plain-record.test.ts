import mongoose, { Schema } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { schemaOptions } from '#database/mongoose-conventions';
import { toPlainRecord, toPlainRecords } from '#database/plain-record';

interface ItemFields {
  name: string;
}

const Item = mongoose.model<ItemFields>(
  'PlainRecordItem',
  new Schema<ItemFields>({ name: { type: String, required: true } }, schemaOptions()),
);

describe('toPlainRecord', () => {
  it('removes the version marker from a lean result and keeps everything else', () => {
    const id = new mongoose.Types.ObjectId();
    const createdAt = new Date('2026-01-01T00:00:00.000Z');

    const record = toPlainRecord<ItemFields>({ _id: id, name: 'Node', createdAt, __v: 3 });

    expect(record).toEqual({ _id: id, name: 'Node', createdAt });
    expect(record).not.toHaveProperty('__v');
  });

  it('does not change its input', () => {
    const source = { name: 'Node', __v: 3 };

    toPlainRecord<ItemFields>(source);

    expect(source).toEqual({ name: 'Node', __v: 3 });
  });

  it('turns a hydrated document into plain data without methods or the version marker', () => {
    const document = new Item({ name: 'Node' });

    const record = toPlainRecord<ItemFields>(document);

    expect(record).not.toBeInstanceOf(mongoose.Document);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record).toMatchObject({ name: 'Node' });
    expect(record).not.toHaveProperty('__v');
    expect(record).not.toHaveProperty('toObject');
  });

  it('types the record from the entity fields, not from the source', () => {
    const record = toPlainRecord<ItemFields, string>({ _id: 'a', name: 'Node' });

    // These assignments are the test: they compile only if the type carries the fields.
    const name: string = record.name;
    const id: string = record._id;

    expect([name, id]).toEqual(['Node', 'a']);
  });

  it('converts a list in order', () => {
    const records = toPlainRecords<ItemFields>([
      { name: 'First', __v: 0 },
      { name: 'Second', __v: 1 },
    ]);

    expect(records).toEqual([{ name: 'First' }, { name: 'Second' }]);
  });
});
