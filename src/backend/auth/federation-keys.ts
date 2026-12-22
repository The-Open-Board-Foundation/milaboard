import { calculateJwkThumbprint, exportJWK, exportPKCS8, generateKeyPair, importPKCS8, type JWK } from 'jose';
import { adminStore } from '../admin/admin-instance';
import { decryptToken, encryptToken } from '../integrations/token-crypto';

const setting = 'federation_signing_key';
const alg = 'ES256';

export async function getOrCreateFederationSigningKey() {
  let saved = adminStore.getSetting(setting);
  if (saved === null) {
    const pair = await generateKeyPair(alg, { extractable: true });
    const data = { pem: await exportPKCS8(pair.privateKey), jwk: await exportJWK(pair.publicKey) };
    saved = adminStore.getOrCreateSetting(setting, JSON.stringify(encryptToken(JSON.stringify(data))));
  }
  const { pem, jwk }: { pem: string; jwk: JWK } = JSON.parse(decryptToken(JSON.parse(saved)));
  const privateKey = await importPKCS8(pem, alg);
  const kid = await calculateJwkThumbprint(jwk);
  return { privateKey, kid, publicJwk: { ...jwk, kid, alg, use: 'sig' } };
}

export async function getFederationPublicJwks() {
  const { publicJwk } = await getOrCreateFederationSigningKey();
  return { keys: [publicJwk] };
}
