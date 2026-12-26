/* eslint-disable @typescript-eslint/no-explicit-any */
export const isNa = (v: any): boolean => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));
export const yes = (v: any): boolean => v === true || (typeof v === 'number' && v !== 0 && !Number.isNaN(v));
/** An object of a type the script made. */
export class Obj { constructor(public t: string, public f: Map<string, any>) {} }
