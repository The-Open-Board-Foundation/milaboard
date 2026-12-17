import { ApiError, api } from '../../lib/api';
import {
  BOARD_OPERATION_ACK_HEADER,
  BOARD_OPERATION_PROTOCOL_HEADER,
  BOARD_OPERATION_PROTOCOL_MISMATCH,
  BOARD_OPERATION_PROTOCOL_VERSION,
  NOTE_PATCH_ACK
} from '../../../shared/config/boardProtocol';
import { configPath } from '../../../shared/api/routes';

const mismatchError = (serverVersion: any) => new ApiError(426,
  Number.isSafeInteger(serverVersion) && serverVersion > BOARD_OPERATION_PROTOCOL_VERSION
    ? 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.'
    : 'The server needs an update before this app can save. Your unsaved work is kept for recovery.',
  BOARD_OPERATION_PROTOCOL_MISMATCH);

/** One transport per coordinator. A successful protocol check is cached for its lifetime. */
export const createOperationTransport = () => {
  let compatible = false;
  let checking: any = null;

  const check: any = ({ force = false }: any = {}) => {
    if (force) compatible = false;
    if (compatible && !force) return Promise.resolve(true);
    if (checking) return checking;
    checking = api.get(configPath, { cache: 'no-store' }).then(config => {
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
    
    async post(path: string, body: unknown, canSend: () => boolean | Promise<boolean> = () => true, compactNotePatch = false, serializedBody?: string) {
      await check();
      if (!(await canSend())) return null;
      return api.post(path, body, {
        serializedBody,
        headers: {
          [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
          ...(compactNotePatch ? { [BOARD_OPERATION_ACK_HEADER]: NOTE_PATCH_ACK } : {})
        }
      });
    }
  };
};
