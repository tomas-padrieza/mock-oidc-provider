import assert from 'node:assert/strict';
import { createPublicKey } from 'node:crypto';
import { once } from 'node:events';
import { it, type TestContext } from 'node:test';
import Provider, { type JWK } from 'oidc-provider';

import { configureJwks } from '../src/jwks';
import type { JwksKeySpec } from '../src/types';

async function startProvider(t: TestContext, specs: JwksKeySpec[], includeSecp256k1 = false) {
    const provider = new Provider('http://127.0.0.1');
    configureJwks(provider, specs, includeSecp256k1);
    const server = provider.listen(0, '127.0.0.1');
    t.after(
        () =>
            new Promise<void>((resolve, reject) => {
                server.close((error) => (error ? reject(error) : resolve()));
            }),
    );
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return `http://127.0.0.1:${address.port}`;
}

async function getJwks(url: string) {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^application\/jwk-set\+json\b/);
    const { keys }: { keys: JWK[] } = await response.json();
    return keys;
}

it('publishes valid extra keys without changing provider signing discovery', async (t) => {
    const defaultUrl = await startProvider(t, []);
    const specs: JwksKeySpec[] = [
        'ES256:P-256',
        'ES384:P-384',
        'ES512:P-521',
        'ES256K:secp256k1',
        'EdDSA:Ed25519',
        'EdDSA:Ed448',
        'ES256:P-256',
    ];
    const enabledUrl = await startProvider(t, specs);

    const defaultKeys = await getJwks(`${defaultUrl}/jwks`);
    assert.equal(defaultKeys.length, 1);
    assert.equal(defaultKeys[0].kty, 'RSA');

    const discovery = await fetch(`${enabledUrl}/.well-known/openid-configuration`);
    const defaultDiscovery = await fetch(`${defaultUrl}/.well-known/openid-configuration`);
    assert.equal(discovery.status, 200);
    const metadata = await discovery.json();
    const defaultMetadata = await defaultDiscovery.json();
    assert.equal(metadata.jwks_uri, `${enabledUrl}/jwks`);
    assert.deepEqual(
        metadata.id_token_signing_alg_values_supported,
        defaultMetadata.id_token_signing_alg_values_supported,
    );

    const keys = await getJwks(metadata.jwks_uri);
    assert.equal(keys.length, specs.length + 1);
    assert.deepEqual(keys[0], defaultKeys[0]);
    assert.equal(new Set(keys.map((key) => key.kid)).size, keys.length);
    for (const [index, spec] of specs.entries()) {
        const [expectedAlg, expectedCurve] = spec.split(':');
        const { alg, kid, use, ...publicJwk } = keys[index + 1];
        assert.equal(alg, expectedAlg);
        assert.equal(use, 'sig');
        assert.ok(kid);
        const { kty, crv, x, y } = publicJwk;
        assert.equal(crv, expectedCurve);
        assert.equal(kty, expectedAlg === 'EdDSA' ? 'OKP' : 'EC');
        assert.deepEqual(
            Object.keys(publicJwk).sort(),
            kty === 'EC' ? ['crv', 'kty', 'x', 'y'] : ['crv', 'kty', 'x'],
        );
        const publicKey = createPublicKey({ key: { kty, crv, x, y }, format: 'jwk' });
        assert.equal(publicKey.export({ format: 'jwk' }).crv, expectedCurve);
    }
    assert.deepEqual(await getJwks(metadata.jwks_uri), keys);
});

it('retains the legacy secp256k1 switch without duplicating an explicit pair', async (t) => {
    const legacyUrl = await startProvider(t, [], true);
    const combinedUrl = await startProvider(t, ['ES256K:secp256k1'], true);
    for (const url of [legacyUrl, combinedUrl]) {
        const keys = await getJwks(`${url}/jwks`);
        assert.equal(keys.length, 2);
        assert.equal(keys[1].alg, 'ES256K');
        assert.equal(keys[1].crv, 'secp256k1');
    }
});
