import { describe, expect, it } from 'vitest';
import { compareVersions, isNewerVersion } from '../src/shared/semver';

describe('semver compare', () => {
  it('сравнивает основные версии', () => {
    expect(compareVersions('1.0.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.9.0', '0.10.0')).toBe(-1);
    expect(compareVersions('1.2.3', 'v1.2.3')).toBe(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });

  it('пререлиз младше релиза и сравнивается по идентификаторам', () => {
    expect(compareVersions('0.9.0-beta.2', '0.9.0')).toBe(-1);
    expect(compareVersions('0.9.0', '0.9.0-beta.2')).toBe(1);
    expect(compareVersions('0.9.0-beta.10', '0.9.0-beta.2')).toBe(1);
    expect(compareVersions('0.9.0-beta.2', '0.9.0-rc.1')).toBe(-1);
    expect(compareVersions('0.9.0-beta', '0.9.0-beta.1')).toBe(-1);
  });

  it('игнорирует build-метаданные и мусор', () => {
    expect(compareVersions('1.0.0+abc', '1.0.0')).toBe(0);
    expect(compareVersions('мусор', '1.0.0')).toBe(0);
  });

  it('isNewerVersion', () => {
    expect(isNewerVersion('0.9.0-beta.3', '0.9.0-beta.2')).toBe(true);
    expect(isNewerVersion('0.9.0-beta.2', '0.9.0-beta.2')).toBe(false);
  });
});
