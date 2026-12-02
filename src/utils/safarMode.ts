export type SafarModeStatus = 'loading' | 'active' | 'inactive' | 'unavailable';

export function readSafarModeStatus(value: unknown): SafarModeStatus {
  const enabled = value && typeof value === 'object' && 'enabled' in value ? value.enabled : value;
  if (enabled === true || enabled === 'true') return 'active';
  if (enabled === false || enabled === 'false') return 'inactive';
  return 'unavailable';
}
