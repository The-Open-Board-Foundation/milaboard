import { normalizeSettings } from '../../shared/domain/settings';

/** Build the public account payload from a trusted session or user row. */
export const buildAuthPayload = (user: any) => {
  const userId = user?.user_id || user?.id;
  if (typeof userId !== 'string' || !userId) throw new Error('A trusted user id is required for the auth payload.');
  const firstName = user.first_name;
  const lastName = user.last_name || '';
  let settings = user.settings;
  if (typeof user.settings_json === 'string') {
    try { settings = JSON.parse(user.settings_json); } catch { settings = {}; }
  }
  return {
    userId,
    username: firstName,
    firstName,
    lastName,
    email: user.email,
    settings: normalizeSettings(settings),
    homeBoardId: user.home_board_id
  };
};
