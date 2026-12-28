jest.mock('undici', () => ({ fetch: jest.fn() }));

const { fetch } = require('undici');
const AuthService = require('../../js/authService.cjs');
const { runListCommand } = require('../../js/commands/list.cjs');
const { runDownloadCommand } = require('../../js/commands/download.cjs');
const { mergeConfig } = require('../../js/cli/configMerge.cjs');
const { fetchAnalysisIds } = require('../../js/fetchUtils.cjs');
const { triggerRestoreArchivedFile } = require('../../js/archiveUtils.cjs');
const { getValidDownloadUrl } = require('../../js/download/urlRefresh.cjs');
const { createMockLogger } = require('../helpers/mockFactories');

function response(body = {}, status = 200) {
  return {
    status,
    ok: status === 200,
    body: null,
    headers: new globalThis.Headers({ 'x-csrf-token': 'test-token' }),
    json: async () => body,
  };
}

describe('listing files on production and preview instances', () => {
  let logger;
  let agent;
  let authService;

  beforeEach(() => {
    fetch.mockReset();
    logger = createMockLogger();
    agent = {};
  });

  function config(endpoint) {
    return mergeConfig({
      argv: { username: 'test-user', ...endpoint, analysisIds: ['47'] },
    });
  }

  function list(finalConfig) {
    return runListCommand({ finalConfig }, { logger, agent, authService });
  }

  test.each([
    [{ target: 'playground' }, 'https://playground.varvis.com'],
    [
      { apiUrl: 'https://host.example.org:8443/varvis/' },
      'https://host.example.org:8443/varvis',
    ],
    [
      { apiUrl: 'https://preview-hg38.varvisdev.com/' },
      'https://preview-hg38.varvisdev.com',
    ],
  ])(
    'authenticates and lists files for %s on its own host',
    async (endpoint, baseUrl) => {
      fetch
        .mockResolvedValueOnce(response())
        .mockResolvedValueOnce(response())
        .mockResolvedValueOnce(response())
        .mockResolvedValueOnce(
          response({
            success: true,
            response: {
              id: 47,
              apiFileLinks: [
                {
                  fileName: 'sample.vcf.gz',
                  downloadLink: 'https://storage.example/sample.vcf.gz',
                  currentlyArchived: false,
                },
              ],
            },
          }),
        );

      const finalConfig = config(endpoint);
      authService = new AuthService(logger, agent, finalConfig.apiUrl);
      await authService.login({
        username: 'test-user',
        password: 'test-password',
      });
      await list(finalConfig);

      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        `${baseUrl}/authenticate`,
        `${baseUrl}/login`,
        `${baseUrl}/authenticate`,
        `${baseUrl}/api/analysis/47/get-file-download-links`,
      ]);
      expect(fetch.mock.calls[1][1].method).toBe('POST');
      expect(logger.info).toHaveBeenCalledWith('- sample.vcf.gz');
      expect(logger.info).toHaveBeenCalledWith('Listing complete.');
    },
  );

  test('propagates rejected API access instead of reporting a successful listing', async () => {
    fetch.mockResolvedValueOnce(response({}, 403));

    const finalConfig = config({
      apiUrl: 'https://preview-hg38.varvisdev.com',
    });
    authService = new AuthService(logger, agent, finalConfig.apiUrl);
    await expect(list(finalConfig)).rejects.toThrow('403');

    expect(logger.info).not.toHaveBeenCalledWith('Listing complete.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('configured domain across API operations', () => {
  let logger;
  const apiUrl = 'https://custom-preview.example.org';

  beforeEach(() => {
    fetch.mockReset();
    logger = createMockLogger();
  });

  test('resolves analysis ids on the configured domain', async () => {
    fetch.mockResolvedValueOnce(
      response({ response: [{ id: 47, analysisType: 'SNV' }] }),
    );
    const ids = await fetchAnalysisIds(
      apiUrl,
      'token',
      {},
      [],
      [],
      [],
      logger,
      false,
    );
    expect(ids).toEqual(['47']);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://custom-preview.example.org/api/analyses',
    );
  });

  test('uses the configured domain when listing download URLs', async () => {
    fetch.mockResolvedValueOnce(
      response({
        response: {
          apiFileLinks: [
            {
              fileName: 'sample.vcf.gz',
              currentlyArchived: false,
              downloadLink: 'https://storage.example/file',
            },
          ],
        },
      }),
    );
    const finalConfig = mergeConfig({
      argv: {
        username: 'test-user',
        apiUrl,
        analysisIds: ['47'],
        filetypes: ['vcf.gz'],
        listUrls: true,
        restoreArchived: 'no',
      },
    });
    await runDownloadCommand(
      { finalConfig, regions: [] },
      {
        agent: {},
        authService: { token: 'token' },
        logger,
      },
    );
    expect(fetch.mock.calls[0][0]).toBe(
      'https://custom-preview.example.org/api/analysis/47/get-file-download-links',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('refreshes an expired URL on the configured domain', async () => {
    fetch.mockResolvedValueOnce(
      response({
        response: {
          apiFileLinks: [
            {
              fileName: 'sample.vcf.gz',
              currentlyArchived: false,
              downloadLink: 'https://storage.example/fresh',
            },
          ],
        },
      }),
    );
    const files = {
      'sample.vcf.gz': {
        fileName: 'sample.vcf.gz',
        analysisId: '47',
        downloadLink:
          'https://storage.example/expired?X-Amz-Date=20200101T000000Z&X-Amz-Expires=60',
      },
    };
    await expect(
      getValidDownloadUrl(files, 'sample.vcf.gz', apiUrl, 'token', {}, logger),
    ).resolves.toBe('https://storage.example/fresh');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://custom-preview.example.org/api/analysis/47/get-file-download-links',
    );
  });

  test('sends a mocked restore request to the configured domain', async () => {
    fetch.mockResolvedValueOnce(
      response({ success: true, response: [{ restoreEstimation: null }] }),
    );
    const result = await triggerRestoreArchivedFile(
      '47',
      { fileName: 'sample.bam' },
      apiUrl,
      'token',
      {},
      logger,
      undefined,
      {},
      false,
    );
    expect(result.fileName).toBe('sample.bam');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://custom-preview.example.org/archive/analysis/restore',
    );
  });
});
