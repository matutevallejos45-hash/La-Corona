import { describe, expect, it } from 'vitest';
import { url as socketUrl } from '../node_modules/socket.io-client/build/esm/url.js';
import { normalizeServerUrl } from '../client/src/services/serverUrl';

const loc = { protocol: 'https:', host: 'la-corona-lusz.onrender.com', port: '' } as Location;
const OK = 'https://la-corona-server.onrender.com';

describe('VITE_SERVER_URL', () => {
  it.each([
    OK,
    ` ${OK}`,
    `${OK} `,
    `\t${OK}\n`,
    `${OK}/`,
    `${OK}///`,
    `"${OK}"`,
    `'${OK}/'`,
    'HTTPS://LA-CORONA-SERVER.onrender.com',
    `\uFEFF${OK}`,
    `${OK}/api`,
  ])('normaliza %j y Socket.IO conecta al host correcto', (raw) => {
    const r = normalizeServerUrl(raw, { allowEmpty: false });
    expect(r).toEqual({ ok: true, url: OK });
    const parsed = socketUrl(r.url, '/socket.io', loc);
    expect(parsed.host).toBe('la-corona-server.onrender.com');
    expect(parsed.protocol).toBe('https');
  });

  it.each(['https//la-corona-server.onrender.com', 'https:/la-corona-server.onrender.com', 'https:la-corona-server.onrender.com', 'la-corona-server.onrender.com', 'https', 'https://', 'ftp://x.com', 'VITE_SERVER_URL=https://x.com'])(
    'rechaza %j con un mensaje claro',
    (raw) => {
      const r = normalizeServerUrl(raw, { allowEmpty: false });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/VITE_SERVER_URL/);
    },
  );

  it('vacía: error en producción, permitida en desarrollo', () => {
    expect(normalizeServerUrl('  ', { allowEmpty: false }).ok).toBe(false);
    expect(normalizeServerUrl(undefined, { allowEmpty: true })).toEqual({ ok: true, url: '' });
  });
});
