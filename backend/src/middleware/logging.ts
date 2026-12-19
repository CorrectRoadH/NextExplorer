const pinoHttp = require('pino-http');
const { logging } = require('../config/index.ts');
const logger = require('../utils/logger.ts');
const { sanitizeHttpRequestForLog } = require('../utils/logSanitizer.ts');

const configureHttpLogging = (app) => {
  if (!logging.enableHttpLogging) {
    logger.debug('HTTP logging is disabled');
    return;
  }

  app.use(
    pinoHttp({
      logger: logger.child({ context: 'http' }),
      serializers: {
        req: sanitizeHttpRequestForLog,
      },
      customLogLevel: (res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return logging.isDebug ? 'debug' : 'info';
      },
    })
  );

  logger.debug('HTTP logging middleware configured');
};

module.exports = { configureHttpLogging };
