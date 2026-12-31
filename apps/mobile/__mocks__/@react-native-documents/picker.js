const pick = jest.fn(async () => []);

const types = {
  audio: 'audio/*',
  video: 'video/*',
};

const errorCodes = {
  OPERATION_CANCELED: 'OPERATION_CANCELED',
};

const isErrorWithCode = (err) => Boolean(err && typeof err === 'object' && 'code' in err);

module.exports = {
  __esModule: true,
  pick,
  types,
  errorCodes,
  isErrorWithCode,
};
