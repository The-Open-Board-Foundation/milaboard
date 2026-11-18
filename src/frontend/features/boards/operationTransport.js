import { ApiError, api } from '../../lib/api.js';
import {
  BOARD_OPERATION_PROTOCOL_HEADER,
  BOARD_OPERATION_PROTOCOL_MISMATCH,
  BOARD_OPERATION_PROTOCOL_VERSION
} from '../../../shared/config/boardProtocol.js';

const mismatchError = serverVersion => new ApiError(426,
  Number.isSafeInteger(serverVersion) && serverVersion > BOARD_OPERATION_PROTOCOL_VERSION
    ? 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.'
    : 'The server needs an update before this app can save. Your unsaved work is kept for recovery.',
  BOARD_OPERATION_PROTOCOL_MISMATCH);

/** One transport per coordinator. A successful protocol check is cached for its lifetime. */
export const createOperationTransport = () => {
  let compatible = false;
  let checking = null;

  const check = ({ force = false } = {}) => {
    if (force) compatible = false;
    if (compatible && !force) return Promise.resolve(true);
    if (checking) return checking;
    checking = api.get('/api/config', { cache: 'no-store' }).then(config => {
      if (config?.boardOperationProtocol !== BOARD_OPERATION_PROTOCOL_VERSION) {
        compatible = false;
        throw mismatchError(config?.boardOperationProtocol);
      }
      compatible = true;
      return true;
    }).catch(error => {
      compatible = false;
      throw error;
    }).finally(() => { checking = null; });
    return checking;
  };

  return {
    check,
    /** @param {string} path @param {unknown} body @param {() => boolean | Promise<boolean>} [canSend] */
    async post(path, body, canSend = () => true) {
      await check();
      if (!(await canSend())) return null;
      return api.post(path, body, {
        headers: { [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) }
      });
    }
  };
};
