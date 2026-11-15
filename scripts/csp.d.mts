export interface CspOptions {
  apiOrigin: string;
  storageOrigin: string;
  authorityOrigin?: string;
}
export function buildCsp(options: CspOptions): string;
export function withCsp<T extends { globalHeaders?: Record<string, string> }>(config: T, options: CspOptions): T;
