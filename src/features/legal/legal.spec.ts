import { afterEach, describe, expect, it, vi } from 'vitest';

async function legalUrlCon(webUrl: string | undefined): Promise<string> {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_WEB_URL', webUrl);
  return (await import('./legal')).LEGAL_URL;
}

describe('LEGAL_URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('usa la web configurada', async () => {
    expect(await legalUrlCon('http://localhost:5173')).toBe('http://localhost:5173/legales');
  });

  it('sin la variable no inventa un dominio (ENG-232)', async () => {
    expect(await legalUrlCon('')).toBe('/legales');
  });

  it('en desarrollo y sin la variable, usa la web local de la computadora que sirve Metro', async () => {
    vi.resetModules();
    vi.stubEnv('EXPO_PUBLIC_WEB_URL', '');
    // El mismo módulo que va a importar `web-url` después del reset.
    const { default: Constants } = await import('expo-constants');
    Object.assign(Constants.expoConfig!, { hostUri: '192.168.0.10:8081' });

    expect((await import('./legal')).LEGAL_URL).toBe('http://192.168.0.10:5173/legales');
  });
});
