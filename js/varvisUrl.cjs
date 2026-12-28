const { URL } = require('node:url');
const { ConfigurationError } = require('./errors.cjs');

const VALID_TARGET_PATTERN = /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i;

/**
 * Resolves exactly one endpoint setting into the base URL used by all requests.
 * @param   {string|undefined} target - Instance short name.
 * @param   {string|undefined} apiUrl - Explicit HTTP(S) base URL, optionally with a path prefix.
 * @returns {string}                  - Validated base URL without trailing slashes.
 */
function resolveVarvisUrl(target, apiUrl) {
  if (target && apiUrl) {
    throw new ConfigurationError(
      '--target and --apiUrl cannot be combined. Provide exactly one.',
    );
  }
  if (!target && !apiUrl) {
    throw new ConfigurationError(
      'Missing required argument --target or --apiUrl',
    );
  }
  if (target) {
    if (!VALID_TARGET_PATTERN.test(target)) {
      throw new ConfigurationError(
        `Invalid --target "${target}": must be a valid alphanumeric subdomain without special characters, slashes, or fragments.`,
      );
    }
    return `https://${target.toLowerCase()}.varvis.com`;
  }

  const invalidUrlMessage =
    'Invalid --apiUrl: provide an absolute HTTP(S) base URL without credentials, query, or fragment.';
  let url;
  try {
    url = new URL(/** @type {string} */ (apiUrl));
  } catch (error) {
    const configurationError = new ConfigurationError(invalidUrlMessage);
    throw Object.assign(configurationError, { cause: error });
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    /[?#]/u.test(url.href)
  ) {
    throw new ConfigurationError(invalidUrlMessage);
  }
  return url.href.replace(/\/+$/u, '');
}

module.exports = { resolveVarvisUrl };
