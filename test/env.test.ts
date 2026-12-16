import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { EnvSchema } from '../src/types';

const requiredEnv = {
    ISSUER: 'http://localhost:3000',
    CLIENT_ID: 'client-id',
    CLIENT_SECRET: 'client-secret',
    REDIRECT_URIS: 'http://localhost:8080/callback',
};

describe('extra JWKS key settings', () => {
    it('parses a list of supported pairs, preserving repeated entries', () => {
        assert.deepEqual(EnvSchema.parse(requiredEnv).JWKS_EXTRA_KEYS, []);
        assert.deepEqual(
            EnvSchema.parse({
                ...requiredEnv,
                JWKS_EXTRA_KEYS: 'ES256K:secp256k1, ES256:P-256\nEdDSA:Ed25519, ES256:P-256',
            }).JWKS_EXTRA_KEYS,
            ['ES256K:secp256k1', 'ES256:P-256', 'EdDSA:Ed25519', 'ES256:P-256'],
        );
    });

    it('rejects invalid pairs and malformed lists', () => {
        for (const value of [
            'ES256:secp256k1',
            'ES256K:P-256',
            'ES256',
            'unknown:unknown',
            'ES256:P-256,',
        ]) {
            assert.equal(
                EnvSchema.safeParse({ ...requiredEnv, JWKS_EXTRA_KEYS: value }).success,
                false,
            );
        }
    });
});

describe('logout return URL environment settings', () => {
    it('defaults to no registered return URLs', () => {
        assert.deepEqual(EnvSchema.parse(requiredEnv).POST_LOGOUT_REDIRECT_URIS, []);
    });

    it('accepts the same URI list formats for login and logout', () => {
        const uris = ['http://localhost:8080/', 'https://example.com/signed-out'];
        for (const value of [uris.join(','), `\n ${uris.join('\n ')}\n`, uris]) {
            const env = EnvSchema.parse({
                ...requiredEnv,
                REDIRECT_URIS: value,
                POST_LOGOUT_REDIRECT_URIS: value,
            });
            assert.deepEqual(env.REDIRECT_URIS, uris);
            assert.deepEqual(env.POST_LOGOUT_REDIRECT_URIS, uris);
        }
        assert.deepEqual(
            EnvSchema.parse({ ...requiredEnv, POST_LOGOUT_REDIRECT_URIS: uris[0] })
                .POST_LOGOUT_REDIRECT_URIS,
            [uris[0]],
        );
    });

    it('rejects malformed return URLs', () => {
        assert.equal(
            EnvSchema.safeParse({ ...requiredEnv, POST_LOGOUT_REDIRECT_URIS: 'not-a-url' }).success,
            false,
        );
    });
});

describe('token TTL environment settings', () => {
    it('leaves token TTLs unset to preserve the OIDC provider defaults', () => {
        const env = EnvSchema.parse(requiredEnv);

        assert.equal(env.ACCESS_TOKEN_TTL, undefined);
        assert.equal(env.ID_TOKEN_TTL, undefined);
        assert.equal(env.REFRESH_TOKEN_TTL, undefined);
    });

    it('parses positive whole-second TTLs', () => {
        const env = EnvSchema.parse({
            ...requiredEnv,
            ACCESS_TOKEN_TTL: '900',
            ID_TOKEN_TTL: '1200',
            REFRESH_TOKEN_TTL: '86400',
        });

        assert.equal(env.ACCESS_TOKEN_TTL, 900);
        assert.equal(env.ID_TOKEN_TTL, 1200);
        assert.equal(env.REFRESH_TOKEN_TTL, 86400);
    });

    it('rejects invalid TTL values', () => {
        for (const value of ['0', '-1', '1.5', 'not-a-number', '9007199254740992']) {
            assert.equal(
                EnvSchema.safeParse({ ...requiredEnv, ACCESS_TOKEN_TTL: value }).success,
                false,
                `expected ${value} to be rejected`,
            );
        }
    });
});
