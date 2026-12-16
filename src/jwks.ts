import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type Provider from 'oidc-provider';

import type { JwksKeySpec } from './types';

export function configureJwks(
    provider: Provider,
    specs: JwksKeySpec[],
): void {
    const keySpecs = [...specs];
    if (keySpecs.length === 0) return;

    const keys = keySpecs.map((spec) => {
        const [alg, curve] = spec.split(':');
        const { publicKey } =
            curve === 'Ed25519'
                ? generateKeyPairSync('ed25519')
                : curve === 'Ed448'
                  ? generateKeyPairSync('ed448')
                  : generateKeyPairSync('ec', { namedCurve: curve });
        return {
            ...publicKey.export({ format: 'jwk' }),
            kid: `extra-${randomUUID()}`,
            alg,
            use: 'sig',
        };
    });

    // These keys are publish-only and must not enter the provider's signing keystore.
    provider.use(async (ctx, next) => {
        await next();
        if (ctx.oidc?.route !== 'jwks' || ctx.status !== 200) return;

        const body: unknown = ctx.body;
        if (!body || typeof body !== 'object' || !('keys' in body) || !Array.isArray(body.keys)) {
            throw new Error('Expected a JWKS response with a keys array');
        }
        ctx.body = { ...body, keys: [...body.keys, ...keys] };
    });
}
