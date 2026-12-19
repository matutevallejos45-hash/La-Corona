/**
 * Limpieza y validación de la URL del backend (VITE_SERVER_URL).
 *
 * socket.io-client solo trata una URL como absoluta si empieza exactamente
 * por "http://", "https://", "ws://" o "wss://" (en minúsculas y sin espacios).
 * Si no, le antepone el protocolo de la página y termina conectando a un host
 * equivocado, por ejemplo "wss://https/socket.io/". Por eso se normaliza aquí
 * y se usa solo el "origin" de la URL.
 */
export type ServerUrlResult = { ok: true; url: string } | { ok: false; url: ''; error: string };

export function normalizeServerUrl(raw: unknown, opts: { allowEmpty: boolean }): ServerUrlResult {
  let value = typeof raw === 'string' ? raw : '';
  // Espacios, tabulaciones, saltos de línea y caracteres invisibles al principio o al final.
  value = value.replace(/^[\s\uFEFF\u200B]+|[\s\uFEFF\u200B]+$/g, '');
  // Comillas que a veces se copian junto con el valor.
  value = value.replace(/^(['"`])(.*)\1$/, '$2').trim();
  // Barras finales.
  value = value.replace(/\/+$/, '');

  if (!value) {
    if (opts.allowEmpty) return { ok: true, url: '' };
    return {
      ok: false,
      url: '',
      error:
        'VITE_SERVER_URL está vacía. Configúrala en el Static Site de Render con la URL del backend (por ejemplo https://la-corona-server.onrender.com) y vuelve a desplegar.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return {
      ok: false,
      url: '',
      error: `VITE_SERVER_URL no es una URL válida («${value}»). Debe ser completa, por ejemplo https://la-corona-server.onrender.com`,
    };
  }

  // new URL() ya pasa el protocolo y el host a minúsculas.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, url: '', error: `VITE_SERVER_URL debe empezar por http:// o https:// (recibido: «${value}»).` };
  }
  // Detecta valores como "https:/host" o "https:host", que new URL() acepta pero no son lo que se quiso escribir.
  if (!/^https?:\/\//i.test(value)) {
    return { ok: false, url: '', error: `VITE_SERVER_URL está mal escrita («${value}»). Usa el formato https://servidor.onrender.com` };
  }
  if (!parsed.hostname || parsed.hostname === 'http' || parsed.hostname === 'https') {
    return { ok: false, url: '', error: `VITE_SERVER_URL no tiene un servidor válido («${value}»).` };
  }
  return { ok: true, url: parsed.origin };
}
