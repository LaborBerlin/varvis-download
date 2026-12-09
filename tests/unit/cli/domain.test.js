const { parseArguments } = require('../../../js/cli/args.cjs');
const { mergeConfig } = require('../../../js/cli/configMerge.cjs');
const { ConfigurationError } = require('../../../js/errors.cjs');

const required = { username: 'api-user', analysisIds: ['47'] };
const customUrl = 'https://preview-hg38.varvisdev.com';

function config(sources = {}) {
  return mergeConfig({ ...sources, argv: { ...required, ...sources.argv } });
}

describe('API endpoint configuration', () => {
  test('expands a target into the production base URL', () => {
    expect(config({ argv: { target: 'Preview-HG38' } })).toMatchObject({
      target: 'Preview-HG38',
      apiUrl: 'https://preview-hg38.varvis.com',
    });
  });

  test.each([
    { argv: { apiUrl: customUrl } },
    { env: { VARVIS_API_URL: customUrl } },
    { config: { apiUrl: customUrl } },
  ])('accepts apiUrl without target from each source: %j', (sources) => {
    expect(config(sources)).toMatchObject({ apiUrl: customUrl });
    expect(config(sources).target).toBeUndefined();
  });

  test('parses an explicit API URL and normalizes trailing slashes', () => {
    const argv = parseArguments([
      '--username',
      'api-user',
      '--analysisIds',
      '47',
      '--apiUrl',
      `${customUrl}///`,
    ]);
    expect(mergeConfig({ argv }).apiUrl).toBe(customUrl);
  });

  test.each(['http', 'https'])(
    'preserves ports and deployment path prefixes for %s URLs',
    (protocol) => {
      const baseUrl = `${protocol}://localhost:8080/varvis`;
      expect(config({ argv: { apiUrl: `${baseUrl}/` } }).apiUrl).toBe(baseUrl);
    },
  );

  test('applies CLI > environment > config precedence within apiUrl', () => {
    const sources = {
      config: { apiUrl: 'https://config.example.org' },
      env: { VARVIS_API_URL: 'https://env.example.org' },
    };
    expect(config(sources).apiUrl).toBe('https://env.example.org');
    expect(config({ ...sources, argv: { apiUrl: customUrl } }).apiUrl).toBe(
      customUrl,
    );
  });

  test.each([
    { argv: { target: 'demo', apiUrl: customUrl } },
    { env: { VARVIS_TARGET: 'demo', VARVIS_API_URL: customUrl } },
    { config: { target: 'demo', apiUrl: customUrl } },
    { argv: { apiUrl: customUrl }, config: { target: 'demo' } },
    { argv: { target: 'demo' }, env: { VARVIS_API_URL: customUrl } },
    { config: { apiUrl: customUrl }, env: { VARVIS_TARGET: 'demo' } },
  ])('rejects both settings, including across sources: %j', (sources) => {
    expect(() => config(sources)).toThrow(
      '--target and --apiUrl cannot be combined',
    );
  });

  test('requires an endpoint', () => {
    expect(() => config()).toThrow(
      'Missing required argument --target or --apiUrl',
    );
  });

  test.each([
    'preview.example.org',
    'ftp://example.org',
    'https://user:password@example.org',
    'https://example.org?query=1',
    'https://example.org?',
    'https://example.org#fragment',
    'https://example.org#',
    'https://',
  ])('rejects invalid API URL %s from every source', (apiUrl) => {
    for (const sources of [
      { argv: { apiUrl } },
      { config: { apiUrl } },
      { env: { VARVIS_API_URL: apiUrl } },
    ]) {
      expect(() => config(sources)).toThrow(ConfigurationError);
      expect(() => config(sources)).toThrow('Invalid --apiUrl');
    }
  });
});
