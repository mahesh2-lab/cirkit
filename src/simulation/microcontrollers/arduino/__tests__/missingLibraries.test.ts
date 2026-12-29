import { describe, expect, it } from 'vitest';
import {
  detectMissingHeaders,
  matchCatalogLibraries,
  validateLibraryInstallUrl,
} from '../missingLibraries';

describe('missingLibraries', () => {
  it('detects missing headers from GCC diagnostics and stderr', () => {
    const headers = detectMissingHeaders(
      [
        { message: 'Adafruit_SSD1306.h: No such file or directory' },
        { message: 'fatal error: Adafruit_SSD1306.h: No such file or directory' },
      ],
      '/tmp/sketch/sketch.ino:3:10: fatal error: foo/BarSensor.hpp: No such file or directory'
    );
    expect(headers).toEqual(['Adafruit_SSD1306.h', 'BarSensor.hpp']);
  });

  it('matches catalog libraries by exact header name', () => {
    const matches = matchCatalogLibraries('Adafruit_SSD1306.h', 'esp32-devkit-v1');
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.name).toBe('Adafruit SSD1306');
    expect(matches[0]?.preinstalled).toBe(true);
  });

  it('validates HTTPS GitHub and zip URLs and rejects unsafe URLs', () => {
    expect(validateLibraryInstallUrl('https://github.com/adafruit/Adafruit_SSD1306')).toEqual({
      ok: true,
      url: 'https://github.com/adafruit/Adafruit_SSD1306',
      kind: 'github',
      suggestedName: 'Adafruit SSD1306',
    });

    const zip = validateLibraryInstallUrl('https://downloads.arduino.cc/libraries/github.com/adafruit/MySensor-1.2.0.zip');
    expect(zip.ok).toBe(true);
    if (zip.ok) expect(zip.kind).toBe('zip');

    expect(validateLibraryInstallUrl('https://example.com/releases/MySensor-1.2.0.zip').ok).toBe(false);
    expect(validateLibraryInstallUrl('http://github.com/adafruit/Adafruit_SSD1306').ok).toBe(false);
    expect(validateLibraryInstallUrl('https://127.0.0.1/lib.zip').ok).toBe(false);
    expect(validateLibraryInstallUrl('https://localhost/lib.zip').ok).toBe(false);
    expect(validateLibraryInstallUrl('https://example.com/not-a-zip').ok).toBe(false);
  });
});
