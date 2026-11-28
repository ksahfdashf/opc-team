'use strict';

// Node's test events are the source of truth; human console output is never parsed.
const { types } = require('node:util');
module.exports = async function* report(source) {
  for await (const event of source) {
    yield JSON.stringify(event, (key, value) => {
      if (types.isNativeError(value) || (value && typeof value === 'object' &&
          typeof value.message === 'string' && (value.stack || key === 'error' || key === 'cause'))) {
        return { ...value, name: value.name, message: value.message, code: value.code,
          stack: value.stack, cause: value.cause, expected: value.expected, actual: value.actual };
      }
      if (typeof value === 'bigint') return String(value);
      return value;
    }) + '\n';
  }
};
